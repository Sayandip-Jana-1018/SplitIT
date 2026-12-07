import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import { decodeProtectedHeader, importJWK, jwtVerify } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
    webPushSubscription: {
        findMany: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
        upsert: vi.fn(),
    },
}));
vi.mock('@/lib/db', () => ({ prisma: db }));

const { encryptPayload, forgetWebPushKeys, isPushEndpoint, payloadOf, sendWebPush, validKeys, webPushPublicKey } = await import('@/lib/webPush');

const b64 = (value: string) => Buffer.from(value, 'base64url');

// RFC 8291, Appendix A: the worked example, byte for byte.
const RFC = {
    plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
    asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', // gitleaks:allow (RFC 8291 Appendix A's published example key, not a secret)
    uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', // gitleaks:allow (RFC 8291 Appendix A's published example key, not a secret)
    salt: 'DGv6ra1nlYgDCS1FRnbzlw',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg', // gitleaks:allow (RFC 8291 Appendix A's example, not a secret)
    header: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

/** What a browser does with a push: decrypts it with its own private key (RFC 8291, the receiving side). */
function decrypt(body: Buffer, browserPrivate: Buffer, browserPublic: Buffer, authSecret: Buffer): Buffer {
    const salt = body.subarray(0, 16);
    const idLength = body.readUInt8(20);
    const serverPublic = body.subarray(21, 21 + idLength);
    const sealed = body.subarray(21 + idLength);
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(browserPrivate);
    const shared = ecdh.computeSecret(serverPublic);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), browserPublic, serverPublic]);
    const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, info, 32));
    const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const decipher = createDecipheriv('aes-128-gcm', key, nonce);
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    const padded = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
    expect(padded.at(-1)).toBe(2);
    return padded.subarray(0, -1);
}

/** A fresh browser: its key pair and auth secret. */
function browser() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const auth = Buffer.from('0123456789abcdef');
    return {
        privateKey: ecdh.getPrivateKey(),
        publicKey: ecdh.getPublicKey(),
        auth,
        keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
    };
}

/** A VAPID key pair as the owner would enter it in Vercel. */
function vapidPair() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url') };
}

describe('encryptPayload', () => {
    it('matches RFC 8291 Appendix A byte for byte', () => {
        const body = encryptPayload({ p256dh: RFC.uaPublic, auth: RFC.auth }, b64(RFC.plaintext), {
            salt: b64(RFC.salt),
            serverPrivateKey: b64(RFC.asPrivate),
        });
        expect(body.equals(Buffer.concat([b64(RFC.header), b64(RFC.ciphertext)]))).toBe(true);
    });

    it('is read back by the browser it was made for, with fresh keys each time', () => {
        const someone = browser();
        const message = Buffer.from(JSON.stringify({ title: 'Asha added an expense', body: '₹450 · Dinner' }));
        const first = encryptPayload(someone.keys, message);
        const second = encryptPayload(someone.keys, message);
        expect(first.equals(second)).toBe(false);
        expect(decrypt(first, someone.privateKey, someone.publicKey, someone.auth).toString()).toBe(message.toString());
        expect(decrypt(Buffer.concat([b64(RFC.header), b64(RFC.ciphertext)]), b64(RFC.uaPrivate), b64(RFC.uaPublic), b64(RFC.auth))).toEqual(b64(RFC.plaintext));
    });

    it('declares a 4096-byte record and the 65-byte server key in its header', () => {
        const body = encryptPayload(browser().keys, Buffer.from('hi'));
        expect(body.readUInt32BE(16)).toBe(4096);
        expect(body.readUInt8(20)).toBe(65);
        expect(body[21]).toBe(0x04);
    });
});

describe('isPushEndpoint', () => {
    it.each([
        'https://fcm.googleapis.com/fcm/send/abc:APA91b',
        'https://web.push.apple.com/QGuQyavXutnMH-1_fqVPUqqA',
        'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
        'https://wns2-pn1p.notify.windows.com/w/?token=BQYAAA',
    ])('accepts the push service at %s', (endpoint) => {
        expect(isPushEndpoint(endpoint)).toBe(true);
    });

    it.each([
        'http://fcm.googleapis.com/fcm/send/abc',
        'https://fcm.googleapis.com:8443/fcm/send/abc',
        'https://user:pass@fcm.googleapis.com/fcm/send/abc',
        'https://fcm.googleapis.com.evil.example/x',
        'https://evilpush.apple.com.example/x',
        'https://169.254.169.254/latest/meta-data',
        'https://localhost/push',
        'not a url',
    ])('refuses %s', (endpoint) => {
        expect(isPushEndpoint(endpoint)).toBe(false);
    });
});

describe('validKeys', () => {
    it('wants a P-256 point and a 16-byte secret', () => {
        expect(validKeys(browser().keys)).toBe(true);
        expect(validKeys({ p256dh: RFC.uaPublic, auth: 'c2hvcnQ' })).toBe(false);
        expect(validKeys({ p256dh: Buffer.alloc(65, 3).toString('base64url'), auth: RFC.auth })).toBe(false);
    });
});

describe('payloadOf', () => {
    it('keeps a long message inside one record', () => {
        const payload = payloadOf({ title: 'x'.repeat(500), body: 'y'.repeat(9000), link: '/groups/abc', type: 'new_expense' });
        expect(payload.length).toBeLessThan(3000);
        const parsed = JSON.parse(payload.toString());
        expect(parsed.title).toHaveLength(120);
        expect(parsed.link).toBe('/groups/abc');
    });
});

describe('sendWebPush', () => {
    const someone = browser();
    const pair = vapidPair();
    const requests: { url: string; init: RequestInit }[] = [];

    beforeEach(() => {
        forgetWebPushKeys();
        requests.length = 0;
        vi.stubEnv('VAPID_PUBLIC_KEY', pair.publicKey);
        vi.stubEnv('VAPID_PRIVATE_KEY', pair.privateKey);
        vi.stubEnv('VAPID_SUBJECT', 'https://splitit.example');
        db.webPushSubscription.findMany.mockResolvedValue([
            { id: 'sub-1', endpoint: 'https://web.push.apple.com/one', ...someone.keys },
            { id: 'sub-2', endpoint: 'https://fcm.googleapis.com/fcm/send/gone', ...someone.keys },
        ]);
        db.webPushSubscription.delete.mockResolvedValue({});
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            requests.push({ url, init });
            return new Response(null, { status: url.endsWith('/gone') ? 410 : 201 });
        }));
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('sends nothing, and offers nothing, without the VAPID keys', async () => {
        vi.stubEnv('VAPID_PUBLIC_KEY', '');
        forgetWebPushKeys();
        expect(await webPushPublicKey()).toBeNull();
        expect(await sendWebPush(['user-1'], { title: 't', body: 'b' })).toBe(0);
        expect(db.webPushSubscription.findMany).not.toHaveBeenCalled();
    });

    it('treats a broken key pair as not set up', async () => {
        vi.stubEnv('VAPID_PRIVATE_KEY', 'too-short');
        forgetWebPushKeys();
        expect(await webPushPublicKey()).toBeNull();
    });

    it('encrypts for each browser, signs for its push service, and forgets a gone one', async () => {
        const sent = await sendWebPush(['user-1', 'user-1'], { title: 'Asha added an expense', body: '₹450', link: '/groups/g1', type: 'new_expense' });
        expect(sent).toBe(1);
        expect(db.webPushSubscription.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: { in: ['user-1'] } } }));
        expect(db.webPushSubscription.delete).toHaveBeenCalledWith({ where: { id: 'sub-2' } });

        const apple = requests.find((request) => request.url === 'https://web.push.apple.com/one')!;
        const headers = apple.init.headers as Record<string, string>;
        expect(headers['content-encoding']).toBe('aes128gcm');
        expect(headers.ttl).toBe('86400');
        expect(apple.init.redirect).toBe('manual');

        const message = JSON.parse(decrypt(Buffer.from(apple.init.body as Uint8Array), someone.privateKey, someone.publicKey, someone.auth).toString());
        expect(message).toEqual({ title: 'Asha added an expense', body: '₹450', link: '/groups/g1', type: 'new_expense' });

        const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.authorization)!;
        expect(k).toBe(pair.publicKey);
        expect(decodeProtectedHeader(token).alg).toBe('ES256');
        const point = b64(pair.publicKey);
        const publicKey = await importJWK({ kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, 'ES256');
        const { payload } = await jwtVerify(token, publicKey, { audience: 'https://web.push.apple.com' });
        expect(payload.sub).toBe('https://splitit.example');
        expect(payload.exp! - Date.now() / 1000).toBeLessThanOrEqual(12 * 3600 + 5);
    });

    it('never sends to an address that is not a push service', async () => {
        db.webPushSubscription.findMany.mockResolvedValue([{ id: 'sub-x', endpoint: 'https://169.254.169.254/latest', ...someone.keys }]);
        expect(await sendWebPush(['user-1'], { title: 't', body: 'b' })).toBe(0);
        expect(requests).toHaveLength(0);
        expect(db.webPushSubscription.delete).toHaveBeenCalledWith({ where: { id: 'sub-x' } });
    });
});
