/**
 * The ledger for the whole app: adding an expense or a payment updates every screen at once.
 *
 * - **Demo:** made-up people and money, kept on the phone, so what you add is still there when the
 *   app opens again; anything unreadable in storage is set aside for the made-up data.
 * - **Signed in:** your groups as the server last sent them (account.ts), kept on the phone per
 *   account so the app opens straight onto them, offline too. They're brought up to date when the
 *   app opens, when it comes back to the front, every minute while it's open, and on a pull-down.
 *   What you change is saved on the phone first and sent in order (outbox.ts, flush.ts); it shows at
 *   once, marked as sending. Signing out forgets all of it on this phone (phoneKeys.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { SyncGroup, type NewGroup } from '@/lib/contract/v1';
import type { Repeat } from '@/lib/recurring';
import { api } from '~/api';
import { useAuth } from '~/auth/AuthProvider';
import { useToast } from '~/ui/Toast';
import { accountLedger } from './account';
import { createCourier, type Courier, type Kept, type Standing } from './flush';
import { makeExpense, personIn, PEOPLE, seedLedger, seedPersonal, ME, type Expense, type ExpenseInput, type Ledger, type Message, type Person, type PersonalItem, type Settlement } from './ledger';
import { forgetCapture } from '~/capture/forget';
import { clearInbox } from '~/notifications/inbox';
import { changingExpense, chatMessage, deleting, deletingPersonal, describe, editingPersonal, RECEIVER_MOVES, sharesBody, reviveChanges, withChanges, type Change, type ReceiverMove, type Stuck } from './outbox';
import { newestFirst, personalItem, revivePersonal } from './personal';
import { forgottenOnLeaving, forgottenOnSignIn, keysOf } from './phoneKeys';

/** `repeat`: a new one comes round on its own from then on (Phase 6 step 4); ignored when changing one. */
export type NewExpense = Omit<ExpenseInput, 'id' | 'createdAt'> & { repeat?: Repeat };

/** A personal expense as you add or change it (Phase 6 step 3). */
export type PersonalInput = Pick<PersonalItem, 'title' | 'category' | 'amount'> & { date?: Date; note?: string | null; reference?: string | null; repeat?: Repeat };

interface LedgerContext {
    ledger: Ledger;
    /** Someone in this ledger, by id. */
    personOf: (id: string) => Person;
    /** An expense's id as it is now: one saved while its page was open has been given its own by the server. */
    idNow: (id: string) => string;
    /** True for your real groups; false in the demo. */
    real: boolean;
    /** False while your groups are still being read from this phone: the ledger is empty then, not settled. */
    loaded: boolean;
    /** Where this phone stands with the server; what waits is safe on the phone either way. */
    sync: Standing;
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
    createGroup: (group: NewGroup) => Promise<string>;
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

interface Account extends Kept {
    userId: string;
}

const save = (pairs: [string, string][]) => (pairs.length > 0 ? AsyncStorage.multiSet(pairs) : Promise.resolve());
/** Drops from the phone whatever `which` picks out of all it keeps. */
const forget = (which: (keys: readonly string[]) => string[]) =>
    AsyncStorage.getAllKeys()
        .then((keys) => AsyncStorage.multiRemove(which(keys)))
        .catch(() => undefined);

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
    const [sync, setSync] = useState<Standing>('idle');
    const kept = useRef<Account | null>(null);
    const courier = useRef<Courier | null>(null);
    const toldFull = useRef(false);
    const mine = account && account.userId === userId ? account : null;

    /** Keeps the account as `change` makes it, now and on the phone. Only for the signed-in account. */
    const update = useCallback(
        async (forUser: string, change: (current: Kept) => Kept) => {
            const current = kept.current;
            if (!current || current.userId !== forUser) return;
            const next: Account = { ...change(current), userId: forUser };
            kept.current = next;
            setAccount(next);
            const keys = keysOf(forUser);
            // What isn't on the server yet goes in one write: the app closed halfway must not lose a change that moved from one list to the other.
            const unsent = (['changes', 'stuck', 'receipts'] as const).filter((part) => next[part] !== current[part]).map((part): [string, string] => [keys[part], JSON.stringify(next[part])]);
            const news = (['groups', 'personal', 'syncedAt'] as const).filter((part) => next[part] !== current[part]).map((part): [string, string] => [keys[part], JSON.stringify(next[part])]);
            save(news).catch(() => undefined);
            await save(unsent).catch(() => {
                if (!toldFull.current) toast('Your phone couldn’t store that. If it’s out of space, free some up, and keep SplitIT open until it’s sent.', 'info');
                toldFull.current = true;
            });
        },
        [toast],
    );

    /** Up to date both ways: what's waiting goes first, then the server's news comes. */
    const catchUp = useCallback(async (quiet = false) => courier.current?.catchUp(quiet), []);
    const refresh = useCallback(() => catchUp(), [catchUp]);
    /** The server's news, after something just done there. */
    const newsSince = useCallback(async () => {
        await courier.current?.newsSince();
    }, []);

    // Signed in: what this phone kept opens at once, then the first catch-up.
    useEffect(() => {
        if (!userId) return;
        let live = true;
        const own = createCourier(api, {
            read: () => (kept.current?.userId === userId ? kept.current : null),
            write: (change) => update(userId, change),
            standing: setSync,
            told: (change, result) => {
                if (result.outcome === 'refused') return toast(`Couldn’t save ${describe(change)}. It’s kept on Home for you to decide.`, 'info');
                const message = result.message && change.kind === 'message' ? chatMessage(result.message, change.groupId, userId) : null;
                if (message && change.kind === 'message') setChat(userId, change.groupId, (list) => [...list.filter((m) => m.id !== message.id), message]);
            },
        });
        courier.current = own;
        const keys = keysOf(userId);
        void forget((all) => forgottenOnSignIn(all, userId));
        Promise.all([keys.groups, keys.changes, keys.receipts, keys.stuck, keys.chat, keys.personal, keys.syncedAt].map((key) => AsyncStorage.getItem(key).catch(() => null))).then(([groups, changes, receipts, stuck, chat, personal, synced]) => {
            if (!live) return;
            setChats({ userId, byGroup: reviveChat(chat) });
            const next: Account = { userId, groups: reviveAccount(groups), changes: reviveChanges(changes), receipts: reviveReceipts(receipts), stuck: reviveStuck(stuck), personal: revivePersonal(personal), became: {}, syncedAt: Number(synced) || null };
            kept.current = next;
            setAccount(next);
            void own.catchUp();
        });
        return () => {
            live = false;
            own.stop();
            courier.current = null;
        };
    }, [userId, update, setChat, toast]);

    // The chats, kept on the phone a moment after each change.
    useEffect(() => {
        if (!userId || chats.userId !== userId) return;
        const timer = setTimeout(() => {
            AsyncStorage.setItem(keysOf(userId).chat, JSON.stringify(chats.byGroup)).catch(() => undefined);
        }, 600);
        return () => clearTimeout(timer);
    }, [userId, chats]);

    // Back in front: up to date again; while in front: every minute.
    useEffect(() => {
        if (!userId) return;
        let timer: ReturnType<typeof setInterval> | null = setInterval(() => void catchUp(true), EVERY_MS);
        const listener = AppState.addEventListener('change', (state) => {
            if (timer) clearInterval(timer);
            timer = null;
            if (state === 'active') {
                void catchUp(true);
                timer = setInterval(() => void catchUp(true), EVERY_MS);
            }
        });
        return () => {
            listener.remove();
            if (timer) clearInterval(timer);
        };
    }, [userId, catchUp]);

    // Signed out: this phone forgets every account's groups, chats and personal expenses, and the payments
    // capture kept: the next person to sign in here must not see them. What was never sent goes too when
    // you chose to sign out; when the server ended the session, it waits for you to come back (phoneKeys.ts).
    // (Chats in memory are tagged with their account, so another account never sees them.)
    useEffect(() => {
        if (auth.status !== 'signed_out') return;
        kept.current = null;
        clearInbox();
        forgetCapture();
        void forget((keys) => forgottenOnLeaving(keys, auth.leftByChoice));
    }, [auth.status, auth.leftByChoice]);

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
            void update(userId, (current) => ({ ...current, changes: [...current.changes, change] }));
            void catchUp();
        },
        [userId, update, catchUp],
    );

    /** An expense's id as the server knows it by now. */
    const idNow = useCallback((id: string) => mine?.became[id] ?? id, [mine]);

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
        (opened: string, input: NewExpense) => {
            const id = idNow(opened);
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

            const changes = changingExpense(kept.current?.changes ?? [], { before, after, among, serverId });
            if (changes === kept.current?.changes) return before;
            void update(userId, (current) => ({ ...current, changes }));
            void catchUp();
            return after;
        },
        [ledger.expenses, ledger.groups, real, userId, update, catchUp, serverId, idNow],
    );

    const deleteExpense = useCallback(
        (id: string) => {
            if (!real) {
                setDemo((current) => ({ ...current, expenses: current.expenses.filter((expense) => expense.id !== id) }));
                return;
            }
            const expense = ledger.expenses.find((candidate) => candidate.id === idNow(id));
            if (!expense || !userId) return;
            void update(userId, (current) => ({ ...current, changes: deleting(current.changes, expense.id, expense.groupId) }));
            void catchUp();
        },
        [real, ledger.expenses, userId, update, catchUp, idNow],
    );

    const setReceipt = useCallback(
        (id: string, uri: string | null) => {
            if (!real) {
                setDemo((current) => ({ ...current, expenses: current.expenses.map((expense) => (expense.id === id ? { ...expense, receipt: uri } : expense)) }));
                return;
            }
            if (!userId) return;
            void update(userId, (current) => {
                const receipts = { ...current.receipts };
                const now = current.became[id] ?? id;
                if (uri) receipts[now] = uri;
                else delete receipts[now];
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
        async (group: NewGroup) => {
            const { groupId } = await api.createGroup(group);
            await newsSince();
            return groupId;
        },
        [newsSince],
    );

    const removeMember = useCallback(
        async (groupId: string, memberId: string) => {
            if (!real) throw new Error('The demo’s people are made up, so nobody leaves');
            await api.removeMember(groupId, serverId(memberId));
            await newsSince();
        },
        [real, serverId, newsSince],
    );

    const deleteGroup = useCallback(
        async (groupId: string) => {
            if (!real) throw new Error('The demo’s groups are made up, so nothing is deleted');
            await api.deleteGroup(groupId);
            await newsSince();
        },
        [real, newsSince],
    );

    const joinGroup = useCallback(
        async (code: string, by: string | null) => {
            const { groupId } = await api.joinGroup(code, by);
            await newsSince();
            return groupId;
        },
        [newsSince],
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
        (opened: string, input: PersonalInput) => {
            const id = idNow(opened);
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
            void update(userId, (current) => ({ ...current, changes: editingPersonal(current.changes, id, body, after) }));
            void catchUp();
            return after;
        },
        [ledger.personal, real, userId, update, catchUp, idNow],
    );

    const deletePersonal = useCallback(
        (id: string) => {
            if (!real) {
                setDemo((current) => ({ ...current, personal: current.personal.filter((item) => item.id !== id) }));
                return;
            }
            if (!userId) return;
            void update(userId, (current) => ({ ...current, changes: deletingPersonal(current.changes, current.became[id] ?? id) }));
            void catchUp();
        },
        [real, userId, update, catchUp],
    );

    /** Back in the queue, at its end, to be sent again. */
    const retryStuck = useCallback(
        (id: string) => {
            if (!userId) return;
            void update(userId, (current) => {
                const item = current.stuck.find((entry) => entry.change.id === id);
                return item ? { ...current, stuck: current.stuck.filter((entry) => entry !== item), changes: [...current.changes, item.change] } : current;
            });
            void catchUp();
        },
        [userId, update, catchUp],
    );

    const discardStuck = useCallback(
        (id: string) => {
            if (!userId) return;
            void update(userId, (current) => ({ ...current, stuck: current.stuck.filter((entry) => entry.change.id !== id) }));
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
            idNow,
            waiting,
            stuck,
            retryStuck,
            discardStuck,
            refresh,
            onRefresh: real ? refresh : undefined,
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
        [ledger, personOf, idNow, real, loaded, syncedAt, sync, waiting, stuck, retryStuck, discardStuck, refresh, addExpense, recordPayment, deleteExpense, setReceipt, sendMessage, loadMessages, answerPayment, receivedCash, createGroup, editExpense, removeMember, deleteGroup, joinGroup, addPersonal, editPersonal, deletePersonal, resetLedger],
    );
    return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLedger(): LedgerContext {
    const context = useContext(Context);
    if (!context) throw new Error('useLedger needs LedgerProvider above it');
    return context;
}

export { ME };
