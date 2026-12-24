/**
 * Changes to your real groups, saved on the phone first (Phase 2 step 5b). Each change shows at once,
 * marked as sending, and waits here until the server takes it, in the order made:
 *
 * - An expense, a payment and a message each carry the id the phone made for them (`clientId`), so
 *   sending one twice (its answer was lost on the way) never saves two.
 * - A payment marked as paid asks for the settlement, then marks it paid; asked again, the server
 *   hands back the same one, wherever it has got to, and each step is taken once.
 * - An edit carries the expense's version as last seen, so one made elsewhere in the meantime is
 *   refused rather than overwritten. Edits to one expense waiting together go as one; editing one
 *   never sent just changes what will be sent.
 * - Once a change has set off (`tried`), the server may have it, whatever becomes of its answer. It is
 *   never altered after that: what you do next to the same expense waits behind it, and learns the
 *   server's id and version when it is saved (`following`).
 * - Money handed to you in cash is recorded the same way, from your side: the payment, then accepting
 *   the cash. Your answer to a payment someone marked as paid (confirm it, send it back, say it never
 *   came) waits here too, so a trip with no signal can still settle up.
 * - Offline, too slow, too many requests, or the server having trouble: the change waits and goes
 *   with the next try (flush.ts). Refused (no longer a member, deleted elsewhere): you're told why.
 *
 * Pure TypeScript, tested by the website's runner (tests/unit/mobileOutbox.test.ts).
 */
import type { ChatMessage, ExpenseEdit, NewExpense, NewMessage, NewPersonalExpense, NewSettlement, PersonalEdit, PersonalExpense, Settlement as ServerSettlement, SyncGroup } from '@/lib/contract/v1';
import { ApiError, type createApi } from '../api/client';
import { ME, type Expense, type Ledger, type Message, type PersonalItem, type Settlement } from './ledger';
import { newestFirst } from './personal';

type Api = ReturnType<typeof createApi>;

/** The receiver's answers to a payment, and the state each leaves it in (src/lib/settlementTransitions.ts). */
export const RECEIVER_MOVES = { approve: 'completed', send_back: 'initiated', accept_cash: 'completed', decline: 'cancelled' } as const;
export type ReceiverMove = keyof typeof RECEIVER_MOVES;

/** `tried`: it has set off at least once. `tries`: how often the server broke on it while all else worked. */
export type Change = { tried?: true; tries?: number } & (
    | { kind: 'expense'; id: string; body: NewExpense; local: Expense }
    | { kind: 'delete_expense'; id: string; expenseId: string; groupId: string }
    | { kind: 'edit_expense'; id: string; expenseId: string; groupId: string; body: ExpenseEdit; local: Expense }
    /** You paid (or, `received`, you were paid in cash and say so). */
    | { kind: 'payment'; id: string; body: NewSettlement; cash: boolean; received?: boolean; local: Settlement }
    | { kind: 'move'; id: string; settlementId: string; groupId: string; action: ReceiverMove }
    | { kind: 'message'; id: string; groupId: string; body: NewMessage; local: Message }
    /** Personal expenses (Phase 6 step 3): yours alone, in no group. */
    | { kind: 'personal'; id: string; body: NewPersonalExpense; local: PersonalItem }
    | { kind: 'edit_personal'; id: string; personalId: string; body: PersonalEdit; local: PersonalItem }
    | { kind: 'delete_personal'; id: string; personalId: string }
);

/** A change the server refused, kept so you can try it again or let it go. */
export interface Stuck {
    change: Change;
    why: string;
    /** The group's name when it was refused (you may no longer be in it). */
    groupName?: string;
}

/** The group a change belongs to; none for a personal expense. */
export const groupOf = (change: Change): string => (change.kind === 'expense' || change.kind === 'payment' ? change.body.groupId : 'groupId' in change ? change.groupId : '');

/** Why a change waits: no signal; a Wi-Fi's own page in the way; no answer in time; too many requests; the server broke; signed out. */
export type Because = 'offline' | 'wifi' | 'slow' | 'busy' | 'trouble' | 'signed_out';

/** What became of sending one change. */
export type Sent =
    | {
          outcome: 'saved';
          patch: (groups: SyncGroup[]) => SyncGroup[];
          message?: ChatMessage;
          personal?: (list: PersonalExpense[]) => PersonalExpense[];
          /** The expense as the server knows it from now on. */
          as?: { id: string; updatedAt?: string };
      }
    | { outcome: 'wait'; because: Because; why: string; retryInMs?: number }
    | { outcome: 'refused'; why: string };

/** Left alone this long when the server says "too many requests" without saying for how long. */
const BUSY_MS = 10_000;

/** The ledger as it will be once every waiting change is saved. */
export function withChanges(ledger: Ledger, changes: Change[]): Ledger {
    if (changes.length === 0) return ledger;
    const deleted = new Set(changes.flatMap((change) => (change.kind === 'delete_expense' ? [change.expenseId] : [])));
    const edited = new Map(changes.flatMap((change) => (change.kind === 'edit_expense' ? [[change.expenseId, change.local] as const] : [])));
    // The last answer to each payment is the one that counts.
    const answered = new Map(changes.flatMap((change) => (change.kind === 'move' ? [[change.settlementId, RECEIVER_MOVES[change.action]] as const] : [])));
    const settlements = answered.size === 0 ? ledger.settlements : ledger.settlements.map((s) => (answered.has(s.id) ? { ...s, status: answered.get(s.id)!, pending: true } : s));
    const personalGone = new Set(changes.flatMap((change) => (change.kind === 'delete_personal' ? [change.personalId] : [])));
    const personalEdited = new Map(changes.flatMap((change) => (change.kind === 'edit_personal' ? [[change.personalId, change.local] as const] : [])));
    return {
        ...ledger,
        personal: [
            ...ledger.personal.filter((item) => !personalGone.has(item.id)).map((item) => (personalEdited.has(item.id) ? { ...personalEdited.get(item.id)!, pending: true } : item)),
            ...changes.flatMap((change) => (change.kind === 'personal' ? [{ ...(personalEdited.get(change.id) ?? change.local), pending: true }] : [])),
        ].sort(newestFirst),
        expenses: [
            ...ledger.expenses.filter((expense) => !deleted.has(expense.id)).map((expense) => (edited.has(expense.id) ? { ...edited.get(expense.id)!, pending: true } : expense)),
            ...changes.flatMap((change) => (change.kind === 'expense' ? [{ ...(edited.get(change.id) ?? change.local), pending: true }] : [])),
        ],
        settlements: [...settlements, ...changes.flatMap((change) => (change.kind === 'payment' ? [{ ...change.local, pending: true }] : []))],
        messages: [...ledger.messages, ...changes.flatMap((change) => (change.kind === 'message' ? [{ ...change.local, pending: true }] : []))],
    };
}

type ServerId = (id: string) => string;

/** What an expense says about itself and how it splits, as the server takes it: your id where the phone says ME. */
export function sharesBody(expense: Expense, among: string[], serverId: ServerId) {
    return {
        title: expense.title,
        amount: expense.amount,
        category: expense.category,
        splitType: expense.splitType,
        ...(expense.splitType === 'equal'
            ? { splitAmong: among.map(serverId) }
            : { splits: expense.splits.map((split) => ({ userId: serverId(split.userId), amount: split.amount })) }),
        ...(expense.payers && expense.payers.length > 1 ? { payers: expense.payers.map((part) => ({ userId: serverId(part.userId), amount: part.amount })) } : {}),
    };
}

/** Who paid, as the server takes it: one part (they paid it all) or several. */
const payersOf = (expense: Expense, serverId: ServerId) =>
    expense.payers && expense.payers.length > 1 ? expense.payers.map((part) => ({ userId: serverId(part.userId), amount: part.amount })) : [{ userId: serverId(expense.payerId), amount: expense.amount }];

const sameShares = (a: Expense['splits'], b: Expense['splits']) => {
    const key = (shares: Expense['splits']) => shares.map((share) => `${share.userId}:${share.amount}`).sort((a, b) => a.localeCompare(b)).join(',');
    return key(a) === key(b);
};

/**
 * An edit as the server takes it: only what changed, with the split whole when it changed at
 * all, and the version the phone saw. Null when nothing changed.
 */
export function editBody(before: Expense, after: Expense, among: string[], serverId: ServerId): ExpenseEdit | null {
    const body: ExpenseEdit = {};
    if (after.title !== before.title) body.title = after.title;
    if (after.category !== before.category) body.category = after.category;
    if (after.amount !== before.amount || after.splitType !== before.splitType || !sameShares(after.splits, before.splits)) {
        const shares = sharesBody(after, among, serverId);
        body.amount = shares.amount;
        body.splitType = shares.splitType;
        if ('splitAmong' in shares) body.splitAmong = shares.splitAmong;
        else body.splits = shares.splits;
    }
    // Who paid changed, or the amount did under several payers (whose parts must add up again).
    const paidKey = (expense: Expense) => payersOf(expense, serverId).map((part) => `${part.userId}:${part.amount}`).sort((a, b) => a.localeCompare(b)).join(',');
    if (paidKey(after) !== paidKey(before) && (after.payerId !== before.payerId || (after.payers?.length ?? 0) > 1 || (before.payers?.length ?? 0) > 1)) body.payers = payersOf(after, serverId);
    if (Object.keys(body).length === 0) return null;
    if (before.updatedAt) body.expectedUpdatedAt = before.updatedAt;
    return body;
}

/** An id for a change that no other one waiting has: a second edit can wait behind one already on its way. */
function freshId(changes: Change[], wanted: string): string {
    let id = wanted;
    for (let n = 2; changes.some((change) => change.id === id); n++) id = `${wanted}-${n}`;
    return id;
}

/**
 * A personal expense deleted, with any edits waiting for it: one never sent is just forgotten. One
 * that may have reached the server is deleted there, by the only id the phone knows it by.
 */
export function deletingPersonal(changes: Change[], personalId: string): Change[] {
    const unsent = changes.find((change) => change.kind === 'personal' && change.id === personalId);
    const rest = changes.filter((change) => change !== unsent && !(change.kind === 'edit_personal' && change.personalId === personalId));
    if (unsent && !unsent.tried) return rest;
    return [...rest, { kind: 'delete_personal', id: `delete-${personalId}`, personalId }];
}

/**
 * A personal expense changed: one never sent just changes what will be sent; an edit joins one
 * already waiting for it, the newer fields winning, unless that one has set off.
 */
export function editingPersonal(changes: Change[], personalId: string, body: PersonalEdit, local: PersonalItem): Change[] {
    const unsent = changes.find((change): change is Extract<Change, { kind: 'personal' }> => change.kind === 'personal' && change.id === personalId);
    if (unsent && !unsent.tried) return changes.map((change) => (change === unsent ? { ...unsent, local, body: { ...unsent.body, ...body } } : change));
    const waiting = changes.find((change): change is Extract<Change, { kind: 'edit_personal' }> => change.kind === 'edit_personal' && change.personalId === personalId && !change.tried);
    if (!waiting) return [...changes, { kind: 'edit_personal', id: freshId(changes, `edit-${personalId}`), personalId, body, local }];
    return changes.map((change) => (change === waiting ? { ...waiting, body: { ...waiting.body, ...body }, local } : change));
}

/**
 * Deleting something never sent just forgets it; edits waiting for it are dropped too. Something that
 * may have reached the server is deleted there, by the only id the phone knows it by.
 */
export function deleting(changes: Change[], expenseId: string, groupId: string): Change[] {
    const unsent = changes.find((change) => change.kind === 'expense' && change.id === expenseId);
    const rest = changes.filter((change) => change !== unsent && !(change.kind === 'edit_expense' && change.expenseId === expenseId));
    if (unsent && !unsent.tried) return rest;
    return [...rest, { kind: 'delete_expense', id: `delete-${expenseId}`, expenseId, groupId }];
}

/**
 * An edit joins one already waiting for the same expense: the newer fields win, and the version
 * first seen is kept, since that is what the server has to still hold. One that has set off is left
 * as it is, and the new edit waits behind it.
 */
export function editing(changes: Change[], edit: Extract<Change, { kind: 'edit_expense' }>): Change[] {
    const waiting = changes.find((change): change is Extract<Change, { kind: 'edit_expense' }> => change.kind === 'edit_expense' && change.expenseId === edit.expenseId && !change.tried);
    if (!waiting) return [...changes, { ...edit, id: freshId(changes, edit.id) }];
    const body = { ...waiting.body, ...edit.body, ...(waiting.body.expectedUpdatedAt ? { expectedUpdatedAt: waiting.body.expectedUpdatedAt } : {}) };
    return changes.map((change) => (change === waiting ? { ...waiting, body, local: edit.local } : change));
}

/** An expense changed on the phone, as the screens showed it. One never sent: what will be sent changes instead. */
export function changingExpense(changes: Change[], { before, after, among, serverId }: { before: Expense; after: Expense; among: string[]; serverId: ServerId }): Change[] {
    const neverSent = (change: Change): change is Extract<Change, { kind: 'expense' }> => change.kind === 'expense' && change.id === before.id && !change.tried;
    if (changes.some(neverSent)) {
        return changes.map((change) => (neverSent(change) ? { ...change, local: after, body: { ...change.body, payerId: serverId(after.payerId), payers: undefined, ...sharesBody(after, among, serverId) } } : change));
    }
    const body = editBody(before, after, among, serverId);
    return body ? editing(changes, { kind: 'edit_expense', id: `edit-${before.id}`, expenseId: before.id, groupId: before.groupId, body, local: after }) : changes;
}

/** What waits behind something just saved, now that the server's own id and version for it are known. */
export function following(changes: Change[], saved: Change, as: { id: string; updatedAt?: string }): Change[] {
    const was = saved.kind === 'edit_expense' ? saved.expenseId : saved.id;
    return changes.map((change): Change => {
        if (change.kind === 'edit_expense' && change.expenseId === was) {
            return { ...change, expenseId: as.id, local: { ...change.local, id: as.id, updatedAt: as.updatedAt }, body: { ...change.body, ...(as.updatedAt ? { expectedUpdatedAt: as.updatedAt } : {}) } };
        }
        if (change.kind === 'delete_expense' && change.expenseId === was) return { ...change, expenseId: as.id };
        if (change.kind === 'edit_personal' && change.personalId === was) return { ...change, personalId: as.id, local: { ...change.local, id: as.id } };
        if (change.kind === 'delete_personal' && change.personalId === was) return { ...change, personalId: as.id };
        return change;
    });
}

/**
 * The queue without a change the server wouldn't take. An expense never saved takes what you did to
 * it since along: kept for you as you last had it, or not at all if you had deleted it.
 */
export function givenUp(changes: Change[], refused: Change): { changes: Change[]; kept: Change | null } {
    const rest = changes.filter((change) => change.id !== refused.id);
    if (refused.kind === 'expense') {
        let kept = refused;
        for (const change of rest) {
            if (change.kind !== 'edit_expense' || change.expenseId !== refused.id) continue;
            const { expectedUpdatedAt: _version, ...edit } = change.body;
            kept = { ...kept, local: change.local, body: { ...kept.body, ...(edit.splitAmong || edit.splits ? { splitAmong: undefined, splits: undefined } : {}), ...edit } };
        }
        const deleted = rest.some((change) => change.kind === 'delete_expense' && change.expenseId === refused.id);
        return { changes: rest.filter((change) => !((change.kind === 'edit_expense' || change.kind === 'delete_expense') && change.expenseId === refused.id)), kept: deleted ? null : kept };
    }
    if (refused.kind === 'personal') {
        let kept = refused;
        for (const change of rest) if (change.kind === 'edit_personal' && change.personalId === refused.id) kept = { ...kept, local: change.local, body: { ...kept.body, ...change.body } };
        const deleted = rest.some((change) => change.kind === 'delete_personal' && change.personalId === refused.id);
        return { changes: rest.filter((change) => !((change.kind === 'edit_personal' || change.kind === 'delete_personal') && change.personalId === refused.id)), kept: deleted ? null : kept };
    }
    return { changes: rest, kept: refused };
}

const toSyncSettlement = (settlement: ServerSettlement) => ({
    id: settlement.id,
    fromId: settlement.fromId,
    toId: settlement.toId,
    amount: settlement.amount,
    status: settlement.status,
    method: settlement.method,
    note: settlement.note,
    createdAt: settlement.createdAt,
});

const inGroup = (groupId: string, change: (group: SyncGroup) => SyncGroup) => (groups: SyncGroup[]) => groups.map((group) => (group.id === groupId ? change(group) : group));

/** Sends one change; what the server answered goes straight into the groups kept, so nothing flickers before the next sync. */
export async function send(api: Api, change: Change): Promise<Sent> {
    try {
        switch (change.kind) {
            case 'expense': {
                const { expense } = await api.saveExpense(change.body);
                const item = { id: expense.id, title: expense.title, category: expense.category, amount: expense.amount, payerId: expense.payerId, payers: expense.payers, splitType: expense.splitType, splits: expense.splits, receiptUrl: null, createdAt: expense.createdAt, updatedAt: expense.updatedAt };
                return { outcome: 'saved', as: { id: expense.id, updatedAt: expense.updatedAt }, patch: inGroup(change.body.groupId, (group) => ({ ...group, expenses: [...group.expenses.filter((e) => e.id !== item.id), item] })) };
            }
            case 'edit_expense': {
                let expense: Awaited<ReturnType<Api['editExpense']>>['expense'];
                try {
                    ({ expense } = await api.editExpense(change.expenseId, change.body));
                } catch (error) {
                    // It is already as you asked: this edit landed before, and its answer was lost.
                    if (error instanceof ApiError && error.code === 'nothing_to_change') return { outcome: 'saved', patch: (groups) => groups };
                    throw error;
                }
                const item = { title: expense.title, category: expense.category, amount: expense.amount, payerId: expense.payerId, payers: expense.payers, splitType: expense.splitType, splits: expense.splits, updatedAt: expense.updatedAt };
                return { outcome: 'saved', as: { id: expense.id, updatedAt: expense.updatedAt }, patch: inGroup(change.groupId, (group) => ({ ...group, expenses: group.expenses.map((e) => (e.id === expense.id ? { ...e, ...item } : e)) })) };
            }
            case 'delete_expense': {
                try {
                    await api.deleteExpense(change.expenseId);
                } catch (error) {
                    // Already gone (deleted on the website, or this delete went through before): done either way.
                    if (!saysGone(error)) throw error;
                }
                return { outcome: 'saved', patch: inGroup(change.groupId, (group) => ({ ...group, expenses: group.expenses.filter((e) => e.id !== change.expenseId) })) };
            }
            case 'payment': {
                const { settlement } = await api.askSettlement({ ...change.body, clientId: change.id });
                // Asked again after a retry, the server hands back the same payment: each step is taken once.
                // (Cancelled: they have already said it never came.)
                const done = settlement.status === 'completed' || settlement.status === 'cancelled' || (!change.received && settlement.status === 'paid_pending');
                const moved = done ? { settlement } : await api.moveSettlement(settlement.id, change.received ? { action: 'accept_cash' } : { action: 'mark_paid', cash: change.cash });
                const item = toSyncSettlement(moved.settlement);
                return { outcome: 'saved', patch: inGroup(change.body.groupId, (group) => ({ ...group, settlements: [item, ...group.settlements.filter((s) => s.id !== item.id)] })) };
            }
            case 'move': {
                const moved = (to: Partial<ReturnType<typeof toSyncSettlement>>): Sent => ({
                    outcome: 'saved',
                    patch: inGroup(change.groupId, (group) => ({ ...group, settlements: group.settlements.map((s) => (s.id === change.settlementId ? { ...s, ...to } : s)) })),
                });
                try {
                    return moved(toSyncSettlement((await api.moveSettlement(change.settlementId, { action: change.action })).settlement));
                } catch (error) {
                    // It is where this answer would take it: this went through before, or you answered on the website.
                    if (error instanceof ApiError && error.code === 'already') return moved({ status: RECEIVER_MOVES[change.action] });
                    throw error;
                }
            }
            case 'message': {
                const { message } = await api.sendMessage(change.groupId, { ...change.body, clientId: change.id });
                return { outcome: 'saved', patch: (groups) => groups, message };
            }
            case 'personal': {
                const { expense } = await api.savePersonal(change.body);
                return { outcome: 'saved', as: { id: expense.id }, patch: (groups) => groups, personal: (list) => [expense, ...list.filter((item) => item.id !== expense.id)] };
            }
            case 'edit_personal': {
                const { expense } = await api.editPersonal(change.personalId, change.body);
                return { outcome: 'saved', patch: (groups) => groups, personal: (list) => list.map((item) => (item.id === expense.id ? expense : item)) };
            }
            case 'delete_personal': {
                try {
                    await api.deletePersonal(change.personalId);
                } catch (error) {
                    // Already gone (deleted on the website, or this delete went through before): done either way.
                    if (!saysGone(error)) throw error;
                }
                return { outcome: 'saved', patch: (groups) => groups, personal: (list) => list.filter((item) => item.id !== change.personalId) };
            }
        }
    } catch (error) {
        return failed(error);
    }
}

/** SplitIT itself says it isn't there (a 404 of somebody else's, on the way, says nothing). */
const saysGone = (error: unknown) => error instanceof ApiError && error.kind === 'refused' && error.status === 404;

/** Only SplitIT saying no, and meaning it, refuses a change. Anything else waits for another try. */
export function failed(error: unknown): Exclude<Sent, { outcome: 'saved' }> {
    if (!(error instanceof ApiError)) return { outcome: 'wait', because: 'trouble', why: 'Something went wrong on this phone.' };
    const why = error.message;
    switch (error.kind) {
        case 'offline':
            return { outcome: 'wait', because: error.code === 'not_splitit' ? 'wifi' : 'offline', why };
        case 'timeout':
            return { outcome: 'wait', because: 'slow', why };
        case 'signed_out':
            return { outcome: 'wait', because: 'signed_out', why };
        case 'server':
        case 'bad_answer':
            return { outcome: 'wait', because: 'trouble', why };
        case 'refused':
            // Too many requests, or the group changed at the same moment: the same change again will do.
            if (error.status === 429 || error.code === 'retry') return { outcome: 'wait', because: 'busy', why, retryInMs: error.retryAfterMs ?? BUSY_MS };
            return { outcome: 'refused', why };
    }
}

/** What to call a change in a message to you. */
export function describe(change: Change): string {
    switch (change.kind) {
        case 'expense':
            return `“${change.local.title}”`;
        case 'delete_expense':
            return 'deleting that expense';
        case 'edit_expense':
            return `your change to “${change.local.title}”`;
        case 'payment':
            return change.received ? 'the cash you were paid' : 'your payment';
        case 'move':
            return change.action === 'approve' ? 'confirming that payment' : change.action === 'accept_cash' ? 'the cash you were paid' : change.action === 'send_back' ? 'sending that payment back' : 'saying that payment never came';
        case 'message':
            return 'your message';
        case 'personal':
            return `“${change.local.title}”`;
        case 'edit_personal':
            return `your change to “${change.local.title}”`;
        case 'delete_personal':
            return 'deleting that expense';
    }
}

/** Saved to the phone as JSON; dates come back as dates, and anything unreadable is dropped. */
export function reviveChanges(text: string | null): Change[] {
    let raw: unknown;
    try {
        raw = text ? JSON.parse(text) : null;
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) return [];
    // One at a time: one that can't be read never takes the others with it.
    return raw.flatMap((change: Change): Change[] => {
        if (!change || typeof change !== 'object' || typeof change.id !== 'string') return [];
        if (change.kind === 'delete_expense' || change.kind === 'delete_personal' || (change.kind === 'move' && change.action in RECEIVER_MOVES)) return [change];
        if (!('local' in change) || !change.local || !change.body) return [];
        if (change.kind === 'expense' || change.kind === 'edit_expense') return [{ ...change, local: { ...change.local, createdAt: new Date(change.local.createdAt) } }];
        if (change.kind === 'payment') return [{ ...change, local: { ...change.local, createdAt: new Date(change.local.createdAt) } }];
        if (change.kind === 'message') return [{ ...change, local: { ...change.local, at: new Date(change.local.at) } }];
        if (change.kind === 'personal' || change.kind === 'edit_personal') return [{ ...change, local: { ...change.local, date: new Date(change.local.date) } }];
        return [];
    });
}

/** A chat message from the server, in the app's terms (your own id is ME). */
export function chatMessage(message: ChatMessage, groupId: string, meId: string): Message | null {
    // Expenses and payments already show in the chat from the ledger; only what people wrote is a message.
    if (message.type !== 'text' && message.type !== 'payment_reminder') return null;
    return { id: message.id, groupId, fromId: message.senderId === meId ? ME : message.senderId, text: message.content, at: new Date(message.createdAt) };
}
