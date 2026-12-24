'use client';

import { signOut } from 'next-auth/react';
import { wearFinish } from '@/lib/coinFinish';
import { OFFLINE_CACHE } from '@/lib/pageRecovery';
import { inTime } from '@/lib/webFetch';
import { forgetWebPush } from '@/lib/webPushClient';

/**
 * Signs out and removes what this browser kept of the account.
 *
 * The service worker (public/sw.js) keeps only its offline page, but a worker
 * from some other build may have left copies of pages and API responses, and
 * on a shared phone the next person could open them. Everything except the
 * offline page goes, and so does this browser's notification subscription.
 *
 * Throws when the server couldn't be told: the session is then still open, and whoever asked must
 * hear that (useSignOut), not see a sign-in page and hand the phone over.
 */
export async function signOutAndForget(callbackUrl = '/login') {
    // This browser stops getting the account's notifications (the next person may use it).
    await forgetWebPush();
    // Their coin's finish isn't the next person's.
    wearFinish('classic');
    try {
        if (typeof caches !== 'undefined') {
            const names = await caches.keys();
            await Promise.all(names.filter((name) => name !== OFFLINE_CACHE).map((name) => caches.delete(name)));
        }
    } catch {
        // A browser without Cache Storage (or with it blocked) has nothing to clear.
    }
    await inTime(signOut({ callbackUrl }));
}

let endingSession = false;

/**
 * For a 401: this browser's session is over (it expired, or the account signed
 * out of all devices), but its cookie is still here, and the page gate sends
 * anyone carrying one from the sign-in page to the dashboard, which answers 401
 * again: a loop. Signing out removes the cookie, then sign-in shows, with
 * `returnTo` as where to come back to. When several requests fail at once, only
 * the first acts.
 */
export function sessionEnded(returnTo?: string) {
    if (endingSession) return;
    endingSession = true;
    const target = returnTo ? `/login?callbackUrl=${encodeURIComponent(returnTo)}` : '/login';
    signOutAndForget(target).catch(() => {
        window.location.href = target;
    });
}
