import { createCipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { importJWK, SignJWT, type CryptoKey, type KeyObject } from 'jose';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import type { PushMessage } from '@/lib/push';
import { siteUrl } from '@/lib/siteUrl';

/**
 * Notifications for the website itself: a browser, or the app added to an
 * iPhone's Home Screen (iOS 16.4 and later), that turned them on. The phone app
 * gets its own through Firebase (src/lib/push.ts); this is the open Web Push
 * standard every browser speaks, sent straight to the browser's push service.
 *
 * Built on node:crypto and jose, no new package:
 * - the message is encrypted for that one browser (RFC 8291, "aes128gcm"), so
 *   the push service carries it without reading it;
 * - each request is signed with the site's VAPID key (RFC 8292), so a push
 *   service accepts it only from this site.
 *
 * VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY hold the key pair (base64url, the raw
 * 65-byte public point and 32-byte private scalar), entered in Vercel by the
 * owner. Without them nothing is offered and nothing is sent. Sending never
 * throws: like the phone's pushes, it is a courtesy on top of the saved
 * in-app notification.
 */

const TIMEOUT_MS = 5_000;
/** How long a push service keeps a message for a browser that is offline. */
const TTL_SECONDS = 24 * 60 * 60;
/** RFC 8291: one record of at most 4096 bytes; leave room for the header, padding and tag. */
const MAX_PLAINTEXT = 3_000;
const RECORD_SIZE = 4096;

export interface WebPushKeys {
    /** The browser's public key (base64url, 65 bytes). */
    p256dh: string;
    /** The browser's auth secret (base64url, 16 bytes). */
    auth: string;
}

const fromBase64Url = (value: string) => Buffer.from(value, 'base64url');

/**
 * The push services browsers use. A subscription is only kept, and a push only
 * sent, when its endpoint is one of these over https: the address comes from
 * the browser, so without this the server could be made to send requests
 * anywhere.
 */
const PUSH_HOSTS: readonly RegExp[] = [
    /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet
    /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, // Safari, and web apps on an iPhone's Home Screen
    /^(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com$/, // Firefox
    /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/, // Edge on Windows
];

/** Whether a subscription's endpoint is a real browser push service. */
export function isPushEndpoint(endpoint: string): boolean {
    let url: URL;
    try {
        url = new URL(endpoint);
    } catch {
        return false;
    }
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
    const host = url.hostname.toLowerCase();
    return PUSH_HOSTS.some((pattern) => pattern.test(host));
}

/** Whether a browser's keys have the shapes Web Push needs (a P-256 point, a 16-byte secret). */
export function validKeys(keys: WebPushKeys): boolean {
    const point = fromBase64Url(keys.p256dh);
    const secret = fromBase64Url(keys.auth);
    return point.length === 65 && point[0] === 0x04 && secret.length === 16;
}

const KEY_INFO = Buffer.from('WebPush: info\0', 'latin1');
const CEK_INFO = Buffer.from('Content-Encoding: aes128gcm\0', 'latin1');
const NONCE_INFO = Buffer.from('Content-Encoding: nonce\0', 'latin1');

const hkdf = (ikm: Buffer, salt: Buffer, info: Buffer, length: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, info, length));

/**
 * Encrypts one message for one browser (RFC 8291 with RFC 8188's aes128gcm):
 * the body to POST to its endpoint. `salt` and `serverPrivateKey` are for the
 * tests only (RFC 8291's worked example); a real send makes fresh ones.
 */
export function encryptPayload(
    keys: WebPushKeys,
    plaintext: Uint8Array,
    options: { salt?: Buffer; serverPrivateKey?: Buffer } = {},
): Buffer {
    const browserPublic = fromBase64Url(keys.p256dh);
    const authSecret = fromBase64Url(keys.auth);
    const ecdh = createECDH('prime256v1');
    if (options.serverPrivateKey) ecdh.setPrivateKey(options.serverPrivateKey);
    else ecdh.generateKeys();
    const serverPublic = ecdh.getPublicKey();
    const shared = ecdh.computeSecret(browserPublic);
    const salt = options.salt ?? randomBytes(16);

    const ikm = hkdf(shared, authSecret, Buffer.concat([KEY_INFO, browserPublic, serverPublic]), 32);
    const contentKey = hkdf(ikm, salt, CEK_INFO, 16);
    const nonce = hkdf(ikm, salt, NONCE_INFO, 12);

    const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
    // 0x02: the last (and only) record, with no padding after it.
    const sealed = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

    const header = Buffer.alloc(21);
    salt.copy(header, 0);
    header.writeUInt32BE(RECORD_SIZE, 16);
    header.writeUInt8(serverPublic.length, 20);
    return Buffer.concat([header, serverPublic, sealed]);
}

interface Vapid {
    publicKey: string;
    key: CryptoKey | KeyObject;
    subject: string;
}

let vapidCache: { raw: string; vapid: Vapid } | null = null;

/** The site's VAPID key pair, or null when it isn't set up (or isn't valid). */
async function vapid(): Promise<Vapid | null> {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    if (!publicKey || !privateKey) return null;
    const raw = `${publicKey}.${privateKey}`;
    if (vapidCache?.raw === raw) return vapidCache.vapid;
    try {
        const point = fromBase64Url(publicKey);
        const scalar = fromBase64Url(privateKey);
        if (point.length !== 65 || point[0] !== 0x04 || scalar.length !== 32) throw new Error('wrong length');
        const key = await importJWK(
            {
                kty: 'EC',
                crv: 'P-256',
                x: point.subarray(1, 33).toString('base64url'),
                y: point.subarray(33).toString('base64url'),
                d: scalar.toString('base64url'),
            },
            'ES256',
        );
        // A push service may write to this address about problems; Apple refuses localhost.
        const subject = process.env.VAPID_SUBJECT?.trim() || siteUrl() || 'https://splitsj.vercel.app';
        const value: Vapid = { publicKey, key, subject };
        vapidCache = { raw, vapid: value };
        return value;
    } catch {
        // Never log the values: one is a private key.
        logger.error('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are not a valid key pair');
        return null;
    }
}

/** The public key browsers subscribe with, or null when web notifications aren't set up. */
export async function webPushPublicKey(): Promise<string | null> {
    return (await vapid())?.publicKey ?? null;
}

const tokens = new Map<string, { value: string; until: number }>();

/** The signed VAPID header for one push service, reused for an hour of its 12. */
async function authorization(endpoint: string, keys: Vapid, nowMs: number): Promise<string> {
    const audience = new URL(endpoint).origin;
    const cached = tokens.get(audience);
    if (cached && cached.until > nowMs) return cached.value;
    const nowSeconds = Math.floor(nowMs / 1000);
    const jwt = await new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
        .setAudience(audience)
        .setSubject(keys.subject)
        .setExpirationTime(nowSeconds + 12 * 60 * 60)
        .sign(keys.key);
    const value = `vapid t=${jwt}, k=${keys.publicKey}`;
    tokens.set(audience, { value, until: nowMs + 60 * 60 * 1000 });
    return value;
}

/** For the tests: forget the cached key and signed headers. */
export function forgetWebPushKeys() {
    vapidCache = null;
    tokens.clear();
}

/** What the service worker (public/sw.js) shows: short enough to fit one encrypted record. */
export function payloadOf(message: PushMessage): Buffer {
    const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
    const body = JSON.stringify({
        title: clip(message.title, 120),
        body: clip(message.body, 600),
        link: message.link ?? null,
        type: message.type ?? null,
    });
    return Buffer.from(body.length > MAX_PLAINTEXT ? JSON.stringify({ title: clip(message.title, 120), body: '', link: null, type: null }) : body);
}

/**
 * Sends one message to every browser of each user that turned notifications on
 * (or, with `onlyEndpoint`, to that one browser). A browser its push service
 * says is gone is forgotten. Returns how many were accepted.
 */
export async function sendWebPush(
    userIds: readonly string[],
    message: PushMessage,
    now = new Date(),
    onlyEndpoint?: string,
): Promise<number> {
    if (userIds.length === 0) return 0;
    const keys = await vapid();
    if (!keys) return 0;
    try {
        const subscriptions = await prisma.webPushSubscription.findMany({
            where: { userId: { in: [...new Set(userIds)] }, ...(onlyEndpoint ? { endpoint: onlyEndpoint } : {}) },
            select: { id: true, endpoint: true, p256dh: true, auth: true },
        });
        if (subscriptions.length === 0) return 0;
        const payload = payloadOf(message);
        const results = await Promise.all(
            subscriptions.map(async (subscription) => {
                if (!isPushEndpoint(subscription.endpoint)) {
                    await prisma.webPushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
                    return false;
                }
                try {
                    const response = await fetch(subscription.endpoint, {
                        method: 'POST',
                        headers: {
                            authorization: await authorization(subscription.endpoint, keys, now.getTime()),
                            'content-encoding': 'aes128gcm',
                            'content-type': 'application/octet-stream',
                            ttl: String(TTL_SECONDS),
                            urgency: 'normal',
                        },
                        body: new Uint8Array(encryptPayload(subscription, payload)),
                        redirect: 'manual',
                        signal: AbortSignal.timeout(TIMEOUT_MS),
                    });
                    if (response.ok) return true;
                    if (response.status === 404 || response.status === 410) {
                        await prisma.webPushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
                    } else {
                        logger.warn('A web push was refused', { status: response.status, host: new URL(subscription.endpoint).hostname });
                    }
                    return false;
                } catch (error) {
                    logger.warn('A web push could not be sent', { err: error });
                    return false;
                }
            }),
        );
        return results.filter(Boolean).length;
    } catch (error) {
        logger.error('Web push failed', { err: error });
        return 0;
    }
}

/** At most this many browsers per person; the oldest beyond it are forgotten. */
const MAX_PER_USER = 10;

/**
 * Keeps one browser's subscription for a person. An endpoint belongs to one
 * browser, so if another account turned notifications on in this browser
 * before, it moves to this one.
 */
export async function saveWebPushSubscription(
    userId: string,
    input: { endpoint: string; keys: WebPushKeys; userAgent?: string | null },
    now = new Date(),
): Promise<void> {
    const userAgent = input.userAgent ? input.userAgent.slice(0, 300) : null;
    await prisma.webPushSubscription.upsert({
        where: { endpoint: input.endpoint },
        create: { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent, lastSeenAt: now },
        update: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent, lastSeenAt: now },
    });
    const extra = await prisma.webPushSubscription.findMany({
        where: { userId },
        orderBy: { lastSeenAt: 'desc' },
        skip: MAX_PER_USER,
        select: { id: true },
    });
    if (extra.length > 0) await prisma.webPushSubscription.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
}

/** Stops notifications to one browser of this person. */
export async function removeWebPushSubscription(userId: string, endpoint: string): Promise<void> {
    await prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } });
}
