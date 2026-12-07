import { createECDH } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { forgetWebPushKeys, sendWebPush } from '@/lib/webPush';
import { emptyDatabase, person, sessionOf } from './fixtures';

// The website's own notifications (Web Push), on a real Postgres: a browser turns them on and off,
// one browser belongs to one account, and signing out everywhere stops them.

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth }));

const route = await import('@/app/api/push/web/route');
const test = await import('@/app/api/push/web/test/route');
const sessions = await import('@/app/api/me/sessions/route');

function browserKeys() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: Buffer.from('0123456789abcdef').toString('base64url') };
}
function vapidPair() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url') };
}

const APPLE = 'https://web.push.apple.com/QGuQyavXutnMH-1_fqVPUqqA';
const pair = vapidPair();
const sent: string[] = [];

const call = (method: 'POST' | 'DELETE', body: unknown) =>
    route[method](new Request('https://splitit.test/api/push/web', { method, headers: { 'content-type': 'application/json', 'user-agent': 'iPhone Safari' }, body: JSON.stringify(body) }));

beforeEach(async () => {
    await emptyDatabase();
    auth.mockReset();
    forgetWebPushKeys();
    sent.length = 0;
    process.env.VAPID_PUBLIC_KEY = pair.publicKey;
    process.env.VAPID_PRIVATE_KEY = pair.privateKey;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        sent.push(url);
        return new Response(null, { status: 201 });
    }));
});
afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
});
afterAll(() => prisma.$disconnect());

describe('turning the website’s notifications on and off', () => {
    it('offers the public key, keeps the browser, and sends it a test', async () => {
        const alice = await person('Alice');
        auth.mockResolvedValue(sessionOf(alice));

        expect(await (await route.GET()).json()).toEqual({ enabled: true, publicKey: pair.publicKey });
        expect((await call('POST', { endpoint: APPLE, keys: browserKeys() })).status).toBe(200);
        const saved = await prisma.webPushSubscription.findMany();
        expect(saved).toMatchObject([{ userId: alice.id, endpoint: APPLE, userAgent: 'iPhone Safari' }]);

        const tested = await test.POST(new Request('https://splitit.test/api/push/web/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: APPLE }) }));
        expect(tested.status).toBe(200);
        expect(sent).toEqual([APPLE]);

        expect((await call('DELETE', { endpoint: APPLE })).status).toBe(200);
        expect(await prisma.webPushSubscription.count()).toBe(0);
    });

    it('says when they aren’t set up, and refuses an address that isn’t a push service', async () => {
        const alice = await person('Alice');
        auth.mockResolvedValue(sessionOf(alice));
        expect((await call('POST', { endpoint: 'https://169.254.169.254/latest/meta-data', keys: browserKeys() })).status).toBe(400);
        expect((await call('POST', { endpoint: APPLE, keys: { p256dh: 'x'.repeat(87), auth: 'short' } })).status).toBe(400);

        delete process.env.VAPID_PUBLIC_KEY;
        forgetWebPushKeys();
        expect(await (await route.GET()).json()).toEqual({ enabled: false, publicKey: null });
        expect((await call('POST', { endpoint: APPLE, keys: browserKeys() })).status).toBe(503);

        auth.mockResolvedValue(null);
        expect((await route.GET()).status).toBe(401);
    });

    it('moves a browser to whoever turned them on in it last', async () => {
        const alice = await person('Alice');
        const bob = await person('Bob');
        auth.mockResolvedValue(sessionOf(alice));
        await call('POST', { endpoint: APPLE, keys: browserKeys() });
        auth.mockResolvedValue(sessionOf(bob));
        await call('POST', { endpoint: APPLE, keys: browserKeys() });
        expect(await prisma.webPushSubscription.findMany({ select: { userId: true } })).toEqual([{ userId: bob.id }]);

        expect(await sendWebPush([alice.id], { title: 'For Alice', body: '' })).toBe(0);
        expect(await sendWebPush([bob.id], { title: 'For Bob', body: '' })).toBe(1);
    });

    it('stops them all on “sign out of all devices”, and forgets a browser its service says is gone', async () => {
        const alice = await person('Alice');
        auth.mockResolvedValue(sessionOf(alice));
        await call('POST', { endpoint: APPLE, keys: browserKeys() });
        await call('POST', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: browserKeys() });
        expect((await sessions.DELETE()).status).toBe(200);
        expect(await prisma.webPushSubscription.count()).toBe(0);

        await call('POST', { endpoint: APPLE, keys: browserKeys() });
        vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 410 })));
        expect(await sendWebPush([alice.id], { title: 'Gone', body: '' })).toBe(0);
        expect(await prisma.webPushSubscription.count()).toBe(0);
    });
});
