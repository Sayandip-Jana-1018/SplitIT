import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { after } from 'next/server';
import { cleanMessage, cleanPath, cleanText } from './clean';
import { parseStack, type Frame } from './stack';
import type { BrowserReport } from './browser';

/**
 * Error reports for the website and its API, sent to Sentry's free plan (B-032): project
 * splitit-web in the amazon-h6 organization. The phone app reports its own crashes to splitit-app
 * (apps/mobile/src/monitoring.ts); what fails on the server while answering it is reported here.
 *
 * Written against Sentry's documented envelope format instead of with its SDK, because the SDK
 * would do less of what is needed and more of what isn't: nearly every route catches its own
 * errors and answers 500, which the SDK never sees; it brings its own tracing beside the request
 * log's OpenTelemetry; and by default it sends addresses, bodies and queries. Here a report holds
 * only what this file puts in it: what failed, where in the code, on which kind of page or route,
 * the version, and for a page the browser. No account, address, body, query or cookie.
 */

/** Sentry's public client key, made to be seen: all it allows is sending a report. */
const DSN = 'https://6648178695319b28c4db321c1c3da926@o4511078216564736.ingest.us.sentry.io/4512649081257984';

const SAME_AGAIN_MS = 10 * 60_000;
/** Of 5,000 a month on the free plan. When the database is down every request fails, in every process. */
const MOST_PER_HOUR = 20;
const HOUR_MS = 60 * 60_000;
const SEND_TIMEOUT_MS = 5_000;
const REMEMBERED_REQUESTS = 200;

interface State {
    /** When each kind of error was last sent, and how often it has happened since. */
    sent: Map<string, { at: number; since: number }>;
    hour: { from: number; count: number };
    /** Requests whose error is already reported, by request id. */
    requests: Set<string>;
}

// One per process: Next bundles a copy of this file into each entry point that uses it.
const globalForReports = globalThis as typeof globalThis & { __splititErrorReports?: State };
const state = (globalForReports.__splititErrorReports ??= { sent: new Map(), hour: { from: 0, count: 0 }, requests: new Set() });

/** Where reports go, or null when they go nowhere: only production reports, or a test that names its own receiver. */
function destination(): { url: string; key: string } | null {
    const dsn = process.env.ERROR_REPORTS_DSN || (process.env.VERCEL_ENV === 'production' ? DSN : '');
    if (!dsn) return null;
    const { origin, username, pathname } = new URL(dsn);
    return { url: `${origin}/api${pathname}/envelope/`, key: username };
}

/**
 * Whether to send this one now. The same error goes at most once in ten minutes, and its next
 * report says how many there were in between.
 */
function admit(kind: string): { repeats: number } | null {
    const now = Date.now();
    const last = state.sent.get(kind);
    if (last && now - last.at < SAME_AGAIN_MS) {
        last.since += 1;
        return null;
    }
    if (now - state.hour.from >= HOUR_MS) {
        state.hour = { from: now, count: 0 };
        for (const [key, { at }] of state.sent) if (now - at >= HOUR_MS) state.sent.delete(key);
    }
    if (state.hour.count >= MOST_PER_HOUR) return null;
    state.hour.count += 1;
    state.sent.set(kind, { at: now, since: 0 });
    return { repeats: last?.since ?? 0 };
}

function remember(requestId: string | undefined) {
    if (!requestId) return;
    state.requests.add(requestId);
    if (state.requests.size > REMEMBERED_REQUESTS) state.requests.delete(state.requests.values().next().value as string);
}

/** Runs after the response has gone, and keeps the server awake until it is done. */
function inBackground(work: () => Promise<void>) {
    try {
        after(work);
    } catch {
        // Outside a request, as when its span ends: ask Vercel directly, or just let it run.
        const running = work();
        const vercel = (globalThis as Record<symbol, { get?: () => { waitUntil?: (work: Promise<void>) => void } | undefined } | undefined>)[Symbol.for('@vercel/request-context')];
        vercel?.get?.()?.waitUntil?.(running);
    }
}

const BUILT_FILE = /[\\/]\.next[\\/]server[\\/].*\.js$/;

/** The path from the project's own folder: `/var/task/node_modules/x/y.js` → `node_modules/x/y.js`. */
function fromProject(file: string) {
    return file
        // A source map writes `[groupId]` as `%5BgroupId%5D`.
        .replaceAll('%5B', '[').replaceAll('%5D', ']').replaceAll('%20', ' ')
        .replaceAll('\\', '/')
        .replace(/^file:\/+/, '/')
        .replace(/^.*?\/(?=(node_modules|\.next)\/)/, '')
        .replace(/^(\.\.\/)+/, '');
}

/**
 * Where a server frame is in the source. The build squeezes many files into one; the map it leaves
 * beside it (shipped with the API by next.config.ts) says which file and line each part came from.
 */
async function toSource(frames: Frame[]): Promise<Frame[]> {
    const maps = new Map<string, Promise<SourceMap | null>>();
    const mapOf = (file: string) => {
        const path = file.replace(/^file:\/\/(?=\/)/, '');
        const known = maps.get(path) ?? readFile(/* turbopackIgnore: true */ `${path}.map`, 'utf8')
            .then((text) => new SourceMap(JSON.parse(text) as SourceMapPayload))
            .catch(() => null);
        maps.set(path, known);
        return known;
    };
    return Promise.all(frames.map(async (frame) => {
        const map = BUILT_FILE.test(frame.file) ? await mapOf(frame.file) : null;
        const found = map?.findEntry(frame.line - 1, frame.column - 1);
        if (!found || !('originalSource' in found) || !found.originalSource) return { ...frame, file: fromProject(frame.file) };
        // The built file's function names are shortened to a letter or two, so they are left out.
        return { file: fromProject(found.originalSource), line: found.originalLine + 1, column: found.originalColumn + 1 };
    }));
}

/** Sentry wants the oldest call first. */
function stacktrace(frames: Frame[], isOurs: (file: string) => boolean) {
    if (frames.length === 0) return {};
    return {
        stacktrace: {
            frames: frames.toReversed().map(({ file, line, column, function: name }) => ({
                filename: file,
                abs_path: file,
                ...(name ? { function: name } : {}),
                lineno: line,
                colno: column,
                in_app: isOurs(file),
            })),
        },
    };
}

async function send(event: Record<string, unknown>) {
    const to = destination();
    if (!to) return;
    const id = randomUUID().replaceAll('-', '');
    const now = new Date().toISOString();
    const body = [
        { event_id: id, sent_at: now },
        { type: 'event' },
        {
            event_id: id,
            timestamp: now,
            level: 'error',
            environment: 'production',
            release: process.env.VERCEL_GIT_COMMIT_SHA,
            // Sentry otherwise files a report under the address it came from.
            sdk: { name: 'splitit.website', version: '1.0.0', settings: { infer_ip: 'never' } },
            ...event,
        },
    ].map((part) => JSON.stringify(part)).join('\n');
    try {
        await fetch(to.url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-sentry-envelope',
                'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=splitit-website/1.0.0, sentry_key=${to.key}`,
            },
            body,
            cache: 'no-store',
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
    } catch {
        // The log line is still there. Logging this one as an error would report it, and round it would go.
    }
}

interface ServerFailure {
    /** What the code was doing, in its own fixed words: a log line's message. */
    doing: string;
    error?: unknown;
    /** The route's pattern, never its address: `POST /api/groups/[groupId]`. */
    route?: string;
    requestId?: string;
    /** Something caught it and answered (true), or nothing did (false). */
    handled?: boolean;
}

interface Described {
    name: string;
    code?: string;
    said: string;
    stack?: string;
}

/** An error's name, code and cleaned words, with those of what caused it: "fetch failed" alone explains nothing. */
function describe(error: unknown, causes = 2): Described {
    // Some libraries hand back a plain object with a message instead of an Error.
    if (typeof error !== 'object' || error === null || !('message' in error) || typeof error.message !== 'string') return { name: 'Error', said: '' };
    const name = 'name' in error && typeof error.name === 'string' && error.name ? error.name : 'Error';
    const code = 'code' in error && /^[\w-]{1,40}$/.test(String(error.code)) ? String(error.code) : undefined;
    const cause = causes > 0 && 'cause' in error && error.cause ? describe(error.cause, causes - 1) : undefined;
    const because = cause?.said ? ` (because of ${[cause.name, cause.code].filter(Boolean).join(' ')}: ${cause.said})` : '';
    return {
        name,
        code: code ?? cause?.code,
        said: `${cleanMessage(name, error.message)}${because}`,
        stack: 'stack' in error && typeof error.stack === 'string' ? error.stack : undefined,
    };
}

/** The visitor left before the answer was ready. */
const LEFT_EARLY = new Set(['AbortError', 'ResponseAborted']);

/** Reports a failure on the server. Settles when it is sent, or at once when it isn't. */
async function report({ doing, error, route, requestId, handled = true }: ServerFailure) {
    if (!destination()) return;
    remember(requestId);

    const { name, code, said, stack } = describe(error);
    if (!handled && LEFT_EARLY.has(name)) return;
    const kind = [doing, name, code ?? '', said];
    const admitted = admit(kind.join('|'));
    if (!admitted) return;

    await send({
        platform: 'node',
        transaction: route,
        // Grouped by what failed: the built files' names change with every version.
        fingerprint: kind,
        tags: { where: 'server', ...(code ? { code } : {}), ...(requestId ? { request_id: requestId } : {}) },
        extra: { repeatsSinceLastReport: admitted.repeats },
        exception: {
            values: [{
                type: name,
                value: said ? `${doing}: ${said}` : doing,
                mechanism: { type: 'splitit', handled },
                ...stacktrace(await toSource(parseStack(stack)), (file) => file.startsWith('src/')),
            }],
        },
    });
}

/** Reports a failure the code caught and logged (lib/logger.ts), once the response has gone. */
export function reportFailure(failure: ServerFailure) {
    if (!destination()) return;
    // Marked now, not after the response: the request's own end looks for it.
    remember(failure.requestId);
    inBackground(() => report(failure));
}

/** Reports what nothing caught. Next.js waits for it (src/instrumentation.ts). */
export function reportUncaught(failure: Omit<ServerFailure, 'handled'>) {
    return report({ ...failure, handled: false });
}

/** Whether something already said why this request failed. */
export function isReported(requestId: string) {
    return state.requests.has(requestId);
}

/** Passes on what a page told about its error. False when it isn't worth passing on. */
export function reportFromPage(page: BrowserReport, site: string, userAgent: string | null): boolean {
    const frames = parseStack(page.stack).map((frame) => ({ ...frame, file: frame.file.split(/[?#]/)[0] }));
    const isOurs = (file: string) => file.startsWith(`${site}/`);
    // Every line of it is in someone else's code: a browser extension, or a script an in-app browser added.
    if (frames.length > 0 && !frames.some(({ file }) => isOurs(file))) return false;
    if (!destination()) return false;

    const name = cleanText(page.name).slice(0, 80) || 'Error';
    const message = cleanMessage(name, page.message);
    const admitted = admit(['page', name, message].join('|'));
    if (!admitted) return false;

    inBackground(() => send({
        platform: 'javascript',
        transaction: cleanPath(page.page),
        ...(/^[0-9a-f]{7,40}$/.test(page.build) ? { release: page.build } : {}),
        tags: { where: 'browser', installed: String(page.installed) },
        extra: { repeatsSinceLastReport: admitted.repeats },
        // Sentry reads the browser and the system from it.
        ...(userAgent ? { request: { headers: { 'User-Agent': userAgent.slice(0, 400) } } } : {}),
        exception: {
            values: [{
                type: name,
                value: message,
                mechanism: { type: 'splitit', handled: page.handled },
                ...stacktrace(frames.map((frame) => (isOurs(frame.file) ? frame : { ...frame, file: '[elsewhere]' })), isOurs),
            }],
        },
    }));
    return true;
}

/** For tests: forget what has been sent. */
export function forgetReports() {
    state.sent.clear();
    state.requests.clear();
    state.hour = { from: 0, count: 0 };
}
