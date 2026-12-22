import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/error-report/route';
import { forgetReported, reportPageError, watchPageErrors } from '@/lib/errorReports/browser';
import { cleanMessage, cleanPath, cleanText } from '@/lib/errorReports/clean';
import { forgetReports, isReported, reportFailure, reportFromPage, reportUncaught } from '@/lib/errorReports/server';
import { parseStack } from '@/lib/errorReports/stack';
import { logger, onLoggedError } from '@/lib/logger';

const SITE = 'https://splitit.test';

describe('what is taken out of an error', () => {
    it.each([
        ['an email address', 'No account for asha.sharma@example.com', 'No account for [address]'],
        ['a UPI id', 'Could not pay asha@splitxlocal now', 'Could not pay [address] now'],
        ['a phone number', 'Bad phone +91 98765 43210', 'Bad phone [number]'],
        ['a sign-in code', 'Code 482913 expired', 'Code [number] expired'],
        ['an amount', 'Cannot split ₹1,234.50 or Rs. 90 three ways', 'Cannot split [amount] or [amount] three ways'],
        ['a record id', 'Group cmb3x9k2p0001l804abcd1234 is gone', 'Group [id] is gone'],
        ['what a parser was given', 'Unexpected token \'H\', "Hi Asha, "... is not valid JSON', 'Unexpected token … is not valid JSON'],
        ['the value a database refused', 'Key (name, email)=(Asha Sharma (Goa), a@b.co) already exists.', 'Key (name, email)=([value]) already exists.'],
        ['a refused value in words of another kind', 'Failing row: (name)=(Asha), more of Asha', 'Failing row: (name)=([value])'],
        ['a link’s secret', 'GET https://splitit.test/claim/Zk3-secret?next=/x failed', 'GET https://splitit.test/claim/[id] failed'],
        ['a database password', 'connect postgresql://owner:hunter2@db.example.com/main', 'connect [address]'],
    ])('%s', (_, text, cleaned) => {
        expect(cleanText(text)).toBe(cleaned);
    });

    it.each([
        'Cannot read properties of undefined (reading \'split\')',
        'Minified React error #418; visit https://react.dev/errors/418 for the full message.',
        'Timed out after 8000ms',
    ])('but not what a programmer needs: %s', (text) => {
        const cleaned = cleanText(text);
        expect(cleaned).toContain(text.split(';')[0].slice(0, 25));
        expect(cleaned).not.toContain('[address]');
    });

    it('keeps a database error’s call and reason, never the query between them', () => {
        const message = [
            '', 'Invalid `prisma.user.create()` invocation:', '', '{', '  data: {', '    name: "Asha Sharma",', '    upiId: "asha@splitxlocal",', '+   email: String', '  }', '}', '', 'Argument `email` is missing.',
        ].join('\n');
        expect(cleanMessage('PrismaClientValidationError', message)).toBe('`prisma.user.create()` Argument `email` is missing.');
        expect(cleanMessage('PrismaClientInitializationError', '\nInvalid `prisma.$queryRaw()` invocation:\n\n\nCan\'t reach database server at `db.test:5432`\n\nPlease make sure your database server is running at `db.test:5432`.'))
            .toBe('`prisma.$queryRaw()` Can\'t reach database server at `db.test:5432`');
    });

    it('turns a page’s address into its kind', () => {
        expect(cleanPath('/groups/cmb3x9k2p0001/journey')).toBe('/groups/[id]/journey');
        expect(cleanPath('/join/goatrip?from=whatsapp#top')).toBe('/join/[id]');
        expect(cleanPath('/claim/abcdef')).toBe('/claim/[id]');
        expect(cleanPath('/transactions/new')).toBe('/transactions/new');
        expect(cleanPath('/dashboard')).toBe('/dashboard');
        expect(cleanPath('/')).toBe('/');
    });

    it('is quick on a very long text', () => {
        const from = performance.now();
        cleanText(`${'a@'.repeat(50_000)}${'9 '.repeat(50_000)}`);
        cleanText(')=('.repeat(50_000));
        expect(performance.now() - from).toBeLessThan(500);
    });
});

describe('reading a stack', () => {
    it('reads Chrome’s and Node’s', () => {
        expect(parseStack([
            'TypeError: x is not a function',
            '    at save (https://splitit.test/_next/static/chunks/a.js:1:200)',
            '    at async Promise.all (index 0)',
            '    at async Object.run (/var/task/.next/server/chunks/b.js:2:30)',
            '    at https://splitit.test/_next/static/chunks/c.js:3:4',
        ].join('\n'))).toEqual([
            { function: 'save', file: 'https://splitit.test/_next/static/chunks/a.js', line: 1, column: 200 },
            { function: 'Object.run', file: '/var/task/.next/server/chunks/b.js', line: 2, column: 30 },
            { file: 'https://splitit.test/_next/static/chunks/c.js', line: 3, column: 4 },
        ]);
    });

    it('reads an iPhone’s', () => {
        expect(parseStack('save@https://splitit.test/_next/static/chunks/a.js:1:200\n@https://splitit.test/_next/static/chunks/c.js:3:4\n[native code]')).toEqual([
            { function: 'save', file: 'https://splitit.test/_next/static/chunks/a.js', line: 1, column: 200 },
            { file: 'https://splitit.test/_next/static/chunks/c.js', line: 3, column: 4 },
        ]);
    });

    it('has nothing to say about nothing', () => {
        expect(parseStack(undefined)).toEqual([]);
        expect(parseStack('Error: no frames here')).toEqual([]);
    });
});

/** Stands in for Sentry, and keeps what it is sent. */
function receiver() {
    const events: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    const calls = vi.fn(async (url: string, init: RequestInit) => {
        events.push({ url, auth: (init.headers as Record<string, string>)['X-Sentry-Auth'], raw: init.body, ...JSON.parse(String(init.body).split('\n')[2]) });
        return new Response(null, { status: 200 });
    });
    vi.stubGlobal('fetch', calls);
    return events;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('reports from the server', () => {
    beforeEach(() => {
        vi.stubEnv('ERROR_REPORTS_DSN', 'https://publickey@sentry.test/42');
        vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'c0d5ae2');
        forgetReports();
    });
    afterEach(() => {
        onLoggedError(undefined);
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('goes nowhere outside production', async () => {
        vi.stubEnv('ERROR_REPORTS_DSN', '');
        vi.stubEnv('VERCEL_ENV', 'preview');
        const events = receiver();
        reportFailure({ doing: 'Group detail error', error: new Error('x') });
        await reportUncaught({ doing: 'GET /x failed', error: new Error('x') });
        await settled();
        expect(events).toHaveLength(0);
    });

    it('says what failed, where and in which version, and nothing about who', async () => {
        const events = receiver();
        const error = Object.assign(new Error('Unique constraint failed for asha@example.com'), { name: 'PrismaClientKnownRequestError', code: 'P2002' });
        await reportUncaught({ doing: 'POST /api/groups/[groupId] failed', error, route: 'POST /api/groups/[groupId]', requestId: 'a'.repeat(32) });

        expect(events).toHaveLength(1);
        const [event] = events;
        expect(event.url).toBe('https://sentry.test/api/42/envelope/');
        expect(event.auth).toContain('sentry_key=publickey');
        expect(event).toMatchObject({
            platform: 'node', level: 'error', environment: 'production', release: 'c0d5ae2',
            transaction: 'POST /api/groups/[groupId]',
            tags: { where: 'server', code: 'P2002', request_id: 'a'.repeat(32) },
            sdk: { settings: { infer_ip: 'never' } },
        });
        expect(event.exception.values[0]).toMatchObject({ type: 'PrismaClientKnownRequestError', value: 'POST /api/groups/[groupId] failed: Unique constraint failed for [address]', mechanism: { handled: false } });
        expect(event.raw).not.toContain('asha');
        expect(event).not.toHaveProperty('user');
        expect(event).not.toHaveProperty('request');
        expect(isReported('a'.repeat(32))).toBe(true);
    });

    it('tells what caused it, and makes do with a plain object', async () => {
        const events = receiver();
        const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
        await reportUncaught({ doing: 'Web push failed', error: new TypeError('fetch failed', { cause }) });
        await reportUncaught({ doing: 'Avatar upload failed', error: { message: 'Bucket not found', name: 'StorageApiError' } });
        await reportUncaught({ doing: 'A key is not valid', error: undefined });
        expect(events.map((event) => event.exception.values[0].value)).toEqual([
            'Web push failed: fetch failed (because of Error ECONNREFUSED: connect ECONNREFUSED)',
            'Avatar upload failed: Bucket not found',
            'A key is not valid',
        ]);
        expect(events[0].tags.code).toBe('ECONNREFUSED');
    });

    it('sends the same error once in ten minutes, then says how many there were', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const events = receiver();
        const fail = () => reportUncaught({ doing: 'Search error', error: new Error('down') });
        await fail(); await fail(); await fail();
        expect(events).toHaveLength(1);
        vi.setSystemTime(Date.now() + 11 * 60_000);
        await fail();
        expect(events).toHaveLength(2);
        expect(events[1].extra.repeatsSinceLastReport).toBe(2);
    });

    it('stops at twenty an hour, and starts again the next', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const events = receiver();
        for (let route = 0; route < 30; route += 1) await reportUncaught({ doing: `Route ${String.fromCharCode(97 + route)} failed`, error: new Error('down') });
        expect(events).toHaveLength(20);
        vi.setSystemTime(Date.now() + 61 * 60_000);
        await reportUncaught({ doing: 'Search error', error: new Error('down') });
        expect(events).toHaveLength(21);
    });

    it('ignores a visitor who left before the answer', async () => {
        const events = receiver();
        await reportUncaught({ doing: 'GET /x failed', error: new DOMException('gone', 'AbortError') });
        expect(events).toHaveLength(0);
    });

    it('survives Sentry being out of reach', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
        await expect(reportUncaught({ doing: 'Search error', error: new Error('down') })).resolves.toBeUndefined();
    });

    it('names the source file and line, from the map beside the built one', async () => {
        const folder = mkdtempSync(join(tmpdir(), 'reports-'));
        const chunks = join(folder, '.next', 'server', 'chunks');
        mkdirSync(chunks, { recursive: true });
        // Built line 1, column 0 is line 7, column 2 of the source.
        writeFileSync(join(chunks, 'x.js.map'), JSON.stringify({ version: 3, sources: ['../../../src/app/api/groups/%5BgroupId%5D/route.ts'], names: [], mappings: 'AAME' }));
        const events = receiver();
        const error = new Error('down');
        error.stack = [
            'Error: down',
            `    at o (${join(chunks, 'x.js')}:1:1)`,
            `    at p (${join(chunks, 'unmapped.js')}:1:9)`,
            '    at q (/var/task/node_modules/next/dist/server/base.js:4:5)',
        ].join('\n');
        await reportUncaught({ doing: 'Group detail error', error });
        rmSync(folder, { recursive: true });

        expect(events[0].exception.values[0].stacktrace.frames).toEqual([
            { filename: 'node_modules/next/dist/server/base.js', abs_path: 'node_modules/next/dist/server/base.js', function: 'q', lineno: 4, colno: 5, in_app: false },
            { filename: '.next/server/chunks/unmapped.js', abs_path: '.next/server/chunks/unmapped.js', function: 'p', lineno: 1, colno: 9, in_app: false },
            { filename: 'src/app/api/groups/[groupId]/route.ts', abs_path: 'src/app/api/groups/[groupId]/route.ts', lineno: 7, colno: 3, in_app: true },
        ]);
    });

    it('is told of every error the code logs, and a failing listener harms nothing', async () => {
        vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        const events = receiver();
        onLoggedError((doing, fields) => reportFailure({ doing, error: fields.err }));
        logger.error('Group detail error', { err: new Error('down') });
        logger.warn('Only a warning');
        await settled();
        expect(events.map((event) => event.exception.values[0].value)).toEqual(['Group detail error: down']);
        expect(events[0].exception.values[0].mechanism.handled).toBe(true);

        onLoggedError(() => { throw new Error('listener'); });
        expect(() => logger.error('Another')).not.toThrow();
    });

    describe('about a page', () => {
        const page = { name: 'TypeError', message: 'x is undefined', stack: `at a (${SITE}/_next/static/chunks/a.js?v=2:1:200)\nat b (chrome-extension://abc/x.js:1:2)`, page: '/groups/cmb3x9k2p0001', build: 'c0d5ae2875', installed: true, handled: false };
        const post = (body: unknown, headers: Record<string, string> = {}) => POST(new Request(`${SITE}/api/error-report`, {
            method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { origin: SITE, host: 'splitit.test', 'user-agent': 'iPhone Safari', cookie: 'secret=1', ...headers },
        }));

        it('is passed on, cleaned again', async () => {
            const events = receiver();
            const response = await post({ ...page, message: 'Bad asha@example.com' });
            await settled();
            expect(response.status).toBe(204);
            expect(events[0]).toMatchObject({
                platform: 'javascript', transaction: '/groups/[id]', release: 'c0d5ae2875',
                tags: { where: 'browser', installed: 'true' },
                request: { headers: { 'User-Agent': 'iPhone Safari' } },
            });
            expect(Object.keys(events[0].request.headers)).toEqual(['User-Agent']);
            expect(events[0].exception.values[0].value).toBe('Bad [address]');
            expect(events[0].exception.values[0].stacktrace.frames.map((frame: { filename: string; in_app: boolean }) => [frame.filename, frame.in_app])).toEqual([
                ['[elsewhere]', false], [`${SITE}/_next/static/chunks/a.js`, true],
            ]);
        });

        it('is left alone when it is all an extension’s doing', () => {
            receiver();
            expect(reportFromPage({ ...page, stack: 'at b (chrome-extension://abc/x.js:1:2)' }, SITE, null)).toBe(false);
            expect(reportFromPage({ ...page, stack: '' }, SITE, null)).toBe(true);
            expect(reportFromPage({ ...page, stack: '' }, SITE, null)).toBe(false);
        });

        it('is refused from another site, too long, or not a report', async () => {
            const events = receiver();
            expect((await post(page, { origin: 'https://elsewhere.test' })).status).toBe(403);
            expect((await post(page, { origin: 'null' })).status).toBe(403);
            expect((await post('x'.repeat(17_000))).status).toBe(413);
            expect((await post('{')).status).toBe(400);
            expect((await post({ ...page, handled: 'yes' })).status).toBe(400);
            await settled();
            expect(events).toHaveLength(0);
        });
    });
});

describe('what a page tells', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    let sent: Record<string, unknown>[];

    beforeEach(() => {
        sent = [];
        listeners.clear();
        forgetReported();
        vi.stubGlobal('window', {
            location: { pathname: '/groups/cmb3x9k2p0001' },
            matchMedia: () => ({ matches: true }),
            addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
        });
        vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(); }));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('is the error, cleaned, the kind of page and no words from the stack', () => {
        const error = new TypeError('No split for asha@example.com');
        error.stack = `TypeError: No split for asha@example.com\n    at a (${SITE}/a.js:1:2)`;
        reportPageError(error);
        expect(sent).toEqual([{ name: 'TypeError', message: 'No split for [address]', stack: `    at a (${SITE}/a.js:1:2)`, page: '/groups/[id]', build: '', installed: true, handled: true }]);
    });

    it('comes from errors nothing caught, and from promises', () => {
        watchPageErrors();
        listeners.get('error')?.({ message: 'Uncaught TypeError: a', error: new TypeError('a') });
        listeners.get('error')?.({ message: 'Uncaught b', error: null, filename: `${SITE}/b.js`, lineno: 3, colno: 4 });
        listeners.get('error')?.({ target: 'an image that failed to load' });
        listeners.get('unhandledrejection')?.({ reason: { secret: 'Asha' } });
        expect(sent.map(({ message, handled }) => [message, handled])).toEqual([['a', false], ['Uncaught b', false], ['Something that isn’t an error was thrown (object)', false]]);
        expect(sent[1].stack).toBe(`at ${SITE}/b.js:3:4`);
        expect(JSON.stringify(sent)).not.toContain('Asha');
    });

    it('leaves out what is no fault of the page', () => {
        watchPageErrors();
        for (const reason of [
            new TypeError('Failed to fetch'), new TypeError('Load failed'), new DOMException('closed', 'AbortError'), 'Script error.',
            'ResizeObserver loop completed with undelivered notifications.', Object.assign(new Error('Failed to load chunk /x.js'), { name: 'ChunkLoadError' }),
        ]) listeners.get('unhandledrejection')?.({ reason });
        reportPageError(Object.assign(new Error('An error occurred in the Server Components render.'), { digest: '123' }));
        expect(sent).toEqual([]);
        // Unless loading the new version didn't help either.
        reportPageError(Object.assign(new Error('Failed to load chunk /x.js'), { name: 'ChunkLoadError' }));
        expect(sent).toHaveLength(1);
    });

    it('is said once, and at most five times from one page', () => {
        reportPageError(new Error('same'));
        reportPageError(new Error('same'));
        for (const letter of 'abcdefgh') reportPageError(new Error(letter));
        expect(sent).toHaveLength(5);
    });

    it('never breaks the page further', () => {
        vi.stubGlobal('fetch', () => { throw new Error('blocked'); });
        expect(() => reportPageError(new Error('x'))).not.toThrow();
    });
});
