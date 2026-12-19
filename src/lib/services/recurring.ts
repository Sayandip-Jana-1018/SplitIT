import { Prisma } from '@prisma/client';
import type { NewPersonalExpense, NewRecurring, PersonalExpense, Recurring, RecurringEdit, RecurringList, RepeatSuggestion } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { resolveSplits, SPLIT_TYPES, type SplitType } from '@/lib/expenseSplits';
import { istDateKey } from '@/lib/indiaTime';
import { logger } from '@/lib/logger';
import { pushToPhones } from '@/lib/notifications';
import { checkPayers, type PayerPart } from '@/lib/payers';
import { daysBetween, findRepeating, isDateKey, isRepeat, occurrence, sameName, scaleParts, type Part, type PastExpense, type Repeat } from '@/lib/recurring';
import { createExpense } from '@/lib/services/expenses';
import { addPersonal } from '@/lib/services/personal';
import { formatCurrency } from '@/lib/utils';

/**
 * Recurring expenses (docs/mobile/ROADMAP.md, Phase 6 step 4): rent, Wi-Fi and
 * subscriptions, added on their day as ordinary expenses, by the person who
 * set them up, through the same services as one typed by hand
 * (createExpense, addPersonal). The website (/api/recurring) and the phone
 * (/api/v1/recurring) both call this.
 *
 * When they are added: every morning by Vercel's cron (/api/cron/recurring,
 * 06:00 in India), and whenever someone they concern opens their list or the
 * phone syncs, so a missed run never leaves rent out.
 *
 * Safe to run twice at once: each time a repeat is added has its own key
 * (rule, day), so a second run finds the expense the first one added, and a
 * repeat moves on only from the count it was read at.
 */

export type RecurringOutcome<T> = { ok: true; value: T } | { ok: false; status: number; error: string; code: string };

/** How a group's expense is paid and shared, kept as it was saved. */
interface Plan {
    payerId?: string;
    payers?: PayerPart[];
    splitType: SplitType;
    splitAmong?: string[];
    splits?: Part[];
}

/** At most this many missed days caught up for one repeat in one run (a year of months). */
const CATCH_UP = 12;
/** At most this many repeats handled in one run; the rest wait for the next. */
const BATCH = 200;
/** A new repeat can start at most a month back (the missed ones are added) or a year ahead. */
const MAX_BACK_DAYS = 31;
const MAX_AHEAD_DAYS = 366;
/** How far back suggestions look. */
const HISTORY_DAYS = 400;
const SUGGESTIONS = 5;

const INCLUDE = {
    user: { select: { id: true, name: true } },
    group: { select: { id: true, name: true, ownerId: true, deletedAt: true } },
} as const;
type Row = Prisma.RecurringExpenseGetPayload<{ include: typeof INCLUDE }>;

const NOT_FOUND = { ok: false, status: 404, error: 'That repeat isn’t here, or isn’t yours to change.', code: 'not_found' } as const;

function planOf(value: Prisma.JsonValue | null): Plan | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const plan = value as Record<string, unknown>;
    const splitType = typeof plan.splitType === 'string' && (SPLIT_TYPES as readonly string[]).includes(plan.splitType) ? plan.splitType as SplitType : 'equal';
    const parts = (list: unknown): Part[] | undefined =>
        Array.isArray(list) ? list.filter((p): p is Part => !!p && typeof p.userId === 'string' && Number.isInteger(p.amount)) : undefined;
    return {
        payerId: typeof plan.payerId === 'string' ? plan.payerId : undefined,
        payers: parts(plan.payers),
        splitType,
        splitAmong: Array.isArray(plan.splitAmong) ? plan.splitAmong.filter((id): id is string => typeof id === 'string') : undefined,
        splits: parts(plan.splits),
    };
}

/** Only what's set, so nothing undefined is stored. */
function planJson(plan: Plan | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
    if (!plan) return Prisma.DbNull;
    const json: Record<string, Prisma.InputJsonValue> = { splitType: plan.splitType };
    if (plan.payerId) json.payerId = plan.payerId;
    if (plan.payers && plan.payers.length > 1) json.payers = plan.payers.map(({ userId, amount }) => ({ userId, amount }));
    if (plan.splitAmong && plan.splitAmong.length > 0) json.splitAmong = plan.splitAmong;
    if (plan.splits && plan.splits.length > 0 && plan.splitType !== 'equal') json.splits = plan.splits.map(({ userId, amount }) => ({ userId, amount }));
    return json;
}

/** The plan for a new amount: the payers' parts and fixed shares keep their proportions. */
function resized(plan: Plan | null, amount: number): Plan | null {
    if (!plan) return null;
    return {
        ...plan,
        payers: plan.payers && plan.payers.length > 1 ? scaleParts(plan.payers, amount) : plan.payers,
        splits: plan.splits && plan.splitType !== 'equal' ? scaleParts(plan.splits, amount) : plan.splits,
    };
}

function shape(row: Row, userId: string): Recurring {
    return {
        id: row.id,
        groupId: row.groupId,
        groupName: row.group?.name ?? null,
        title: row.title,
        amount: row.amount,
        category: row.category,
        every: isRepeat(row.every) ? row.every : 'month',
        startsOn: row.startsOn,
        nextOn: row.nextOn,
        count: row.count,
        paused: row.pausedAt !== null,
        pausedReason: row.pausedReason,
        createdBy: { id: row.user.id, name: row.user.name },
        canChange: row.userId === userId || row.group?.ownerId === userId,
    };
}

/** Repeats you can see: yours, and those in groups you're in. */
const visibleTo = (userId: string): Prisma.RecurringExpenseWhereInput => ({
    OR: [
        { userId, OR: [{ groupId: null }, { group: { deletedAt: null } }] },
        { group: { deletedAt: null, members: { some: { userId } } } },
    ],
});

/** Repeats you can change: you set it up, or you own its group. */
const changeableBy = (userId: string): Prisma.RecurringExpenseWhereInput => ({
    OR: [{ userId }, { group: { ownerId: userId, deletedAt: null } }],
});

/** Noon in India on that day: when a repeat added for a day already gone is dated. */
function middayOf(day: string): Date {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 6, 30));
}

// ── Starting one ─────────────────────────────────────────────

interface RepeatStart {
    groupId: string | null;
    title: string;
    amount: number;
    category: string;
    every: Repeat;
    plan: Plan | null;
    /** The day of the expense just saved, which is the first time (India date). */
    firstOn: string;
    /** The key of the expense just saved: a repeated save starts no second repeat. */
    key: string;
}

/**
 * Starts repeating an expense just saved (the composer's "Repeat"): it was the
 * first time, so the next is one repeat after its day. Never fails the save it
 * rides on: a problem is logged and the expense stands alone.
 */
async function startRepeat(userId: string, start: RepeatStart): Promise<string | null> {
    const idempotencyKey = `${userId}:repeat:${start.key}`;
    try {
        const existing = await prisma.recurringExpense.findUnique({ where: { idempotencyKey }, select: { id: true } });
        if (existing) return existing.id;
        const row = await prisma.recurringExpense.create({
            data: {
                userId,
                groupId: start.groupId,
                title: start.title,
                amount: start.amount,
                category: start.category,
                plan: planJson(start.plan),
                every: start.every,
                startsOn: start.firstOn,
                count: 1,
                nextOn: occurrence(start.firstOn, start.every, 1),
                idempotencyKey,
            },
            select: { id: true },
        });
        return row.id;
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const winner = await prisma.recurringExpense.findUnique({ where: { idempotencyKey }, select: { id: true } });
            return winner?.id ?? null;
        }
        logger.error('Could not start a repeat', { err: error });
        return null;
    }
}

/** The plan a group expense was saved with, as a repeat keeps it. */
export function planFromExpense(input: { payerId?: string; payers?: PayerPart[]; splitType: SplitType; splitAmong?: string[]; splits?: Part[] }): Plan {
    return { payerId: input.payerId, payers: input.payers, splitType: input.splitType, splitAmong: input.splitAmong, splits: input.splits };
}

/** After a personal expense is saved with "Repeat": it comes round again from its own day. */
export async function repeatPersonal(userId: string, input: NewPersonalExpense, saved: PersonalExpense): Promise<void> {
    if (!input.repeat) return;
    await startRepeat(userId, {
        groupId: null,
        title: saved.title,
        amount: saved.amount,
        category: saved.category,
        every: input.repeat,
        plan: null,
        firstOn: istDateKey(new Date(saved.date)),
        key: saved.id,
    });
}

/** After a group expense is saved with "Repeat": it comes round again, paid and shared the same way. */
export async function repeatGroupExpense(
    userId: string,
    every: Repeat | undefined,
    saved: { id: string; title: string; amount: number; category: string; date: Date; tripId: string },
    plan: Plan,
): Promise<void> {
    if (!every) return;
    const trip = await prisma.trip.findUnique({ where: { id: saved.tripId }, select: { groupId: true } });
    if (!trip) return;
    await startRepeat(userId, {
        groupId: trip.groupId,
        title: saved.title,
        amount: saved.amount,
        category: saved.category,
        every,
        plan,
        firstOn: istDateKey(saved.date),
        key: saved.id,
    });
}

/** A new repeat on its own (a suggestion taken up): the first is added on `startsOn`. */
export async function createRecurring(userId: string, input: NewRecurring, now = new Date()): Promise<RecurringOutcome<{ rule: Recurring; replayed: boolean }>> {
    const today = istDateKey(now);
    if (!isDateKey(input.startsOn)) return { ok: false, status: 400, error: 'Pick a day', code: 'bad_date' };
    const offset = daysBetween(today, input.startsOn);
    if (offset < -MAX_BACK_DAYS || offset > MAX_AHEAD_DAYS) {
        return { ok: false, status: 400, error: 'Pick a day within the last month or the coming year', code: 'bad_date' };
    }
    const idempotencyKey = `${userId}:${input.clientId}`;
    const before = await prisma.recurringExpense.findUnique({ where: { idempotencyKey }, include: INCLUDE });
    if (before && before.userId === userId) return { ok: true, value: { rule: shape(before, userId), replayed: true } };

    const groupId = input.groupId || null;
    if (groupId) {
        const group = await prisma.group.findFirst({ where: { id: groupId, deletedAt: null, members: { some: { userId } } }, select: { id: true } });
        if (!group) return { ok: false, status: 404, error: 'That group isn’t here.', code: 'not_found' };
    }
    let row: Row;
    try {
        row = await prisma.recurringExpense.create({
            data: {
                userId,
                groupId,
                title: input.title,
                amount: input.amount,
                category: input.category,
                plan: Prisma.DbNull,
                every: input.every,
                startsOn: input.startsOn,
                count: 0,
                nextOn: input.startsOn,
                idempotencyKey,
            },
            include: INCLUDE,
        });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const winner = await prisma.recurringExpense.findUnique({ where: { idempotencyKey }, include: INCLUDE });
            if (winner && winner.userId === userId) return { ok: true, value: { rule: shape(winner, userId), replayed: true } };
        }
        throw error;
    }
    // Due today or earlier: added now rather than tomorrow morning.
    if (row.nextOn <= today) {
        await runRule(row, today, now);
        row = (await prisma.recurringExpense.findUnique({ where: { id: row.id }, include: INCLUDE })) ?? row;
    }
    return { ok: true, value: { rule: shape(row, userId), replayed: false } };
}

// ── Changing one ─────────────────────────────────────────────

export async function editRecurring(userId: string, id: string, edit: RecurringEdit, now = new Date()): Promise<RecurringOutcome<{ rule: Recurring }>> {
    const row = await prisma.recurringExpense.findFirst({ where: { id, ...changeableBy(userId) }, include: INCLUDE });
    if (!row) return NOT_FOUND;
    const data: Prisma.RecurringExpenseUpdateInput = {};
    if (edit.title !== undefined) data.title = edit.title;
    if (edit.category !== undefined) data.category = edit.category;
    let plan = planOf(row.plan);
    if (edit.amount !== undefined && edit.amount !== row.amount) {
        data.amount = edit.amount;
        plan = resized(plan, edit.amount);
        data.plan = planJson(plan);
    }
    if (edit.paused === true && row.pausedAt === null) {
        data.pausedAt = now;
        data.pausedReason = null;
    }
    if (edit.paused === false && row.pausedAt !== null) {
        data.pausedAt = null;
        data.pausedReason = null;
        // The days missed while it was paused are skipped, not added all at once.
        const today = istDateKey(now);
        let count = row.count;
        while (occurrence(row.startsOn, row.every as Repeat, count) < today) count++;
        data.count = count;
        data.nextOn = occurrence(row.startsOn, row.every as Repeat, count);
        // Stopped because someone in it left: it starts again shared equally by everyone now in the group.
        if (row.pausedReason && row.groupId) {
            plan = null;
            data.plan = Prisma.DbNull;
        }
    }
    const updated = await prisma.recurringExpense.update({ where: { id }, data, include: INCLUDE });
    return { ok: true, value: { rule: shape(updated, userId) } };
}

export async function deleteRecurring(userId: string, id: string): Promise<RecurringOutcome<{ id: string }>> {
    const row = await prisma.recurringExpense.findFirst({ where: { id, ...changeableBy(userId) }, select: { id: true } });
    if (!row) return NOT_FOUND;
    await prisma.recurringExpense.delete({ where: { id } });
    return { ok: true, value: { id } };
}

// ── Adding them on their day ─────────────────────────────────

type Added = { ok: true } | { ok: false; reason: string };

/** Adds the expense for one day of a repeat, as the person who set it up. */
async function addOnce(row: Row, day: string, today: string, now: Date): Promise<Added> {
    const date = day === today ? now : middayOf(day);
    const key = `${row.userId}:recurring:${row.id}:${day}`;
    if (!row.groupId) {
        const outcome = await addPersonal(row.userId, {
            clientId: `recurring-${row.id}-${day}`,
            title: row.title,
            amount: row.amount,
            category: row.category,
            date: date.toISOString(),
        });
        return outcome.ok ? { ok: true } : { ok: false, reason: outcome.error };
    }
    const group = await prisma.group.findFirst({
        where: { id: row.groupId, deletedAt: null },
        select: { id: true, members: { select: { userId: true, user: { select: { name: true } } } } },
    });
    if (!group) return { ok: false, reason: 'The group was deleted.' };
    const memberIds = group.members.map((member) => member.userId);
    if (!memberIds.includes(row.userId)) return { ok: false, reason: `${row.user.name ?? 'The person who set it up'} left the group.` };
    const plan = planOf(row.plan) ?? { splitType: 'equal' as const };

    // Someone in it left: say who, rather than a rule's wording.
    const named = [plan.payerId, ...(plan.payers ?? []).map((p) => p.userId), ...(plan.splitAmong ?? []), ...(plan.splits ?? []).map((s) => s.userId)];
    const gone = named.find((userId) => userId && !memberIds.includes(userId));
    if (gone) return { ok: false, reason: 'Someone in it left the group. Resume it to share it equally among everyone now in the group.' };
    if (plan.payers && plan.payers.length > 1 && checkPayers(row.amount, plan.payers, memberIds)) {
        return { ok: false, reason: 'Who paid no longer adds up. Resume it to share it equally among everyone now in the group.' };
    }
    const shares = resolveSplits({ amount: row.amount, splitType: plan.splitType, splitAmong: plan.splitAmong, splits: plan.splits }, memberIds);
    if (!shares.ok) return { ok: false, reason: `${shares.error}. Resume it to share it equally among everyone now in the group.` };

    const trip = await prisma.trip.findFirst({ where: { groupId: group.id }, orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }], select: { id: true } });
    if (!trip) return { ok: false, reason: 'The group has no trip to add it to.' };
    const outcome = await createExpense(
        { id: row.userId, name: row.user.name },
        {
            tripId: trip.id,
            title: row.title,
            amount: row.amount,
            category: row.category,
            method: 'cash',
            payerId: plan.payerId,
            payers: plan.payers,
            splitType: plan.splitType,
            splitAmong: plan.splitAmong,
            splits: plan.splits,
            date,
        },
        key,
    );
    return outcome.ok ? { ok: true } : { ok: false, reason: outcome.error };
}

async function tell(userId: string, row: Row, title: string, body: string, type: string) {
    try {
        const notification = { userId, type, title, body, link: '/recurring' };
        await prisma.notification.create({ data: notification });
        pushToPhones([notification]);
    } catch (error) {
        logger.warn('Could not tell someone about a repeat', { err: error, rule: row.id });
    }
}

/** Adds every day of one repeat that's due by today, then moves it on. Returns how many were added. */
async function runRule(row: Row, today: string, now: Date): Promise<number> {
    if (!isRepeat(row.every)) return 0;
    let count = row.count;
    let added = 0;
    for (let round = 0; round < CATCH_UP; round++) {
        const day = occurrence(row.startsOn, row.every, count);
        if (day > today) break;
        const outcome = await addOnce(row, day, today, now);
        if (!outcome.ok) {
            await prisma.recurringExpense.updateMany({ where: { id: row.id, pausedAt: null }, data: { pausedAt: now, pausedReason: outcome.reason.slice(0, 300) } });
            await tell(row.userId, row, `⏸ ${row.title} stopped repeating`, outcome.reason, 'recurring_paused');
            break;
        }
        // Moves on only from the count it was read at: of two runs at once, one moves it.
        const moved = await prisma.recurringExpense.updateMany({
            where: { id: row.id, count },
            data: { count: count + 1, nextOn: occurrence(row.startsOn, row.every, count + 1) },
        });
        if (moved.count === 0) break;
        count++;
        added++;
    }
    // A long gap beyond the catch-up: the rest is skipped, and the next is the coming one.
    if (added === CATCH_UP) {
        let next = count;
        while (occurrence(row.startsOn, row.every, next) <= today) next++;
        if (next !== count) {
            await prisma.recurringExpense.updateMany({ where: { id: row.id, count }, data: { count: next, nextOn: occurrence(row.startsOn, row.every, next) } });
        }
    }
    if (added > 0) {
        const where = row.group ? ` in ${row.group.name}` : '';
        const times = added === 1 ? '' : ` (${added} times, for the days missed)`;
        await tell(row.userId, row, `🔁 ${row.title} added`, `${formatCurrency(row.amount)}${where}, as it is ${row.every === 'week' ? 'every week' : row.every === 'month' ? 'every month' : 'every year'}${times}.`, 'recurring_added');
    }
    return added;
}

/**
 * Adds every repeat due by today: all of them (the cron), or only those that
 * concern one person (their list, their phone's sync). Never throws.
 */
export async function addDue(now = new Date(), scope?: { userId: string }): Promise<{ added: number; rules: number }> {
    const today = istDateKey(now);
    try {
        const rows = await prisma.recurringExpense.findMany({
            // Only for accounts that are still there: one deleted before deletion took its repeats along kept them.
            where: { nextOn: { lte: today }, pausedAt: null, user: { email: { not: null } }, ...(scope ? visibleTo(scope.userId) : {}) },
            include: INCLUDE,
            orderBy: { nextOn: 'asc' },
            take: BATCH,
        });
        let added = 0;
        for (const row of rows) {
            try {
                added += await runRule(row, today, now);
            } catch (error) {
                logger.error('A repeat could not be added', { err: error, rule: row.id });
            }
        }
        return { added, rules: rows.length };
    } catch (error) {
        logger.error('Adding recurring expenses failed', { err: error });
        return { added: 0, rules: 0 };
    }
}

// ── Listing them ─────────────────────────────────────────────

/** What looks like it repeats in your own spending: personal, and group expenses you paid. */
async function suggestionsFor(userId: string, rules: Recurring[], now: Date): Promise<RepeatSuggestion[]> {
    const since = new Date(now.getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
    const [personal, paid] = await Promise.all([
        prisma.personalExpense.findMany({ where: { userId, date: { gte: since } }, select: { title: true, amount: true, date: true, category: true }, take: 2000 }),
        prisma.transaction.findMany({
            where: { payerId: userId, deletedAt: null, date: { gte: since }, trip: { group: { deletedAt: null, members: { some: { userId } } } } },
            select: { title: true, amount: true, date: true, category: true, trip: { select: { group: { select: { id: true, name: true } } } } },
            take: 2000,
        }),
    ]);
    const groupNames = new Map<string, string>();
    const history: PastExpense[] = [
        ...personal.map((row) => ({ title: row.title, amount: row.amount, date: istDateKey(row.date), groupId: null, category: row.category })),
        ...paid.map((row) => {
            groupNames.set(row.trip.group.id, row.trip.group.name);
            return { title: row.title, amount: row.amount, date: istDateKey(row.date), groupId: row.trip.group.id, category: row.category };
        }),
    ];
    const covered = new Set(rules.map((rule) => `${rule.groupId ?? ''}\u0000${sameName(rule.title)}`));
    return findRepeating(history, istDateKey(now), ({ name, groupId }) => covered.has(`${groupId ?? ''}\u0000${name}`))
        .slice(0, SUGGESTIONS)
        .map((found) => ({ ...found, groupName: found.groupId ? groupNames.get(found.groupId) ?? null : null }));
}

/** Your repeats and those in your groups (anything due added first), and what looks like it repeats. */
export async function listRecurring(userId: string, now = new Date()): Promise<RecurringList> {
    await addDue(now, { userId });
    const rows = await prisma.recurringExpense.findMany({ where: visibleTo(userId), include: INCLUDE, orderBy: [{ nextOn: 'asc' }, { createdAt: 'asc' }] });
    const rules = rows.map((row) => shape(row, userId));
    let suggestions: RepeatSuggestion[] = [];
    try {
        suggestions = await suggestionsFor(userId, rules, now);
    } catch (error) {
        logger.warn('Repeat suggestions failed', { err: error });
    }
    return { rules, suggestions };
}
