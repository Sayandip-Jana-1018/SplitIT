/**
 * Counting good habits (docs/mobile/ROADMAP.md, Phase 7 step 3). Nothing is stored: points and the
 * streak are worked out from the records each time, so they can't drift from them, be counted twice
 * or be farmed. Delete what earned a point and the point was never there.
 *
 * What someone owes is replayed group by group, as it happened. Each expense that leaves them owing
 * opens a debt; paying, or being paid back through a later expense, clears the oldest first. A
 * payment earns only by finishing one of those debts, so splitting a payment into many, or paying
 * what was never owed, earns nothing extra.
 *
 * Days are India's, as whole numbers since 1 January 1970, which keeps every comparison simple.
 */
import type { Habits, Standing } from '@/lib/contract/v1';
import { HABIT_KINDS, HABIT_RULES, OVERDUE_DAYS, QUICK_DAYS, type HabitKind } from '@/lib/habits';
import { istDay as dayOf, istMonthKey, istWeek as weekOf } from '@/lib/indiaTime';
import { levelOf } from '@/lib/progress';
import { countBadges, countQuests } from '@/lib/progressCount';

const DAY_MS = 24 * 60 * 60 * 1000;
const dateKeyOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

export interface HabitGroup {
    id: string;
    name: string;
    emoji: string;
    /** False once it's deleted: its points stay, but there's nothing to open. */
    open: boolean;
}

/** An expense you added yourself, shared with at least one other real person. */
export interface LoggedExpense {
    id: string;
    title: string;
    at: Date;
    /** The day the money went. */
    date: Date;
    receiptUrl: string | null;
    group: HabitGroup;
}

/** Something that moved your balance in a group. */
export type MoneyMove = { id: string; at: Date; group: HabitGroup } & (
    | { kind: 'expense'; /** What you paid less your share: below zero, you owe more. */ change: number }
    | { kind: 'paid'; amount: number; to: { id: string; name: string; placeholder: boolean }; /** Whether they've confirmed it. */ confirmed: boolean }
    | { kind: 'received'; amount: number }
);

export interface HabitFacts {
    /** When your account was made: what came before it was never late. */
    since: Date;
    logged: readonly LoggedExpense[];
    moves: readonly MoneyMove[];
    /** Friends whose first group came through you, by when their account was made. */
    friends: readonly { id: string; name: string; at: Date }[];
}

interface Candidate {
    id: string;
    kind: HabitKind;
    at: Date;
    title: string;
    group: HabitGroup | null;
}

/** A payment that earned, with who it went to. */
interface PaidBack extends Candidate {
    toId: string;
}

interface Debt {
    day: number;
    left: number;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'a friend';
const byTime = (a: { at: Date; id: string }, b: { at: Date; id: string }) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : 1);

/** One group's story: the payments that earned, the weeks anything was overdue, and what's still owed. */
function replay(moves: readonly MoneyMove[], sinceDay: number, today: number, overdueWeeks: Set<number>) {
    const earned: PaidBack[] = [];
    const debts: Debt[] = [];
    let credit = 0;
    /** Owed for another reason: paid back for an expense deleted since. It earns nothing and is never late. */
    let other = 0;

    const markOverdue = (debt: Debt, until: number) => {
        for (let week = weekOf(debt.day + OVERDUE_DAYS + 1); debt.day + OVERDUE_DAYS < until && week <= weekOf(until); week += 1) overdueWeeks.add(week);
    };

    /** Money your way: clears the oldest debts first. Answers the debts it finished. */
    const add = (amount: number, day: number): Debt[] => {
        const finished: Debt[] = [];
        let left = amount;
        while (left > 0 && debts.length > 0) {
            const debt = debts[0];
            const part = Math.min(left, debt.left);
            debt.left -= part;
            left -= part;
            if (debt.left > 0) break;
            debts.shift();
            markOverdue(debt, day);
            finished.push(debt);
        }
        const repaid = Math.min(left, other);
        other -= repaid;
        credit += left - repaid;
        return finished;
    };

    for (const move of [...moves].sort(byTime)) {
        const day = Math.max(dayOf(move.at), sinceDay);
        if (move.kind === 'paid') {
            const finished = add(move.amount, day);
            // A payment to a name nobody has claimed is your own word alone.
            if (finished.length === 0 || !move.confirmed || move.to.placeholder || dayOf(move.at) < sinceDay) continue;
            const quick = day - finished[0].day <= QUICK_DAYS;
            earned.push({
                id: `paid:${move.id}`,
                kind: quick ? 'quick' : 'settled',
                at: move.at,
                title: `Paid ${firstName(move.to.name)} back${quick ? ' within a week' : ''}`,
                group: move.group,
                toId: move.to.id,
            });
            continue;
        }
        const change = move.kind === 'expense' ? move.change : -move.amount;
        if (change >= 0) {
            add(change, day);
            continue;
        }
        const covered = Math.min(credit, -change);
        credit -= covered;
        const owed = -change - covered;
        if (owed === 0) continue;
        if (move.kind === 'expense') debts.push({ day, left: owed });
        else other += owed;
    }
    for (const debt of debts) markOverdue(debt, today);

    const oldest = debts[0];
    return {
        earned,
        owing: oldest ? { amount: debts.reduce((sum, debt) => sum + debt.left, 0), due: oldest.day + OVERDUE_DAYS } : null,
    };
}

/** Within each day's limits, earliest first. */
function withinLimits(candidates: readonly Candidate[]): Candidate[] {
    const counted = new Map<string, number>();
    return [...candidates].sort(byTime).filter((candidate) => {
        const key = `${candidate.kind === 'quick' ? 'settled' : candidate.kind}:${dayOf(candidate.at)}`;
        const before = counted.get(key) ?? 0;
        if (before >= HABIT_RULES[candidate.kind].perDay) return false;
        counted.set(key, before + 1);
        return true;
    });
}

/** Keeps the first of each, by `keyOf`, in the order they happened. */
function firstOfEach<T extends { at: Date; id: string }>(items: readonly T[], keyOf: (item: T) => string): T[] {
    const seen = new Set<string>();
    return [...items].sort(byTime).filter((item) => {
        const key = keyOf(item);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** The streak as it stands, and when it first reached one week, two weeks and so on. */
function streakOf(activeWeeks: ReadonlyMap<number, Date>, overdueWeeks: ReadonlySet<number>, thisWeek: number): { streak: Habits['streak']; reached: Date[] } {
    let weeks = 0;
    const reached: Date[] = [];
    for (const week of [...new Set([...activeWeeks.keys(), ...overdueWeeks])].filter((week) => week <= thisWeek).sort((a, b) => a - b)) {
        const began = activeWeeks.get(week);
        weeks = overdueWeeks.has(week) || !began ? 0 : weeks + 1;
        if (began && weeks > reached.length) reached.push(began);
    }
    const now = overdueWeeks.has(thisWeek) ? 'overdue' : activeWeeks.has(thisWeek) ? 'counts' : 'quiet';
    return { streak: { weeks, best: reached.length, thisWeek: now }, reached };
}

/** Nothing counted, for someone who turned it off. */
export const HABITS_OFF: Habits = {
    on: false,
    points: 0,
    monthPoints: 0,
    streak: { weeks: 0, best: 0, thisWeek: 'quiet' },
    kinds: [],
    owing: [],
    recent: [],
};

/** What the records alone say: everything but what you chose (src/lib/progressChoices.ts). */
export type Counted = Omit<Habits, 'progress'> & { progress: Standing };

/**
 * Points, the streak, what's owed, and where that leaves your level, quests and badges, from the
 * records. `recent` is how many awards to list.
 */
export function countHabits(facts: HabitFacts, now = new Date(), recent = 30): Counted {
    const today = dayOf(now);
    const sinceDay = dayOf(facts.since);

    // ── What you owe, and paying it back ──
    const byGroup = new Map<string, MoneyMove[]>();
    for (const move of facts.moves) {
        const moves = byGroup.get(move.group.id);
        if (moves) moves.push(move);
        else byGroup.set(move.group.id, [move]);
    }
    const overdueWeeks = new Set<number>();
    const paidBack: PaidBack[] = [];
    const owing: Habits['owing'] = [];
    for (const moves of byGroup.values()) {
        const story = replay(moves, sinceDay, today, overdueWeeks);
        paidBack.push(...story.earned);
        const { id, name, emoji } = moves[0].group;
        if (story.owing) owing.push({ group: { id, name, emoji }, amount: story.owing.amount, dueOn: dateKeyOf(story.owing.due), overdue: today > story.owing.due });
    }

    // ── The streak: weeks you shared money in, with nothing overdue ──
    const took = [
        ...facts.logged.map((expense) => expense.at),
        ...facts.moves.filter((move) => move.kind !== 'paid' || move.confirmed).map((move) => move.at),
    ].sort((a, b) => a.getTime() - b.getTime());
    /** Each such week, by the first thing that happened in it. */
    const activeWeeks = new Map<number, Date>();
    for (const at of took) {
        const week = weekOf(dayOf(at));
        if (dayOf(at) >= sinceDay && !activeWeeks.has(week)) activeWeeks.set(week, at);
    }
    const thisWeek = weekOf(today);
    const { streak, reached } = streakOf(activeWeeks, overdueWeeks, thisWeek);

    // ── Points ──
    const onItsDay = facts.logged.filter((expense) => dayOf(expense.at) === dayOf(expense.date));
    const receipts = firstOfEach(facts.logged.filter((expense) => expense.receiptUrl), (expense) => expense.receiptUrl ?? '');
    const earned = withinLimits([
        // The same person twice in a day is one payment made in parts.
        ...firstOfEach(paidBack, (paid) => `${paid.toId}:${dayOf(paid.at)}`),
        ...onItsDay.map((expense): Candidate => ({ id: `expense:${expense.id}`, kind: 'expense', at: expense.at, title: `Added ${expense.title}`, group: expense.group })),
        ...receipts.map((expense): Candidate => ({ id: `receipt:${expense.id}`, kind: 'receipt', at: expense.at, title: `Receipt for ${expense.title}`, group: expense.group })),
        ...facts.friends.map((friend): Candidate => ({ id: `friend:${friend.id}`, kind: 'friend', at: friend.at, title: `${firstName(friend.name)} joined from your invite`, group: null })),
    ]);
    // A quest is finished by what earned, so it comes after, and its own points never finish another.
    const goodWeeks = [...activeWeeks.keys()].filter((week) => week < thisWeek && !overdueWeeks.has(week));
    const quests = countQuests(earned, goodWeeks, facts.since, now);
    const awards = [...earned, ...quests.done.map((quest): Candidate => ({ id: `quest:${quest.id}`, kind: 'quest', at: quest.at, title: `Quest done: ${quest.title}`, group: null }))]
        .sort(byTime)
        .map((award) => ({ ...award, points: HABIT_RULES[award.kind].points }));
    const total = (list: typeof awards) => list.reduce((sum, award) => sum + award.points, 0);
    const month = istMonthKey(now);

    const points = total(awards);

    return {
        on: true,
        points,
        monthPoints: total(awards.filter((award) => istMonthKey(award.at) === month)),
        streak,
        kinds: HABIT_KINDS.map((kind) => {
            const ofKind = awards.filter((award) => award.kind === kind);
            return { kind, times: ofKind.length, points: total(ofKind) };
        }).filter((row) => row.times > 0),
        owing: owing.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || b.amount - a.amount),
        recent: awards
            .reverse()
            .slice(0, recent)
            .map(({ id, kind, points, at, title, group }) => ({ id, kind, points, at: at.toISOString(), title, group })),
        progress: { ...levelOf(points), quests: quests.current, badges: countBadges(earned, reached, quests.done) },
    };
}
