/*
 * SplitIT service worker.
 *
 * It makes the app installable and shows an offline page when there is no
 * connection. It keeps nothing else: API responses are one person's money and
 * pages are rendered for whoever is signed in, so a cached copy could show
 * them to the next person using the phone.
 *
 * It replaces next-pwa, which was set up to keep API responses for 24 hours
 * but, being a webpack plugin, never produced a worker under Turbopack builds.
 * If a browser holds a worker from some other build, installing this one
 * deletes every cache it left behind.
 */

const OFFLINE_CACHE = 'splitx-offline-v2';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(OFFLINE_CACHE)
            .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter((name) => name !== OFFLINE_CACHE).map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});

// Page loads go to the network; only when it can't be reached is the offline
// page shown. Every other request is left alone.
self.addEventListener('fetch', (event) => {
    if (event.request.mode !== 'navigate') return;
    event.respondWith(
        fetch(event.request).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error())
    );
});

// A notification from SplitIT (src/lib/webPush.ts). The browser decrypts it
// first; it carries a title, a line of text and the page it is about. A push
// must show something (iOS stops sending to a web app that stays silent), so
// one that can't be read still shows a plain notice.
self.addEventListener('push', (event) => {
    let message = {};
    try {
        message = event.data ? event.data.json() : {};
    } catch {
        message = {};
    }
    const title = typeof message.title === 'string' && message.title ? message.title : 'SplitIT';
    const body = typeof message.body === 'string' ? message.body : 'Something changed in your groups.';
    const link = typeof message.link === 'string' && message.link.startsWith('/') && !message.link.startsWith('//') ? message.link : '/dashboard';
    event.waitUntil(self.registration.showNotification(title, {
        body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { link },
    }));
});

// Tapping one opens what it is about: in a SplitIT window already open when
// there is one, otherwise a new one. Only this site's own pages are opened.
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const link = event.notification.data && typeof event.notification.data.link === 'string' ? event.notification.data.link : '/dashboard';
    const target = new URL(link, self.location.origin);
    if (target.origin !== self.location.origin) return;
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
        if (open) {
            await open.focus();
            if ('navigate' in open) await open.navigate(target.href).catch(() => undefined);
            return;
        }
        await self.clients.openWindow(target.href);
    })());
});
