/**
 * The browser's half of the website's notifications (src/lib/webPush.ts is the
 * server's): asks permission, subscribes this browser with the site's public
 * key, and tells the server, or undoes all of it.
 *
 * On an iPhone this works only in SplitIT added to the Home Screen (iOS 16.4
 * and later), and permission must be asked from a tap, so `turnOnWebPush`
 * asks before anything else.
 */

import { webFetch } from '@/lib/webFetch';

/** Signing out runs these too, when the session may already be over: a 401 is just an answer. */
const ASK = { signedOutOk: true } as const;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** Whether this browser can receive web notifications at all. */
export function webPushSupported(): boolean {
    return typeof window !== 'undefined'
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window;
}

/** The site's public key as the bytes PushManager wants. */
function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/** The service worker that receives pushes (public/sw.js), registering it if this page hasn't yet. */
async function worker(): Promise<ServiceWorkerRegistration> {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    return navigator.serviceWorker.ready;
}

/** This browser's subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
    if (!webPushSupported()) return null;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return registration ? registration.pushManager.getSubscription() : null;
}

async function send(method: 'POST' | 'DELETE', subscription: PushSubscription | PushSubscriptionJSON): Promise<void> {
    const json = 'toJSON' in subscription ? subscription.toJSON() : subscription;
    const response = await webFetch('/api/push/web', {
        ...ASK,
        method,
        headers: JSON_HEADERS,
        body: JSON.stringify(method === 'POST' ? { endpoint: json.endpoint, keys: json.keys } : { endpoint: json.endpoint }),
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error || 'The server did not accept it');
    }
}

/**
 * Turns notifications on for this browser. Resolves to what happened: on, or
 * the permission was refused (`denied`) or left unanswered (`default`).
 */
export async function turnOnWebPush(publicKey: string): Promise<'on' | NotificationPermission> {
    // First, while the tap still counts: iOS asks only from a person's own tap.
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') return permission;
    const registration = await worker();
    const key = keyBytes(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, key)) {
        // Subscribed with an older key of the site: start again with the current one.
        await subscription.unsubscribe().catch(() => undefined);
        subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await send('POST', subscription);
    return 'on';
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
    const current = subscription.options?.applicationServerKey;
    if (!current) return true;
    const bytes = new Uint8Array(current);
    return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

/** Tells the server again about a subscription this browser already holds (it may have been forgotten). */
export async function refreshWebPush(subscription: PushSubscription): Promise<void> {
    await send('POST', subscription);
}

/** Turns notifications off for this browser. */
export async function turnOffWebPush(): Promise<void> {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const json = subscription.toJSON();
    await subscription.unsubscribe().catch(() => undefined);
    await send('DELETE', json);
}

/** Sends one notification to this browser, to show it works. */
export async function testWebPush(): Promise<void> {
    const subscription = await currentSubscription();
    if (!subscription) throw new Error('Notifications are off on this device');
    const response = await webFetch('/api/push/web/test', {
        ...ASK,
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error || 'It could not be sent');
    }
}

/**
 * On signing out: this browser stops getting the account's notifications.
 * Never throws and never waits long; signing out must not depend on it.
 */
export async function forgetWebPush(): Promise<void> {
    try {
        const subscription = await Promise.race([
            currentSubscription(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (!subscription) return;
        const json = subscription.toJSON();
        await subscription.unsubscribe().catch(() => undefined);
        await Promise.race([
            send('DELETE', json).catch(() => undefined),
            new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
    } catch {
        // Nothing to undo, or no way to: the server forgets a gone browser on its next send.
    }
}
