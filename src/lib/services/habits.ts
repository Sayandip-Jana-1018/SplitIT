import type { Prisma } from '@prisma/client';
import type { Habits } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { countHabits, HABITS_OFF, type HabitFacts, type HabitGroup } from '@/lib/habitCount';
import { paidByPerson } from '@/lib/payers';
import { isCompletedSettlementStatus } from '@/lib/settlementStatus';

/**
 * Your good habits, for the website (/api/habits) and the phone (/api/v1/habits) alike: gathers the
 * records, and src/lib/habitCount.ts counts them. Only ever your own, for you.
 */

const GROUP = { select: { id: true, name: true, emoji: true, createdAt: true, deletedAt: true } } as const;
type GroupRow = Prisma.GroupGetPayload<typeof GROUP>;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A group that lasted this long was a real one: tidying it away later keeps what it earned. */
const REAL_GROUP_MS = 7 * DAY_MS;

/**
 * Whether an expense still stands: not deleted, or deleted only by tidying away its whole group once
 * everyone was square. One deleted on its own never counts, nor does a group made and deleted within
 * the week, so adding and deleting earns nothing either way.
 */
function stands(deletedAt: Date | null, group: GroupRow): boolean {
    if (!deletedAt) return true;
    if (!group.deletedAt || deletedAt < group.deletedAt) return false;
    return group.deletedAt.getTime() - group.createdAt.getTime() >= REAL_GROUP_MS;
}

const placeOf = (group: GroupRow): HabitGroup => ({ id: group.id, name: group.name, emoji: group.emoji, open: !group.deletedAt });

/** Live, or perhaps deleted with its group: `stands` decides which. */
const MAY_STAND: Prisma.TransactionWhereInput = { OR: [{ deletedAt: null }, { trip: { group: { deletedAt: { not: null } } } }] };

async function habitFacts(userId: string, since: Date): Promise<HabitFacts> {
    const someoneElse: Prisma.UserWhereInput = { id: { not: userId }, placeholder: false };
    const [logged, shared, payments, friends] = await Promise.all([
        // Added by you, with another real person in it; not the ones a repeat added by itself.
        prisma.transaction.findMany({
            where: {
                createdById: userId,
                AND: [
                    MAY_STAND,
                    { OR: [{ idempotencyKey: null }, { idempotencyKey: { not: { startsWith: `${userId}:recurring:` } } }] },
                    { OR: [{ splits: { some: { user: someoneElse } } }, { payer: someoneElse }, { payers: { some: { user: someoneElse } } }] },
                ],
            },
            select: { id: true, title: true, date: true, createdAt: true, deletedAt: true, receiptUrl: true, trip: { select: { group: GROUP } } },
        }),
        // Every expense you're part of: your own parts of it are all that's read.
        prisma.transaction.findMany({
            where: { AND: [MAY_STAND, { OR: [{ payerId: userId }, { payers: { some: { userId } } }, { splits: { some: { userId } } }] }] },
            select: {
                id: true,
                amount: true,
                payerId: true,
                createdAt: true,
                deletedAt: true,
                payers: { select: { userId: true, amount: true } },
                splits: { where: { userId }, select: { amount: true } },
                trip: { select: { group: GROUP } },
            },
        }),
        prisma.settlement.findMany({
            where: {
                deletedAt: null,
                OR: [
                    { fromId: userId, status: { in: ['paid_pending', 'confirmed', 'completed'] } },
                    { toId: userId, status: { in: ['confirmed', 'completed'] } },
                ],
            },
            select: {
                id: true,
                fromId: true,
                amount: true,
                status: true,
                paidAt: true,
                updatedAt: true,
                to: { select: { id: true, name: true, placeholder: true } },
                trip: { select: { group: GROUP } },
            },
        }),
        prisma.user.findMany({ where: { invitedById: userId, placeholder: false }, select: { id: true, name: true, createdAt: true } }),
    ]);

    return {
        since,
        logged: logged
            .filter((row) => stands(row.deletedAt, row.trip.group))
            .map((row) => ({ id: row.id, title: row.title, at: row.createdAt, date: row.date, receiptUrl: row.receiptUrl, group: placeOf(row.trip.group) })),
        moves: [
            ...shared
                .filter((row) => stands(row.deletedAt, row.trip.group))
                .map((row) => ({
                    id: row.id,
                    kind: 'expense' as const,
                    at: row.createdAt,
                    group: placeOf(row.trip.group),
                    change: paidByPerson(row, userId) - row.splits.reduce((sum, split) => sum + split.amount, 0),
                })),
            ...payments.map((row) => {
                const move = { id: row.id, at: row.paidAt ?? row.updatedAt, group: placeOf(row.trip.group), amount: row.amount };
                return row.fromId === userId
                    ? { ...move, kind: 'paid' as const, to: { id: row.to.id, name: row.to.name ?? '', placeholder: row.to.placeholder }, confirmed: isCompletedSettlementStatus(row.status) }
                    : { ...move, kind: 'received' as const };
            }),
        ],
        friends: friends.map((friend) => ({ id: friend.id, name: friend.name ?? '', at: friend.createdAt })),
    };
}

type Progress = Record<string, Prisma.JsonValue | undefined> & { off?: boolean };

/** What's kept in User.progress, whatever shape an older version left it in. */
function readProgress(value: Prisma.JsonValue): Progress {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Progress) : {};
}

/** Your points, streak and what earned them. Null when the account isn't there. */
export async function habitsOf(userId: string, now = new Date()): Promise<Habits | null> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, progress: true } });
    if (!user) return null;
    if (readProgress(user.progress).off) return HABITS_OFF;
    return countHabits(await habitFacts(userId, user.createdAt), now);
}

/** Turns the counting on or off for yourself, and answers how that leaves it. */
export async function setHabits(userId: string, on: boolean, now = new Date()): Promise<Habits | null> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { progress: true } });
    if (!user) return null;
    await prisma.user.update({ where: { id: userId }, data: { progress: { ...readProgress(user.progress), off: !on } as Prisma.InputJsonObject } });
    return habitsOf(userId, now);
}
