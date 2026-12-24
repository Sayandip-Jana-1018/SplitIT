import { globSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn(async () => undefined) }));
vi.mock('next-auth/react', () => ({ signOut }));

import { attemptFor } from '@/lib/idempotency';
import { failureText, NetworkTaggedError, onRestrictedNetworkSignal } from '@/lib/networkErrors';
import { fetcher } from '@/lib/swr';
import { inTime, webFetch } from '@/lib/webFetch';

// The website's own requests when things go wrong (docs/mobile/ROADMAP.md, Phase 8 step 6): what
// each failure is taken for, and what the person is told.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wifiPage = () => new Response('<html>Sign in to Café Wi-Fi</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
const network = vi.fn<typeof fetch>();
/** A request nothing answers, until whoever asked lets go. */
const silence: typeof fetch = (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));

const variantOf = (work: Promise<unknown>) => work.then(() => 'answered', (error: unknown) => (error instanceof NetworkTaggedError ? error.variant : String(error)));

beforeEach(() => {
    const events = new EventTarget();
    vi.stubGlobal('window', Object.assign(events, { location: { href: '' } }));
    vi.stubGlobal('location', { pathname: '/groups/g1', search: '?tab=chat' });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', network);
    network.mockReset();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('webFetch', () => {
    it('passes an answer on whole, refusals included', async () => {
        network.mockResolvedValueOnce(json({ id: 'e1' }, 201)).mockResolvedValueOnce(json({ error: 'No' }, 400)).mockResolvedValueOnce(new Response(null, { status: 204 }));
        const made = await webFetch('/api/transactions', { method: 'POST' });
        expect([made.status, await made.json()]).toEqual([201, { id: 'e1' }]);
        expect(await (await webFetch('/api/transactions')).json()).toEqual({ error: 'No' });
        expect((await webFetch('/api/push/web')).status).toBe(204);
        expect(network.mock.calls[0]).toEqual(['/api/transactions', expect.objectContaining({ method: 'POST', credentials: 'same-origin' })]);
    });

    it('stops waiting after its limit, also when only the body stalls', async () => {
        vi.useFakeTimers();
        network.mockImplementationOnce(silence);
        const never = variantOf(webFetch('/api/groups'));
        await vi.advanceTimersByTimeAsync(20_000);
        expect(await never).toBe('slow');

        network.mockImplementationOnce(async (_url, init) => new Response(new ReadableStream({
            start(half) {
                half.enqueue(new TextEncoder().encode('{"gro'));
                init?.signal?.addEventListener('abort', () => half.error(new DOMException('Aborted', 'AbortError')));
            },
        })));
        const cut = variantOf(webFetch('/api/groups', { timeoutMs: 5_000 }));
        await vi.advanceTimersByTimeAsync(5_000);
        expect(await cut).toBe('slow');
    });

    it('takes a lost connection, and a Wi-Fi’s own page, for what they are, never for an answer', async () => {
        network.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(wifiPage());
        expect(await variantOf(webFetch('/api/transactions', { method: 'POST' }))).toBe('restricted');
        expect(await variantOf(webFetch('/api/transactions', { method: 'POST' }))).toBe('restricted');
        vi.stubGlobal('navigator', { onLine: false });
        network.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        expect(await variantOf(webFetch('/api/groups'))).toBe('offline');
    });

    it('lets a page that moved on go quietly, without calling it a failure', async () => {
        network.mockImplementationOnce(silence);
        const page = new AbortController();
        const asked = webFetch('/api/recap', { signal: page.signal });
        page.abort();
        await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('leads an ended session to sign-in and back here, unless the page is for anyone', async () => {
        network.mockImplementation(async () => json({ error: 'Unauthorized' }, 401));
        expect((await webFetch('/api/groups/join?code=x', { signedOutOk: true })).status).toBe(401);
        expect(signOut).not.toHaveBeenCalled();
        await expect(webFetch('/api/groups/g1')).rejects.toThrow('Your session has ended');
        await vi.waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/login?callbackUrl=%2Fgroups%2Fg1%3Ftab%3Dchat' }));
    });
});

describe('fetcher', () => {
    it('answers data, and throws for anything that isn’t SplitIT’s', async () => {
        const blocked = vi.fn();
        const stop = onRestrictedNetworkSignal(blocked);
        network.mockResolvedValueOnce(json([{ id: 'g1' }]));
        expect(await fetcher('/api/groups')).toEqual([{ id: 'g1' }]);

        network.mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json({}, 404));
        expect(await variantOf(fetcher('/api/groups'))).toBe('server');
        expect(await variantOf(fetcher('/api/groups'))).toBe('network');
        expect(blocked).not.toHaveBeenCalled();

        network.mockResolvedValueOnce(wifiPage()).mockResolvedValueOnce(new Response('{"cut', { headers: { 'content-type': 'application/json' } }));
        expect(await variantOf(fetcher('/api/groups'))).toBe('restricted');
        expect(await variantOf(fetcher('/api/groups'))).toBe('restricted');
        expect(blocked).toHaveBeenCalledTimes(2);
        stop();
    });
});

describe('inTime', () => {
    it('gives the work its answer, its failure, or the limit', async () => {
        expect(await inTime(Promise.resolve('signed in'))).toBe('signed in');
        expect(await variantOf(inTime(Promise.reject(new TypeError('Failed to fetch'))))).toBe('restricted');
        vi.useFakeTimers();
        const late = variantOf(inTime(new Promise(() => undefined), 3_000));
        await vi.advanceTimersByTimeAsync(3_000);
        expect(await late).toBe('slow');
    });
});

describe('what a person is told', () => {
    it('is one sentence that says what to do', () => {
        expect(failureText(new NetworkTaggedError('offline'))).toBe('You’re offline. Reconnect and try again.');
        expect(failureText(new NetworkTaggedError('restricted'))).toContain('Couldn’t reach SplitIT');
        expect(failureText(new NetworkTaggedError('slow', 'SplitIT didn’t answer in time.'))).toBe('SplitIT didn’t answer in time.');
        expect(failureText(new Error('undefined is not a function'))).toBe('Something went wrong. Please try again.');
    });
});

describe('attemptFor', () => {
    it('keeps the key while nothing changed, and makes a new one once something did', () => {
        const first = attemptFor(null, { name: 'Goa' });
        expect(first.key).toMatch(/^[A-Za-z0-9_-]{16,100}$/);
        expect(attemptFor(first, { name: 'Goa' })).toBe(first);
        expect(attemptFor(first, { name: 'Goa 2' }).key).not.toBe(first.key);
        expect(attemptFor(null, { name: 'Goa' }, () => 'made-by-the-phone').key).toBe('made-by-the-phone');
    });
});

describe('every page’s requests', () => {
    // A bare fetch has no time limit and passes a Wi-Fi's page off as an answer.
    const ALLOWED: Record<string, string> = {
        'src/components/providers/DbKeepAlive.tsx': 'nobody waits for it',
    };

    it('go through webFetch', () => {
        const files = globSync(['src/app/**/*.tsx', 'src/components/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}']).map((file) => file.replaceAll('\\', '/'));
        expect(files.length).toBeGreaterThan(100);
        const bare = files.filter((file) => !ALLOWED[file] && /(?<![\w.])fetch\(/.test(readFileSync(file, 'utf8')));
        expect(bare).toEqual([]);
    });
});
