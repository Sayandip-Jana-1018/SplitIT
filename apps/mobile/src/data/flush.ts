/**
 * Between the phone and the server: what waits on the phone (outbox.ts) goes, oldest first, and then
 * the server's news comes. Sending stops at the first change that has to wait, because what comes
 * after may build on it; it is tried again within seconds, then at longer and longer gaps.
 *
 * Pure TypeScript: the website's tests break the network and the server under this very code
 * (tests/database/failureDrills.test.ts). The app keeps what it holds and shows where it stands
 * (LedgerProvider.tsx).
 */
import type { PersonalExpense, SyncGroup } from '@/lib/contract/v1';
import type { createApi } from '../api/client';
import { mergeSync, versionsOf } from './account';
import { failed, following, givenUp, groupOf, send, type Because, type Change, type Sent, type Stuck } from './outbox';

type Api = ReturnType<typeof createApi>;

/** What the phone keeps of an account. */
export interface Kept {
    groups: SyncGroup[];
    changes: Change[];
    stuck: Stuck[];
    /** Your personal expenses as the server last sent them. */
    personal: PersonalExpense[];
    /** Receipt photos attached on this phone, by expense. */
    receipts: Record<string, string>;
    /** What the phone called an expense before the server gave it an id, and that id: a screen may still be open on the first. */
    became: Record<string, string>;
    /** When the server's news last came. */
    syncedAt: number | null;
}

/** Where the phone stands with the server: what is in the way, if anything is. */
export type Standing = 'idle' | 'syncing' | Because;

export interface Phone {
    /** What is kept; null once that account is no longer the one signed in. */
    read: () => Kept | null;
    /** Changes what is kept, at once; resolves when it is saved on the phone too. */
    write: (change: (kept: Kept) => Kept) => void | Promise<void>;
    /** What became of a change, when the server took it or it was set aside. */
    told?: (change: Change, result: Exclude<Sent, { outcome: 'wait' }>) => void;
    standing?: (standing: Standing) => void;
}

interface Waits {
    /** The change that has to wait. */
    id: string;
    because: Because;
    why: string;
    retryInMs?: number;
}

/** The server may break on one change while everything else works: after this many times, it's yours to decide. */
export const TRIES = 5;
/** A change that had to wait goes again after this long, then this, …; then every minute. */
export const RETRY_MS = [5_000, 15_000, 30_000, 60_000];
/** Personal expenses change only from your own phones and browser: fetched at most this often, and after you change one. */
const PERSONAL_EVERY_MS = 5 * 60_000;

function settled(kept: Kept, change: Change, result: Extract<Sent, { outcome: 'saved' }>): Kept {
    const { as } = result;
    const changes = kept.changes.filter((waiting) => waiting.id !== change.id);
    const renamed = as && as.id !== change.id && (change.kind === 'expense' || change.kind === 'personal') ? as.id : null;
    const { [change.id]: photo, ...receipts } = kept.receipts;
    return {
        ...kept,
        changes: as ? following(changes, change, as) : changes,
        groups: result.patch(kept.groups),
        personal: result.personal ? result.personal(kept.personal) : kept.personal,
        receipts: renamed && photo ? { ...receipts, [renamed]: photo } : kept.receipts,
        became: renamed ? { ...kept.became, [change.id]: renamed } : kept.became,
    };
}

function setAside(kept: Kept, change: Change, why: string): Kept {
    const { changes, kept: yours } = givenUp(kept.changes, change);
    if (!yours) return { ...kept, changes };
    const groupName = kept.groups.find((group) => group.id === groupOf(change))?.name;
    return { ...kept, changes, stuck: [...kept.stuck, { change: { ...yours, tries: undefined }, why, groupName }] };
}

/** Sends what waits, oldest first, until nothing does or one has to. Null: nothing is left. */
async function sendAll(api: Api, phone: Phone): Promise<Waits | null> {
    for (;;) {
        const waiting = phone.read()?.changes[0];
        if (!waiting) return null;
        // Saved before it sets off: if the app is closed now, it still knows the server may have this.
        const next: Change = { ...waiting, tried: true };
        if (!waiting.tried) await phone.write((kept) => ({ ...kept, changes: kept.changes.map((change) => (change.id === next.id ? next : change)) }));
        const result = await send(api, next);
        if (result.outcome === 'wait') return { id: next.id, because: result.because, why: result.why, retryInMs: result.retryInMs };
        phone.told?.(next, result);
        await phone.write((kept) => (result.outcome === 'saved' ? settled(kept, next, result) : setAside(kept, next, result.why)));
    }
}

export function createCourier(api: Api, phone: Phone) {
    let sending: Promise<Waits | null> | null = null;
    let fetching: Promise<boolean> | null = null;
    /** Counts what the server took: news it wrote before the last of them is already old. */
    let landed = 0;
    let personalAt = 0;
    let misses = 0;
    let counted: Waits | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const told = (change: Change, result: Exclude<Sent, { outcome: 'wait' }>) => {
        landed++;
        if (change.kind === 'personal' || change.kind === 'edit_personal' || change.kind === 'delete_personal') personalAt = 0;
        phone.told?.(change, result);
    };

    const flush = () =>
        (sending ??= sendAll(api, { ...phone, told }).finally(() => {
            sending = null;
        }));

    /** Your personal expenses. A server without them yet, or a moment's trouble: what's kept stays. */
    async function personalNews() {
        personalAt = Date.now();
        const at = landed;
        const listed = await api.listPersonal().catch(() => null);
        if (!listed || landed !== at) return;
        await phone.write((kept) => ({ ...kept, personal: listed.expenses }));
    }

    async function news(): Promise<boolean> {
        try {
            for (let current = false; !current; ) {
                const at = landed;
                const answer = await api.sync(versionsOf(phone.read()?.groups ?? []));
                // Written before something you sent arrived: it would take that off the screen again. Asked for afresh.
                current = landed === at;
                if (current) await phone.write((kept) => ({ ...kept, groups: mergeSync(kept.groups, answer), syncedAt: Date.now() }));
            }
            phone.standing?.('idle');
        } catch (error) {
            const failure = failed(error);
            phone.standing?.(failure.outcome === 'wait' ? failure.because : 'trouble');
            return false;
        }
        if (Date.now() - personalAt > PERSONAL_EVERY_MS) await personalNews();
        return true;
    }

    const refresh = () =>
        (fetching ??= news().finally(() => {
            fetching = null;
        }));

    /** Both ways: what waits goes first, then the server's news comes. `quiet`: on its own account, so what the screen says stays until it changes. */
    async function catchUp(quiet = false): Promise<void> {
        clearTimeout(timer);
        if (!quiet) phone.standing?.('syncing');
        const waits = await flush();
        // No answer to that change: the server may have it all the same, and its news would show it beside the
        // copy still waiting here. The news waits until this one is settled.
        const unanswered = waits !== null && (waits.because === 'offline' || waits.because === 'wifi' || waits.because === 'slow');
        if (unanswered) phone.standing?.(waits.because);
        const answered = !unanswered && (await refresh());
        if (waits && waits !== counted && waits.because === 'trouble' && answered) {
            // The server broke on this one though it answers everything else. A few times more, and then it is
            // set aside with the reason, so one change can't hold up every other for good.
            counted = waits;
            const change = phone.read()?.changes.find((candidate) => candidate.id === waits.id);
            const tries = (change?.tries ?? 0) + 1;
            if (change && tries >= TRIES) {
                phone.told?.(change, { outcome: 'refused', why: waits.why });
                await phone.write((kept) => setAside(kept, change, waits.why));
                return catchUp(quiet);
            }
            await phone.write((kept) => ({ ...kept, changes: kept.changes.map((candidate) => (candidate.id === waits.id ? { ...candidate, tries } : candidate)) }));
        }
        clearTimeout(timer);
        if (!waits) misses = 0;
        // Signed out: the sign-in screen has it from here.
        else if (!stopped && waits.because !== 'signed_out') timer = setTimeout(() => void catchUp(true), waits.retryInMs ?? RETRY_MS[Math.min(misses++, RETRY_MS.length - 1)]);
    }

    return {
        catchUp,
        /** The server's news, written after what you just did there (a group made or left). */
        newsSince: () => {
            landed++;
            return refresh();
        },
        /** No more tries on its own. */
        stop: () => {
            stopped = true;
            clearTimeout(timer);
        },
    };
}

export type Courier = ReturnType<typeof createCourier>;
