/**
 * The ledger for the whole app: adding an expense or a payment updates every screen at once.
 *
 * - **Demo:** made-up people and money, kept on the phone, so what you add is still there when the
 *   app opens again; anything unreadable in storage is set aside for the made-up data.
 * - **Signed in:** your groups as the server last sent them (account.ts), kept on the phone per
 *   account so the app opens straight onto them, offline too. They're brought up to date when the
 *   app opens, when it comes back to the front, every minute while it's open, and on a pull-down.
 *   What you change is saved on the phone first and sent in order (outbox.ts); it shows at once,
 *   marked as sending. Signing out forgets all of it on this phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { SyncGroup, type PersonalExpense } from '@/lib/contract/v1';
import type { Repeat } from '@/lib/recurring';
import { api } from '~/api';
import { useAuth } from '~/auth/AuthProvider';
import { useToast } from '~/ui/Toast';
import { accountLedger, mergeSync, versionsOf } from './account';
import { makeExpense, personIn, PEOPLE, seedLedger, seedPersonal, ME, type Expense, type ExpenseInput, type Ledger, type Message, type Person, type PersonalItem, type Settlement } from './ledger';
import { forgetCapture } from '~/capture/forget';
import { clearInbox } from '~/notifications/inbox';
import { chatMessage, deleting, deletingPersonal, describe, editBody, editing, editingPersonal, groupOf, RECEIVER_MOVES, sharesBody, reviveChanges, send, withChanges, type Change, type ReceiverMove, type Stuck } from './outbox';
import { newestFirst, personalItem, revivePersonal } from './personal';

/** `repeat`: a new one comes round on its own from then on (Phase 6 step 4); ignored when changing one. */
export type NewExpense = Omit<ExpenseInput, 'id' | 'createdAt'> & { repeat?: Repeat };

/** A personal expense as you add or change it (Phase 6 step 3). */
export type PersonalInput = Pick<PersonalItem, 'title' | 'category' | 'amount'> & { date?: Date; note?: string | null; reference?: string | null; repeat?: Repeat };

/** Where a signed-in ledger stands with the server. */
export type SyncState = 'idle' | 'syncing' | 'offline';

interface LedgerContext {
    ledger: Ledger;
    /** Someone in this ledger, by id. */
    personOf: (id: string) => Person;
    /** True for your real groups; false in the demo. */
    real: boolean;
    /** False while your groups are still being read from this phone: the ledger is empty then, not settled. */
    loaded: boolean;
    sync: SyncState;
    /** When your groups last came from the server (kept across launches); null before the first time, and in the demo. */
    syncedAt: number | null;
    /** Changes saved on the phone, not yet sent. */
    waiting: number;
    /** Changes the server refused, each with why: yours to try again or let go. */
    stuck: (Stuck & { label: string })[];
    retryStuck: (id: string) => void;
    discardStuck: (id: string) => void;
    /** Brings your groups up to date now; nothing in the demo. */
    refresh: () => Promise<void>;
    /** For a screen's pull-down: only your real groups have anywhere to refresh from. */
    onRefresh: (() => Promise<void>) | undefined;
    addExpense: (input: NewExpense) => Expense;
    /** You paid someone (cash, or another way): they confirm it before balances move. */
    recordPayment: (input: { groupId: string; fromId: string; toId: string; amount: number; method: string }) => Settlement;
    /**
     * Changes an expense (not who paid, or its group: the server keeps those). Saved on the phone
     * first; one made elsewhere since is not overwritten, and you're told. Unchanged: nothing sent.
     */
    editExpense: (id: string, input: NewExpense) => Expense;
    deleteExpense: (id: string) => void;
    setReceipt: (id: string, uri: string | null) => void;
    /** `remind`: a payment reminder to that person, as the website sends. */
    sendMessage: (groupId: string, text: string, remind?: string) => void;
    /** Brings a group's chat from the server; nothing in the demo. */
    loadMessages: (groupId: string) => Promise<void>;
    /**
     * Your answer to a payment made to you: confirm it (balances move), send it back (not arrived
     * yet), take it as cash, or say it never came. Saved on the phone first, like everything else.
     */
    answerPayment: (settlementId: string, action: ReceiverMove) => void;
    /** Someone paid you in cash: recorded from your side, and the balance moves at once. */
    receivedCash: (input: { groupId: string; fromId: string; amount: number }) => void;
    /** Online only: a new group, with you as its admin. Its id. */
    createGroup: (name: string, emoji: string) => Promise<string>;
    /** Online only: removes someone square from a group you own or run; refused, with why, otherwise. */
    removeMember: (groupId: string, memberId: string) => Promise<void>;
    /** Online only: deletes a group you own, once everyone in it is square. */
    deleteGroup: (groupId: string) => Promise<void>;
    /** Online only: joins by an invite's code and who sent it. The group's id. */
    joinGroup: (code: string, by: string | null) => Promise<string>;
    /** Money that's only yours (Phase 6 step 3): saved on the phone first, then sent, like the rest. */
    addPersonal: (input: PersonalInput) => PersonalItem;
    editPersonal: (id: string, input: PersonalInput) => PersonalItem;
    deletePersonal: (id: string) => void;
    /** Back to the made-up starting data. */
    resetLedger: () => void;
}

const SAVED = 'splitit.ledger.v1';
const ACCOUNT = (userId: string) => `splitit.account.v1.${userId}`;
const OUTBOX = (userId: string) => `splitit.outbox.v1.${userId}`;
const RECEIPTS = (userId: string) => `splitit.receipts.v1.${userId}`;
const STUCK = (userId: string) => `splitit.stuck.v1.${userId}`;
const CHAT = (userId: string) => `splitit.chat.v1.${userId}`;
const PERSONAL = (userId: string) => `splitit.personal.v1.${userId}`;
const SYNCED = (userId: string) => `splitit.synced.v1.${userId}`;
/** Personal expenses change only from your own phones and browser: fetched at most this often, and after you change one. */
const PERSONAL_EVERY_MS = 5 * 60_000;

/** The chats kept on the phone, so a chat opened offline shows what it had. */
function reviveChat(text: string | null): Record<string, Message[]> {
    try {
        const raw: unknown = text ? JSON.parse(text) : null;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        return Object.fromEntries(
            Object.entries(raw as Record<string, Message[]>).map(([groupId, list]) => [groupId, Array.isArray(list) ? list.map((message) => ({ ...message, at: new Date(message.at) })) : []]),
        );
    } catch {
        return {};
    }
}
const EVERY_MS = 60_000;
const EMPTY: Ledger = { people: [], groups: [], expenses: [], settlements: [], messages: [], personal: [] };

/** The saved demo ledger, with its dates turned back into dates; null if it can't be read. */
function revive(text: string): Ledger | null {
    try {
        const raw = JSON.parse(text);
        if (!raw || !Array.isArray(raw.groups) || !Array.isArray(raw.expenses) || !Array.isArray(raw.settlements)) return null;
        const date = (value: unknown) => {
            const parsed = new Date(String(value));
            return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
        };
        return {
            people: Array.isArray(raw.people) ? raw.people : PEOPLE,
            groups: raw.groups,
            expenses: raw.expenses.map((expense: Expense) => ({ ...expense, createdAt: date(expense.createdAt) })),
            settlements: raw.settlements.map((settlement: Settlement) => ({ ...settlement, createdAt: date(settlement.createdAt) })),
            messages: Array.isArray(raw.messages) ? raw.messages.map((message: Message) => ({ ...message, at: date(message.at) })) : [],
            // A demo saved before personal expenses came: the made-up ones.
            personal: Array.isArray(raw.personal) ? raw.personal.map((item: PersonalItem) => ({ ...item, date: date(item.date) })) : seedPersonal(),
        };
    } catch {
        return null;
    }
}

/** The saved account groups; whatever doesn't read as the contract says is dropped and comes again with the next sync. */
function reviveAccount(text: string | null): SyncGroup[] {
    try {
        const raw: unknown = text ? JSON.parse(text) : null;
        if (!Array.isArray(raw)) return [];
        return raw.flatMap((group) => {
            const parsed = SyncGroup.safeParse(group);
            return parsed.success ? [parsed.data] : [];
        });
    } catch {
        return [];
    }
}

function reviveReceipts(text: string | null): Record<string, string> {
    try {
        const raw: unknown = text ? JSON.parse(text) : null;
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
    } catch {
        return {};
    }
}

const Context = createContext<LedgerContext | null>(null);
let sequence = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence++).toString(36)}`;

interface Account {
    userId: string;
    groups: SyncGroup[];
    changes: Change[];
    stuck: Stuck[];
    receipts: Record<string, string>;
    /** Your personal expenses as the server last sent them. */
    personal: PersonalExpense[];
    syncedAt: number | null;
}

function reviveStuck(text: string | null): Stuck[] {
    try {
        const raw: unknown = text ? JSON.parse(text) : null;
        if (!Array.isArray(raw)) return [];
        const changes = reviveChanges(JSON.stringify(raw.map((item: Stuck) => item?.change)));
        return changes.map((change) => {
            const item = raw.find((entry: Stuck) => entry?.change?.id === change.id) as Stuck | undefined;
            return { change, why: String(item?.why ?? ''), groupName: typeof item?.groupName === 'string' ? item.groupName : undefined };
        });
    } catch {
        return [];
    }
}

export function LedgerProvider({ children }: { children: ReactNode }) {
    const auth = useAuth();
    const toast = useToast();
    const userId = auth.status === 'signed_in' ? (auth.me?.id ?? null) : null;

    // ── The demo ──
    const [demo, setDemo] = useState<Ledger>(seedLedger);
    const [demoLoaded, setDemoLoaded] = useState(false);

    useEffect(() => {
        AsyncStorage.getItem(SAVED)
            .then((text) => {
                const saved = text ? revive(text) : null;
                if (saved) setDemo(saved);
            })
            .catch(() => undefined)
            .finally(() => setDemoLoaded(true));
    }, []);

    // Saved a moment after each change, once what was saved before has been read.
    useEffect(() => {
        if (!demoLoaded) return;
        const timer = setTimeout(() => {
            AsyncStorage.setItem(SAVED, JSON.stringify(demo)).catch(() => undefined);
        }, 400);
        return () => clearTimeout(timer);
    }, [demo, demoLoaded]);

    // ── Your real groups ──
    const [account, setAccount] = useState<Account | null>(null);
    // Whose chats these are: never saved or shown under another account.
    const [chats, setChats] = useState<{ userId: string | null; byGroup: Record<string, Message[]> }>({ userId: null, byGroup: {} });
    /** Changes one group's chat, if the chats loaded are this account's. */
    const setChat = useCallback(
        (forUser: string, groupId: string, change: (list: Message[]) => Message[]) =>
            setChats((current) => (current.userId === forUser ? { ...current, byGroup: { ...current.byGroup, [groupId]: change(current.byGroup[groupId] ?? []) } } : current)),
        [],
    );
    const [sync, setSync] = useState<SyncState>('idle');
    const kept = useRef<Account | null>(null);
    const syncing = useRef<Promise<void> | null>(null);
    const flushing = useRef<Promise<void> | null>(null);
    // When your personal expenses were last fetched: 0 asks for them at the next refresh.
    const personalAt = useRef(0);
    const mine = account && account.userId === userId ? account : null;

    /** Keeps the account as `change` makes it, now and on the phone. Only for the signed-in account. */
    const update = useCallback((forUser: string, change: (current: Account) => Account) => {
        const current = kept.current;
        if (!current || current.userId !== forUser) return;
        const next = change(current);
        kept.current = next;
        setAccount(next);
        if (next.groups !== current.groups) AsyncStorage.setItem(ACCOUNT(forUser), JSON.stringify(next.groups)).catch(() => undefined);
        if (next.changes !== current.changes) AsyncStorage.setItem(OUTBOX(forUser), JSON.stringify(next.changes)).catch(() => undefined);
        if (next.receipts !== current.receipts) AsyncStorage.setItem(RECEIPTS(forUser), JSON.stringify(next.receipts)).catch(() => undefined);
        if (next.stuck !== current.stuck) AsyncStorage.setItem(STUCK(forUser), JSON.stringify(next.stuck)).catch(() => undefined);
        if (next.personal !== current.personal) AsyncStorage.setItem(PERSONAL(forUser), JSON.stringify(next.personal)).catch(() => undefined);
        if (next.syncedAt !== current.syncedAt) AsyncStorage.setItem(SYNCED(forUser), String(next.syncedAt)).catch(() => undefined);
    }, []);

    /** Your personal expenses from the server. A server without them yet, or a moment's trouble: what's kept stays. */
    const loadPersonal = useCallback(async () => {
        if (!userId) return;
        personalAt.current = Date.now();
        const listed = await api.listPersonal().catch(() => null);
        if (listed) update(userId, (current) => ({ ...current, personal: listed.expenses }));
    }, [userId, update]);

    const refresh = useCallback(async () => {
        if (!userId) return;
        syncing.current ??= (async () => {
            setSync('syncing');
            try {
                const before = kept.current?.userId === userId ? kept.current.groups : [];
                const answer = await api.sync(versionsOf(before));
                update(userId, (current) => ({ ...current, groups: mergeSync(current.groups, answer), syncedAt: Date.now() }));
                setSync('idle');
                if (Date.now() - personalAt.current > PERSONAL_EVERY_MS) await loadPersonal();
            } catch {
                // Offline or the server is having trouble: what's on the phone stays, and the next sync tries again.
                setSync('offline');
            }
        })().finally(() => {
            syncing.current = null;
        });
        return syncing.current;
    }, [userId, update, loadPersonal]);

    /** Sends what's waiting, oldest first; stops at the first that has to wait, then brings everything up to date. */
    const flush = useCallback(async () => {
        if (!userId) return;
        flushing.current ??= (async () => {
            let sent = false;
            let sentPersonal = false;
            for (;;) {
                const next = kept.current?.userId === userId ? kept.current.changes[0] : undefined;
                if (!next) break;
                const result = await send(api, next);
                if (result.outcome === 'wait') {
                    setSync('offline');
                    break;
                }
                sent = true;
                update(userId, (current) => ({
                    ...current,
                    changes: current.changes.filter((change) => change.id !== next.id),
                    groups: result.outcome === 'saved' ? result.patch(current.groups) : current.groups,
                    personal: result.outcome === 'saved' && result.personal ? result.personal(current.personal) : current.personal,
                    stuck: result.outcome === 'refused' ? [...current.stuck, { change: next, why: result.why, groupName: current.groups.find((group) => group.id === groupOf(next))?.name }] : current.stuck,
                }));
                if (result.outcome === 'saved' && result.message && next.kind === 'message') {
                    const message = chatMessage(result.message, next.groupId, userId);
                    if (message) setChat(userId, next.groupId, (list) => [...list.filter((m) => m.id !== message.id), message]);
                }
                if (result.outcome === 'refused') toast(`Couldn’t save ${describe(next)}. It’s kept on Home for you to decide.`, 'info');
                if (next.kind === 'personal' || next.kind === 'edit_personal' || next.kind === 'delete_personal') sentPersonal = true;
            }
            if (sent) await refresh();
            // A list fetched while it was on its way may not have it: the server's, again, now that it does.
            if (sentPersonal) await loadPersonal();
        })().finally(() => {
            flushing.current = null;
        });
        return flushing.current;
    }, [userId, update, refresh, toast, setChat, loadPersonal]);

    /** Up to date both ways: what's waiting goes first, then the server's news comes. */
    const catchUp = useCallback(async () => {
        await flush();
        await refresh();
    }, [flush, refresh]);

    // The latest catch-up, for the effect below, which runs once per account rather than whenever it changes.
    const latestCatchUp = useRef(catchUp);
    useEffect(() => {
        latestCatchUp.current = catchUp;
    }, [catchUp]);

    // Signed in: what this phone kept opens at once, then the first catch-up.
    useEffect(() => {
        if (!userId) return;
        let live = true;
        personalAt.current = 0;
        Promise.all([ACCOUNT(userId), OUTBOX(userId), RECEIPTS(userId), STUCK(userId), CHAT(userId), PERSONAL(userId), SYNCED(userId)].map((key) => AsyncStorage.getItem(key).catch(() => null))).then(([groups, changes, receipts, stuck, chat, personal, synced]) => {
            if (!live) return;
            setChats({ userId, byGroup: reviveChat(chat) });
            const next = { userId, groups: reviveAccount(groups), changes: reviveChanges(changes), receipts: reviveReceipts(receipts), stuck: reviveStuck(stuck), personal: revivePersonal(personal), syncedAt: Number(synced) || null };
            kept.current = next;
            setAccount(next);
            void latestCatchUp.current();
        });
        return () => {
            live = false;
        };
    }, [userId]);

    // The chats, kept on the phone a moment after each change.
    useEffect(() => {
        if (!userId || chats.userId !== userId) return;
        const timer = setTimeout(() => {
            AsyncStorage.setItem(CHAT(userId), JSON.stringify(chats.byGroup)).catch(() => undefined);
        }, 600);
        return () => clearTimeout(timer);
    }, [userId, chats]);

    // Back in front: up to date again; while in front: every minute.
    useEffect(() => {
        if (!userId) return;
        let timer: ReturnType<typeof setInterval> | null = setInterval(() => void catchUp(), EVERY_MS);
        const listener = AppState.addEventListener('change', (state) => {
            if (timer) clearInterval(timer);
            timer = null;
            if (state === 'active') {
                void catchUp();
                timer = setInterval(() => void catchUp(), EVERY_MS);
            }
        });
        return () => {
            listener.remove();
            if (timer) clearInterval(timer);
        };
    }, [userId, catchUp]);

    // Signed out: this phone forgets every account's groups, waiting changes, chats and receipt photos,
    // and the payments capture kept: the next person to sign in here must not see them.
    // (Chats in memory are tagged with their account, so another account never sees them.)
    useEffect(() => {
        if (auth.status !== 'signed_out') return;
        kept.current = null;
        clearInbox();
        forgetCapture();
        AsyncStorage.getAllKeys()
            .then((keys) => AsyncStorage.multiRemove(keys.filter((key) => key.startsWith('splitit.account.') || key.startsWith('splitit.outbox.') || key.startsWith('splitit.receipts.') || key.startsWith('splitit.stuck.') || key.startsWith('splitit.chat.') || key.startsWith('splitit.personal.') || key.startsWith('splitit.synced.'))))
            .catch(() => undefined);
    }, [auth.status]);

    const real = auth.status === 'signed_in';
    const accountView = useMemo(() => {
        if (!mine || !userId) return EMPTY;
        const synced = accountLedger(mine.groups, userId);
        const withMessages = { ...synced, messages: chats.userId === userId ? Object.values(chats.byGroup).flat() : [], personal: mine.personal.map(personalItem).sort(newestFirst) };
        const view = withChanges(withMessages, mine.changes);
        // A receipt photo attached here stays on this phone; it isn't uploaded.
        return { ...view, expenses: view.expenses.map((expense) => (mine.receipts[expense.id] ? { ...expense, receipt: mine.receipts[expense.id] } : expense)) };
    }, [mine, userId, chats]);
    const ledger = real ? accountView : demo;

    // ── Changes ──
    const resetLedger = useCallback(() => setDemo(seedLedger()), []);

    /** Saved on the phone, then sent. */
    const queue = useCallback(
        (change: Change) => {
            if (!userId) return;
            update(userId, (current) => ({ ...current, changes: [...current.changes, change] }));
            void flush();
        },
        [userId, update, flush],
    );

    /** Your id where the phone says ME. */
    const serverId = useCallback((id: string) => (id === ME && userId ? userId : id), [userId]);

    const addExpense = useCallback(
        ({ repeat, ...input }: NewExpense) => {
            const target = ledger.groups.find((group) => group.id === input.groupId);
            if (!target) throw new Error('That group is gone');
            if (!real) {
                const expense = makeExpense({ ...input, id: nextId('e'), createdAt: new Date() }, target);
                setDemo((current) => ({ ...current, expenses: [...current.expenses, expense] }));
                return expense;
            }
            const clientId = Crypto.randomUUID();
            const expense = makeExpense({ ...input, id: clientId, createdAt: new Date() }, target, serverId);
            // A repeat is set up by the server with the expense, once: the same clientId again sets up nothing new.
            queue({ kind: 'expense', id: clientId, local: expense, body: { clientId, groupId: target.id, payerId: serverId(expense.payerId), ...sharesBody(expense, input.among ?? target.memberIds, serverId), ...(repeat ? { repeat } : {}) } });
            return expense;
        },
        [ledger.groups, real, queue, serverId],
    );

    const recordPayment = useCallback(
        (input: { groupId: string; fromId: string; toId: string; amount: number; method: string }) => {
            if (!real) {
                const settlement: Settlement = { ...input, id: nextId('s'), status: 'completed', createdAt: new Date() };
                setDemo((current) => ({ ...current, settlements: [...current.settlements, settlement] }));
                return settlement;
            }
            const id = Crypto.randomUUID();
            // Waiting for them to confirm, as on the website: it moves no balance until they do.
            const settlement: Settlement = { ...input, id, status: 'paid_pending', createdAt: new Date() };
            queue({ kind: 'payment', id, local: settlement, cash: input.method === 'cash', body: { groupId: input.groupId, toUserId: serverId(input.toId), amount: input.amount, method: input.method } });
            return settlement;
        },
        [real, queue, serverId],
    );

    const editExpense = useCallback(
        (id: string, input: NewExpense) => {
            const before = ledger.expenses.find((expense) => expense.id === id);
            const target = ledger.groups.find((group) => group.id === before?.groupId);
            if (!before || !target) throw new Error('That expense is gone');
            // The group stays as it is; who paid can change (one payer or several), and the rest is split again by the same rules.
            const after: Expense = { ...makeExpense({ ...input, id, groupId: before.groupId, payerId: input.payerId ?? before.payerId, payers: input.payers, createdAt: before.createdAt }, target, real ? serverId : undefined), receipt: before.receipt, updatedAt: before.updatedAt };
            if (!real) {
                setDemo((current) => ({ ...current, expenses: current.expenses.map((expense) => (expense.id === id ? after : expense)) }));
                return after;
            }
            if (!userId) return before;
            const among = input.among ?? target.memberIds;

            // Not sent yet: what will be sent changes instead.
            if (kept.current?.changes.some((change) => change.kind === 'expense' && change.id === id)) {
                update(userId, (current) => ({
                    ...current,
                    changes: current.changes.map((change) => (change.kind === 'expense' && change.id === id ? { ...change, local: after, body: { ...change.body, payerId: serverId(after.payerId), payers: undefined, ...sharesBody(after, among, serverId) } } : change)),
                }));
                void flush();
                return after;
            }

            const body = editBody(before, after, among, serverId);
            if (!body) return before;
            update(userId, (current) => ({ ...current, changes: editing(current.changes, { kind: 'edit_expense', id: `edit-${id}`, expenseId: id, groupId: before.groupId, body, local: after }) }));
            void flush();
            return after;
        },
        [ledger.expenses, ledger.groups, real, userId, update, flush, serverId],
    );

    const deleteExpense = useCallback(
        (id: string) => {
            if (!real) {
                setDemo((current) => ({ ...current, expenses: current.expenses.filter((expense) => expense.id !== id) }));
                return;
            }
            const expense = ledger.expenses.find((candidate) => candidate.id === id);
            if (!expense || !userId) return;
            update(userId, (current) => ({ ...current, changes: deleting(current.changes, id, expense.groupId) }));
            void flush();
        },
        [real, ledger.expenses, userId, update, flush],
    );

    const setReceipt = useCallback(
        (id: string, uri: string | null) => {
            if (!real) {
                setDemo((current) => ({ ...current, expenses: current.expenses.map((expense) => (expense.id === id ? { ...expense, receipt: uri } : expense)) }));
                return;
            }
            if (!userId) return;
            update(userId, (current) => {
                const receipts = { ...current.receipts };
                if (uri) receipts[id] = uri;
                else delete receipts[id];
                return { ...current, receipts };
            });
        },
        [real, userId, update],
    );

    const sendMessage = useCallback(
        (groupId: string, text: string, remind?: string) => {
            if (!real) {
                const message: Message = { id: nextId('m'), groupId, fromId: ME, text, at: new Date() };
                setDemo((current) => ({ ...current, messages: [...current.messages, message] }));
                return;
            }
            const id = Crypto.randomUUID();
            const body = remind ? { content: text, type: 'payment_reminder' as const, targetUserId: serverId(remind) } : { content: text, type: 'text' as const };
            queue({ kind: 'message', id, groupId, body, local: { id, groupId, fromId: ME, text, at: new Date() } });
        },
        [real, queue, serverId],
    );

    const loadMessages = useCallback(
        async (groupId: string) => {
            if (!userId) return;
            try {
                const page = await api.messages(groupId);
                const loaded = page.messages.flatMap((message) => {
                    const mapped = chatMessage(message, groupId, userId);
                    return mapped ? [mapped] : [];
                });
                setChat(userId, groupId, () => loaded);
            } catch {
                // Offline: the chat shows what it had.
            }
        },
        [userId, setChat],
    );

    const answerPayment = useCallback(
        (settlementId: string, action: ReceiverMove) => {
            const settlement = ledger.settlements.find((candidate) => candidate.id === settlementId);
            if (!settlement) return;
            if (!real) {
                setDemo((current) => ({ ...current, settlements: current.settlements.map((s) => (s.id === settlementId ? { ...s, status: RECEIVER_MOVES[action] } : s)) }));
                return;
            }
            // One answer per payment: a second tap before the first is sent changes nothing.
            if (kept.current?.changes.some((change) => change.kind === 'move' && change.settlementId === settlementId)) return;
            queue({ kind: 'move', id: `move-${settlementId}-${Date.now()}`, settlementId, groupId: settlement.groupId, action });
        },
        [ledger.settlements, real, queue],
    );

    const receivedCash = useCallback(
        (input: { groupId: string; fromId: string; amount: number }) => {
            if (!real) {
                setDemo((current) => ({ ...current, settlements: [...current.settlements, { ...input, id: nextId('s'), toId: ME, method: 'cash', status: 'completed', createdAt: new Date() }] }));
                return;
            }
            if (!userId) return;
            const id = Crypto.randomUUID();
            const local: Settlement = { ...input, id, toId: ME, method: 'cash', status: 'completed', createdAt: new Date() };
            queue({ kind: 'payment', id, local, cash: true, received: true, body: { groupId: input.groupId, toUserId: userId, fromUserId: serverId(input.fromId), amount: input.amount, method: 'cash' } });
        },
        [real, userId, queue, serverId],
    );

    const createGroup = useCallback(
        async (name: string, emoji: string) => {
            const { groupId } = await api.createGroup({ name, emoji });
            await refresh();
            return groupId;
        },
        [refresh],
    );

    const removeMember = useCallback(
        async (groupId: string, memberId: string) => {
            if (!real) throw new Error('The demo’s people are made up, so nobody leaves');
            await api.removeMember(groupId, serverId(memberId));
            await refresh();
        },
        [real, serverId, refresh],
    );

    const deleteGroup = useCallback(
        async (groupId: string) => {
            if (!real) throw new Error('The demo’s groups are made up, so nothing is deleted');
            await api.deleteGroup(groupId);
            await refresh();
        },
        [real, refresh],
    );

    const joinGroup = useCallback(
        async (code: string, by: string | null) => {
            const { groupId } = await api.joinGroup(code, by);
            await refresh();
            return groupId;
        },
        [refresh],
    );

    // ── Personal expenses (Phase 6 step 3) ──
    const addPersonal = useCallback(
        ({ repeat, ...input }: PersonalInput) => {
            const date = input.date ?? new Date();
            if (!real) {
                const item: PersonalItem = { ...input, id: nextId('p'), date };
                setDemo((current) => ({ ...current, personal: [item, ...current.personal].sort(newestFirst) }));
                return item;
            }
            const clientId = Crypto.randomUUID();
            const item: PersonalItem = { ...input, id: clientId, date };
            queue({
                kind: 'personal',
                id: clientId,
                local: item,
                body: { clientId, title: input.title, amount: input.amount, category: input.category, date: date.toISOString(), note: input.note ?? null, reference: input.reference ?? null, ...(repeat ? { repeat } : {}) },
            });
            return item;
        },
        [real, queue],
    );

    const editPersonal = useCallback(
        (id: string, input: PersonalInput) => {
            const before = ledger.personal.find((item) => item.id === id);
            if (!before) throw new Error('That expense is gone');
            const after: PersonalItem = { ...before, ...input, date: input.date ?? before.date, id };
            if (!real) {
                setDemo((current) => ({ ...current, personal: current.personal.map((item) => (item.id === id ? after : item)).sort(newestFirst) }));
                return after;
            }
            if (!userId) return before;
            // Only what changed is sent.
            const body = {
                ...(after.title !== before.title ? { title: after.title } : {}),
                ...(after.amount !== before.amount ? { amount: after.amount } : {}),
                ...(after.category !== before.category ? { category: after.category } : {}),
                ...(after.date.getTime() !== before.date.getTime() ? { date: after.date.toISOString() } : {}),
                ...((after.note ?? null) !== (before.note ?? null) ? { note: after.note ?? null } : {}),
            };
            if (Object.keys(body).length === 0) return before;
            update(userId, (current) => ({ ...current, changes: editingPersonal(current.changes, id, body, after) }));
            void flush();
            return after;
        },
        [ledger.personal, real, userId, update, flush],
    );

    const deletePersonal = useCallback(
        (id: string) => {
            if (!real) {
                setDemo((current) => ({ ...current, personal: current.personal.filter((item) => item.id !== id) }));
                return;
            }
            if (!userId) return;
            update(userId, (current) => ({ ...current, changes: deletingPersonal(current.changes, id) }));
            void flush();
        },
        [real, userId, update, flush],
    );

    /** Back in the queue, at its end, to be sent again. */
    const retryStuck = useCallback(
        (id: string) => {
            if (!userId) return;
            update(userId, (current) => {
                const item = current.stuck.find((entry) => entry.change.id === id);
                return item ? { ...current, stuck: current.stuck.filter((entry) => entry !== item), changes: [...current.changes, item.change] } : current;
            });
            void flush();
        },
        [userId, update, flush],
    );

    const discardStuck = useCallback(
        (id: string) => {
            if (!userId) return;
            update(userId, (current) => ({ ...current, stuck: current.stuck.filter((entry) => entry.change.id !== id) }));
        },
        [userId, update],
    );

    const personOf = useCallback((id: string) => personIn(ledger, id), [ledger]);
    const waiting = real ? (mine?.changes.length ?? 0) : 0;
    const loaded = !real || mine !== null;
    const syncedAt = real ? (mine?.syncedAt ?? null) : null;
    const stuck = useMemo(() => (real && mine ? mine.stuck.map((entry) => ({ ...entry, label: entry.groupName ? `${describe(entry.change)} in ${entry.groupName}` : describe(entry.change) })) : []), [real, mine]);

    const value = useMemo(
        () => ({
            ledger,
            personOf,
            real,
            loaded,
            syncedAt,
            sync: real ? sync : ('idle' as const),
            waiting,
            stuck,
            retryStuck,
            discardStuck,
            refresh: catchUp,
            onRefresh: real ? catchUp : undefined,
            addExpense,
            recordPayment,
            deleteExpense,
            setReceipt,
            sendMessage,
            loadMessages,
            answerPayment,
            receivedCash,
            editExpense,
            removeMember,
            deleteGroup,
            createGroup,
            joinGroup,
            addPersonal,
            editPersonal,
            deletePersonal,
            resetLedger,
        }),
        [ledger, personOf, real, loaded, syncedAt, sync, waiting, stuck, retryStuck, discardStuck, catchUp, addExpense, recordPayment, deleteExpense, setReceipt, sendMessage, loadMessages, answerPayment, receivedCash, createGroup, editExpense, removeMember, deleteGroup, joinGroup, addPersonal, editPersonal, deletePersonal, resetLedger],
    );
    return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLedger(): LedgerContext {
    const context = useContext(Context);
    if (!context) throw new Error('useLedger needs LedgerProvider above it');
    return context;
}

export { ME };
