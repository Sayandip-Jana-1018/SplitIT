/**
 * What the phone keeps for each account, and for how long.
 *
 * Choosing to sign out forgets all of it. When the server ends the session instead (signed out on all
 * devices, or not opened for months), your groups, chats and personal expenses go, but what you had
 * not sent yet stays: it is nowhere else. It goes out when you sign in again, no screen shows it to
 * anyone before that, and somebody else signing in here clears it.
 *
 * Pure TypeScript, tested by the website's test runner (tests/unit/mobilePhoneKeys.test.ts).
 */
/** Not on the server yet: what waits, what was refused, and the receipt photos (which never leave this phone). */
const UNSENT = ['splitit.outbox.', 'splitit.stuck.', 'splitit.receipts.'];
const FROM_SERVER = ['splitit.account.', 'splitit.chat.', 'splitit.personal.', 'splitit.synced.'];

export const keysOf = (userId: string) => ({
    groups: `splitit.account.v1.${userId}`,
    changes: `splitit.outbox.v1.${userId}`,
    receipts: `splitit.receipts.v1.${userId}`,
    stuck: `splitit.stuck.v1.${userId}`,
    chat: `splitit.chat.v1.${userId}`,
    personal: `splitit.personal.v1.${userId}`,
    syncedAt: `splitit.synced.v1.${userId}`,
});

const startsWithAny = (key: string, starts: string[]) => starts.some((start) => key.startsWith(start));

/** What goes when nobody is signed in any more: all of it when they chose to, or only what the server has. */
export const forgottenOnLeaving = (keys: readonly string[], byChoice: boolean) => keys.filter((key) => startsWithAny(key, FROM_SERVER) || (byChoice && startsWithAny(key, UNSENT)));

/** What goes when this person signs in: anything any other account left. */
export const forgottenOnSignIn = (keys: readonly string[], userId: string) => {
    const own = new Set(Object.values(keysOf(userId)));
    return keys.filter((key) => startsWithAny(key, [...UNSENT, ...FROM_SERVER]) && !own.has(key));
};

/** Where changes that were never sent are kept, whoever they belong to. */
export const unsentKeys = (keys: readonly string[]) => keys.filter((key) => key.startsWith('splitit.outbox.') || key.startsWith('splitit.stuck.'));

/** How many changes are kept in what was read from those keys. */
export function countUnsent(texts: readonly (string | null)[]): number {
    return texts.reduce((total, text) => {
        try {
            const list: unknown = text ? JSON.parse(text) : null;
            return total + (Array.isArray(list) ? list.length : 0);
        } catch {
            return total;
        }
    }, 0);
}
