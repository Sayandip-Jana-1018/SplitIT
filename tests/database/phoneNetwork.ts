/**
 * A phone and the network between it and the server, for the drills that break them
 * (failureDrills.test.ts, pretendTrip.test.ts). The app's own API client and the server's own route
 * handlers, with a real Postgres behind them; only the network is pretend, so it can fail on cue.
 */
import { createApi, type StoredSession } from '../../apps/mobile/src/api/client';
import { startSession } from '@/lib/mobileAuth';

type Handler = (request: Request, context: never) => Promise<Response>;
type Routes = Partial<Record<string, Handler>>;

const refreshRoute = await import('@/app/api/v1/auth/refresh/route');

/** Every phone route the drills use, with the name its address calls the id by. */
const ROUTES: [RegExp, string, Routes][] = [
    [/^\/api\/v1\/auth\/refresh$/, '', refreshRoute as Routes],
    [/^\/api\/v1\/expenses$/, '', (await import('@/app/api/v1/expenses/route')) as Routes],
    [/^\/api\/v1\/expenses\/([^/]+)$/, 'id', (await import('@/app/api/v1/expenses/[id]/route')) as Routes],
    [/^\/api\/v1\/settlements$/, '', (await import('@/app/api/v1/settlements/route')) as Routes],
    [/^\/api\/v1\/settlements\/([^/]+)$/, 'id', (await import('@/app/api/v1/settlements/[id]/route')) as Routes],
    [/^\/api\/v1\/groups\/([^/]+)\/messages$/, 'groupId', (await import('@/app/api/v1/groups/[groupId]/messages/route')) as Routes],
    [/^\/api\/v1\/personal$/, '', (await import('@/app/api/v1/personal/route')) as Routes],
    [/^\/api\/v1\/personal\/([^/]+)$/, 'id', (await import('@/app/api/v1/personal/[id]/route')) as Routes],
    [/^\/api\/v1\/sync$/, '', (await import('@/app/api/v1/sync/route')) as Routes],
];

/** What can go wrong with one request. */
type Fault =
    /** The server does it; its answer never reaches the phone. */
    | 'answer lost'
    /** The answer starts and stops halfway. */
    | 'answer cut'
    /** The answer starts and then nothing more comes. */
    | 'answer stalls'
    /** The Wi-Fi's own sign-in page answers instead. */
    | 'wifi page'
    /** Too many requests in a minute (src/proxy.ts). */
    | 'busy'
    /** The server breaks before doing anything. */
    | 'server error';

function network() {
    const state = {
        offline: false,
        requests: [] as string[],
        /** What happens to the next requests, in order; refreshing the session isn't one of them (`always` reaches it). */
        faults: [] as (Fault | null)[],
        /** Every request to a path this matches fails with this. */
        always: null as { path: RegExp; fault: Fault } | null,
        /** Called while a request is on its way, after the server has done it: what you do in the meantime. */
        meanwhile: null as (() => void) | null,
        /** The server's news takes this long to come back, once it is written. */
        slowNews: 0,
    };
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

    const fetch = (async (url: string, init: RequestInit = {}) => {
        if (state.offline) throw new TypeError('Network request failed');
        const path = new URL(url).pathname;
        const method = init.method ?? 'GET';
        const route = ROUTES.find(([pattern]) => pattern.test(path));
        const handler = route?.[2][method];
        if (!route || !handler) throw new Error(`No route for ${method} ${path}`);
        state.requests.push(`${method} ${path}`);

        const refreshing = path.endsWith('/refresh');
        const fault = state.always?.path.test(path) ? state.always.fault : refreshing ? undefined : state.faults.shift();
        if (fault === 'busy') return json(429, { success: false, error: 'Too many requests. Please wait a moment.', code: 'RATE_LIMITED' }, { 'Retry-After': '7' });
        if (fault === 'server error') return json(500, { error: 'Couldn’t save that. Try again.', code: 'server_error' });
        if (fault === 'wifi page') return new Response('<html><body>Welcome to Café Wi-Fi. Sign in to continue.</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });

        const id = route[0].exec(path)?.[1];
        const response = await handler(new Request(url, { method, headers: init.headers, body: init.body }), { params: Promise.resolve(id ? { [route[1]]: decodeURIComponent(id) } : {}) } as never);
        const meanwhile = state.meanwhile;
        if (meanwhile && !refreshing) {
            state.meanwhile = null;
            meanwhile();
        }
        if (state.slowNews && path.endsWith('/sync')) await new Promise((resolve) => setTimeout(resolve, state.slowNews));
        if (fault === 'answer lost') throw new TypeError('Network request failed');
        if (fault === 'answer cut' || fault === 'answer stalls') {
            const half = (await response.text()).slice(0, 20);
            const body = new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(half));
                    if (fault === 'answer cut') controller.error(new TypeError('The network connection was lost.'));
                },
            });
            return new Response(body, { status: response.status, headers: response.headers });
        }
        return response;
    }) as typeof globalThis.fetch;
    return { state, fetch };
}

/** Someone's phone, signed in, on its own network. `restart` is the app closed and opened again. */
export async function phoneOf(user: { id: string }, timeoutMs = 250) {
    const net = network();
    const session = await startSession(user.id, { platform: 'android', name: 'Drill phone' });
    const kept = { session: { refreshToken: session.refreshToken, deviceId: session.deviceId } as StoredSession | null, endedWith: undefined as string | null | undefined };
    const open = () =>
        createApi({
            baseUrl: 'https://splitit.test',
            store: { load: async () => kept.session, save: async (next) => void (kept.session = next), clear: async () => void (kept.session = null) },
            device: () => ({ platform: 'android', name: 'Drill phone', appVersion: '0.1.0' }),
            fetch: net.fetch,
            timeoutMs,
            onSignedOut: (code) => void (kept.endedWith = code),
        });
    return { net: net.state, kept, api: open(), restart: open };
}
