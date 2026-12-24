'use client';

import { getNetworkErrorCopy, NetworkTaggedError, toNetworkTaggedError } from '@/lib/networkErrors';
import { sessionEnded } from '@/lib/signOut';

/** How long an answer may take, start to finish. The server's own limits are shorter for everything asked this way. */
const LIMIT_MS = 20_000;
/** For an answer that waits on an email being sent, which has up to 30 seconds (src/lib/email.ts). */
export const EMAIL_LIMIT_MS = 35_000;
/** Answers that may not carry a body. */
const EMPTY = new Set([204, 205, 304]);

type WebRequest = RequestInit & {
    /** For the few that rightly take longer (a photo going up). */
    timeoutMs?: number;
    /** Where signing in again leads when the session turns out to be over: this page, unless said. */
    returnTo?: string;
    /** On a page for people who may not be signed in: a 401 is an answer like any other. */
    signedOutOk?: boolean;
};

/**
 * `fetch`, for the website's own pages. A browser waits for an answer as long as it takes, so on a
 * bad connection a page showed placeholders, or a busy button, without end. Here:
 *
 * - The whole answer has to arrive within the limit, its body too: a connection can die halfway.
 * - A web page answering in SplitIT's place (a Wi-Fi's sign-in page) is not an answer: no address
 *   asked this way gives one, and a 200 from it would pass for "saved".
 * - A session that is over leads to sign-in, and from there back to this page.
 * - What it throws says what went wrong (networkErrors.ts), in a sentence that can be shown.
 */
export async function webFetch(url: string, { timeoutMs = LIMIT_MS, returnTo, signedOutOk = false, signal, ...init }: WebRequest = {}): Promise<Response> {
    // One controller by hand: AbortSignal.any is missing on iPhones before iOS 17.4.
    const stop = new AbortController();
    const letGo = () => stop.abort();
    signal?.addEventListener('abort', letGo);
    let late = false;
    const timer = setTimeout(() => {
        late = true;
        stop.abort();
    }, timeoutMs);
    let response: Response;
    try {
        const answer = await fetch(url, { credentials: 'same-origin', ...init, signal: stop.signal });
        const body = await answer.arrayBuffer();
        if (answer.ok && answer.headers.get('content-type')?.includes('text/html')) throw new NetworkTaggedError('restricted', getNetworkErrorCopy('restricted').message);
        response = new Response(EMPTY.has(answer.status) ? null : body, { status: answer.status, statusText: answer.statusText, headers: answer.headers });
    } catch (error) {
        if (late) throw new NetworkTaggedError('slow', getNetworkErrorCopy('slow').message);
        // Let go by the page itself, which has moved on; or said already.
        if (signal?.aborted || error instanceof NetworkTaggedError) throw error;
        throw toNetworkTaggedError({ error });
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', letGo);
    }
    if (response.status === 401 && !signedOutOk) {
        sessionEnded(returnTo ?? location.pathname + location.search);
        throw new NetworkTaggedError('default', 'Your session has ended. Sign in to carry on.');
    }
    return response;
}

/** The same limit for work that asks on its own (next-auth's sign-in and sign-out). */
export async function inTime<T>(work: Promise<T>, timeoutMs = LIMIT_MS): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new NetworkTaggedError('slow', getNetworkErrorCopy('slow').message)), timeoutMs);
    });
    try {
        return await Promise.race([work, late]);
    } catch (error) {
        throw error instanceof NetworkTaggedError ? error : toNetworkTaggedError({ error });
    } finally {
        clearTimeout(timer);
    }
}
