/**
 * Where signing in leads back to: `?callbackUrl=` on the sign-in and sign-up pages and, for an
 * invite, in the email that confirms a new address. It's what brings a friend who opened an invite
 * without an account back to that invite.
 */

/** Where signing in leads when nothing says otherwise. */
export const HOME_PATH = '/dashboard';

/** Any origin will do: a path that resolves away from it leads to another site. */
const HERE = 'https://here.invalid';
const INVITE_MAX = 200;

/** `value` as a path on this site, or null for anything a browser would read as another one ("//x", "/\x"). */
export function returnPath(value: unknown): string | null {
    if (typeof value !== 'string' || !value.startsWith('/')) return null;
    try {
        const { origin, pathname, search, hash } = new URL(value, HERE);
        return origin === HERE && !pathname.startsWith('//') ? pathname + search + hash : null;
    } catch {
        return null;
    }
}

/**
 * `value` as an invite: a group's link (/join/…) or a friend's claim link (/claim/…). An email
 * carries nothing else, so signing someone up can't have SplitIT send them to another page.
 */
export function invitePath(value: unknown): string | null {
    const path = returnPath(value);
    return path && path.length <= INVITE_MAX && /^\/(?:join|claim)\/[\w-]/.test(path) ? path : null;
}

/** The sign-in or sign-up page, with where to go back to. */
export function authHref(page: '/login' | '/register', returnTo: string | null): string {
    return returnTo && returnTo !== HOME_PATH ? `${page}?callbackUrl=${encodeURIComponent(returnTo)}` : page;
}
