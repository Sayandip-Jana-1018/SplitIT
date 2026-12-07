import { createECDH } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSubscription, forgetWebPush, refreshWebPush, testWebPush, turnOffWebPush, turnOnWebPush, webPushSupported } from '@/lib/webPushClient';

// The browser's half of the website's notifications, in a pretend browser: a service worker, its
// PushManager, Notification's permission and fetch, each recording what the page asked of it.

function siteKey() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    return ecdh.getPublicKey();
}

const ENDPOINT = 'https://web.push.apple.com/QGuQyavXutnMH-1_fqVPUqqA';

function subscriptionWith(key: Buffer | null) {
    return {
        endpoint: ENDPOINT,
        options: { applicationServerKey: key ? new Uint8Array(key).buffer : null },
        toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'browser-key', auth: 'browser-auth' } }),
        unsubscribe: vi.fn(async () => true),
    };
}

type FakeSubscription = ReturnType<typeof subscriptionWith>;

let held: FakeSubscription | null;
let registered: boolean;
let permission: NotificationPermission;
let answer: NotificationPermission;
let replies: Response[];
const calls: { url: string; method: string; body: unknown }[] = [];

const pushManager = {
    getSubscription: vi.fn(async () => held),
    subscribe: vi.fn(async ({ applicationServerKey }: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
        held = subscriptionWith(Buffer.from(applicationServerKey));
        return held;
    }),
};
const registration = { pushManager };
const serviceWorker = {
    getRegistration: vi.fn(async () => (registered ? registration : undefined)),
    register: vi.fn(async () => {
        registered = true;
        return registration;
    }),
    get ready() {
        return Promise.resolve(registration);
    },
};

beforeEach(() => {
    held = null;
    registered = false;
    permission = 'default';
    answer = 'granted';
    replies = [];
    calls.length = 0;
    vi.clearAllMocks();
    const Notification = {
        get permission() {
            return permission;
        },
        requestPermission: vi.fn(async () => {
            permission = answer;
            return answer;
        }),
    };
    vi.stubGlobal('window', { PushManager: class {}, Notification });
    vi.stubGlobal('Notification', Notification);
    vi.stubGlobal('navigator', { serviceWorker });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) });
        return replies.shift() ?? new Response('{}', { status: 200 });
    }));
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('whether this browser can have them', () => {
    it('needs a service worker, PushManager and Notification', () => {
        expect(webPushSupported()).toBe(true);
        vi.stubGlobal('window', {});
        expect(webPushSupported()).toBe(false);
        vi.stubGlobal('window', undefined);
        expect(webPushSupported()).toBe(false);
    });

    it('has no subscription without support, or before the worker is registered', async () => {
        expect(await currentSubscription()).toBeNull();
        vi.stubGlobal('window', {});
        expect(await currentSubscription()).toBeNull();
    });
});

describe('turning them on', () => {
    it('asks first, and does nothing more when the answer is no', async () => {
        answer = 'denied';
        expect(await turnOnWebPush(siteKey().toString('base64url'))).toBe('denied');
        expect(serviceWorker.register).not.toHaveBeenCalled();
        expect(calls).toEqual([]);
    });

    it('registers the worker, subscribes with the site key, and tells the server', async () => {
        const key = siteKey();
        expect(await turnOnWebPush(key.toString('base64url'))).toBe('on');
        expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });
        const asked = pushManager.subscribe.mock.calls[0][0];
        expect(asked.userVisibleOnly).toBe(true);
        expect(Buffer.from(asked.applicationServerKey).equals(key)).toBe(true);
        expect(calls).toEqual([{ url: '/api/push/web', method: 'POST', body: { endpoint: ENDPOINT, keys: { p256dh: 'browser-key', auth: 'browser-auth' } } }]);
    });

    it('keeps a subscription made with the same key, without asking again once allowed', async () => {
        const key = siteKey();
        permission = 'granted';
        registered = true;
        held = subscriptionWith(key);
        const before = held;
        expect(await turnOnWebPush(key.toString('base64url'))).toBe('on');
        expect(Notification.requestPermission).not.toHaveBeenCalled();
        expect(pushManager.subscribe).not.toHaveBeenCalled();
        expect(before.unsubscribe).not.toHaveBeenCalled();
    });

    it('starts again when the site’s key changed', async () => {
        registered = true;
        held = subscriptionWith(siteKey());
        const old = held;
        await turnOnWebPush(siteKey().toString('base64url'));
        expect(old.unsubscribe).toHaveBeenCalled();
        expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
    });

    it('takes a subscription that doesn’t say its key as it is', async () => {
        registered = true;
        held = subscriptionWith(null);
        await turnOnWebPush(siteKey().toString('base64url'));
        expect(pushManager.subscribe).not.toHaveBeenCalled();
    });

    it('says why when the server refuses it', async () => {
        replies = [new Response(JSON.stringify({ error: 'Notifications aren’t set up on this server' }), { status: 503 })];
        await expect(turnOnWebPush(siteKey().toString('base64url'))).rejects.toThrow('Notifications aren’t set up on this server');
        replies = [new Response('not json', { status: 500 })];
        await expect(turnOnWebPush(siteKey().toString('base64url'))).rejects.toThrow('The server did not accept it');
    });
});

describe('with a subscription', () => {
    beforeEach(() => {
        registered = true;
        held = subscriptionWith(siteKey());
    });

    it('tells the server again', async () => {
        await refreshWebPush(held as unknown as PushSubscription);
        expect(calls[0]).toMatchObject({ url: '/api/push/web', method: 'POST' });
    });

    it('turns them off: unsubscribes, then the server forgets it', async () => {
        const subscription = held!;
        await turnOffWebPush();
        expect(subscription.unsubscribe).toHaveBeenCalled();
        expect(calls).toEqual([{ url: '/api/push/web', method: 'DELETE', body: { endpoint: ENDPOINT } }]);
    });

    it('sends a test, and says why when it can’t', async () => {
        await testWebPush();
        expect(calls[0]).toEqual({ url: '/api/push/web/test', method: 'POST', body: { endpoint: ENDPOINT } });
        replies = [new Response(JSON.stringify({ error: 'That browser can’t be reached' }), { status: 502 })];
        await expect(testWebPush()).rejects.toThrow('That browser can’t be reached');
        replies = [new Response('', { status: 500 })];
        await expect(testWebPush()).rejects.toThrow('It could not be sent');
    });

    it('forgets this browser on signing out, even when the server can’t be reached', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new TypeError('offline');
        }));
        const subscription = held!;
        await expect(forgetWebPush()).resolves.toBeUndefined();
        expect(subscription.unsubscribe).toHaveBeenCalled();
    });
});

describe('without a subscription', () => {
    it('has nothing to turn off or forget, and no test to send', async () => {
        await turnOffWebPush();
        await forgetWebPush();
        expect(calls).toEqual([]);
        await expect(testWebPush()).rejects.toThrow('Notifications are off on this device');
    });

    it('never lets signing out fail or wait on a stuck browser', async () => {
        vi.useFakeTimers();
        serviceWorker.getRegistration.mockImplementationOnce(() => new Promise(() => undefined));
        const done = forgetWebPush();
        await vi.advanceTimersByTimeAsync(1500);
        await expect(done).resolves.toBeUndefined();
        serviceWorker.getRegistration.mockImplementationOnce(async () => {
            throw new Error('broken');
        });
        await expect(forgetWebPush()).resolves.toBeUndefined();
    });
});
