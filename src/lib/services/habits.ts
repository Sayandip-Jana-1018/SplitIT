import type { Prisma } from '@prisma/client';
import type { GroupBadges, Habits, HabitsChange } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { countHabits, HABITS_OFF, type Counted, type HabitFacts, type HabitGroup } from '@/lib/habitCount';
import { paidByPerson } from '@/lib/payers';
import { finishOpen } from '@/lib/progress';
import { choicesOf, type ProgressChoices } from '@/lib/progressChoices';
import { isCompletedSettlementStatus } from '@/lib/settlementStatus';

/**
 * Your progress, for the website (/api/habits) and the phone (/api/v1/habits) alike: gathers the
 * records, and src/lib/habitCount.ts counts them. Only ever your own, for you; the one thing anyone
 * else can see is which badges you have, in your groups, and only if you said so (`groupBadges`).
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

const withChoices = (counted: Counted, { finish, showBadges, seen }: ProgressChoices): Habits => ({ ...counted, progress: { ...counted.progress, finish, showBadges, seen } });

/** Your points, streak, level, quests and badges. Null when the account isn't there. */
export async function habitsOf(userId: string, now = new Date()): Promise<Habits | null> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, progress: true } });
    if (!user) return null;
    const choices = choicesOf(user.progress);
    return choices.off ? HABITS_OFF : withChoices(countHabits(await habitFacts(userId, user.createdAt), now), choices);
}

/**
 * Changes what you chose, and answers how that leaves it: on or off, the finish your coins wear,
 * whether your groups see your badges, and the last level whose turn you've seen. `locked` for a
 * finish your level hasn't opened; one you already wear stays, even if your points go down.
 */
export async function changeHabits(userId: string, change: HabitsChange, now = new Date()): Promise<Habits | 'locked' | null> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, progress: true } });
    if (!user) return null;
    const before = choicesOf(user.progress);
    const next: ProgressChoices = {
        off: change.on === undefined ? before.off : !change.on,
        finish: change.finish ?? before.finish,
        showBadges: change.showBadges ?? before.showBadges,
        seen: before.seen,
    };
    const counted = next.off ? null : countHabits(await habitFacts(userId, user.createdAt), now);
    const level = counted?.progress.level ?? 1;
    if (next.finish !== before.finish && !finishOpen(next.finish, level)) return 'locked';
    if (change.seen !== undefined) next.seen = Math.max(before.seen, Math.min(change.seen, level));

    // Only what changed is written, into whatever is there by now, so two changes at once both stay.
    const patch = JSON.stringify(Object.fromEntries(Object.entries(next).filter(([key, value]) => before[key as keyof ProgressChoices] !== value)));
    await prisma.$executeRaw`
        UPDATE "User"
        SET "progress" = CASE WHEN jsonb_typeof("progress") = 'object' THEN "progress" ELSE '{}'::jsonb END || ${patch}::jsonb
        WHERE "id" = ${userId}`;
    return counted ? withChoices(counted, next) : HABITS_OFF;
}

/**
 * The badges shown in one of your groups: for each member who chose to show theirs, the names of
 * those they've earned, and nothing else about them. Null when the group isn't one of yours.
 */
export async function groupBadges(userId: string, groupId: string, now = new Date()): Promise<GroupBadges | null> {
    const mine = await prisma.groupMember.findFirst({ where: { groupId, userId, group: { deletedAt: null } }, select: { id: true } });
    if (!mine) return null;
    const members = await prisma.groupMember.findMany({
        where: { groupId, user: { placeholder: false, progress: { path: ['showBadges'], equals: true } } },
        select: { user: { select: { id: true, createdAt: true, progress: true } } },
        orderBy: { joinedAt: 'asc' },
    });
    const people: GroupBadges['people'] = [];
    // One at a time: each is a few small reads, and a big group shouldn't take every connection.
    for (const { user } of members) {
        if (choicesOf(user.progress).off) continue;
        const { badges } = countHabits(await habitFacts(user.id, user.createdAt), now, 0).progress;
        const earned = badges.filter((badge) => badge.earnedAt).map(({ id, name }) => ({ id, name }));
        if (earned.length > 0) people.push({ userId: user.id, badges: earned });
    }
    return { people };
}
