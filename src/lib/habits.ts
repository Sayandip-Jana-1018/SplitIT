/**
 * Good habits (docs/mobile/ROADMAP.md, Phase 7 step 3): what earns points, how many, and the words
 * for it, for the website and the phone alike. How they are counted is in src/lib/habitCount.ts.
 *
 * Points go only to what helps everyone in a group: settling up, settling quickly, adding an expense
 * on its day, its receipt, and a friend joining. Nothing here compares people or says who owes.
 */
import type { HabitAward, HabitOwing, Habits } from '@/lib/contract/v1';
import { istDateKey } from '@/lib/indiaTime';

export const HABIT_KINDS = ['quick', 'settled', 'friend', 'quest', 'receipt', 'expense'] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];

interface HabitRule {
    points: number;
    /** The most that count in one day (India's). Paying back quickly and later share one limit. */
    perDay: number;
    /** What earns it, as the rules list says it. */
    label: string;
}

export const HABIT_RULES: Record<HabitKind, HabitRule> = {
    quick: { points: 15, perDay: 3, label: 'Paying back within a week' },
    settled: { points: 10, perDay: 3, label: 'Paying back later' },
    friend: { points: 20, perDay: 5, label: 'A friend joining by your invite' },
    quest: { points: 10, perDay: 3, label: 'Finishing a monthly quest' },
    receipt: { points: 3, perDay: 3, label: 'Adding a receipt' },
    expense: { points: 2, perDay: 3, label: 'Adding an expense on its day' },
};

/** Paid back this many days after the expense, or sooner, is quick. */
export const QUICK_DAYS = 7;
/** What you owe is overdue after this many days. */
export const OVERDUE_DAYS = 14;

/** How it all works, in a few short lines under the rules. */
export const HABIT_NOTES = [
    'Delete an expense or a receipt and its points go too. Each kind has a daily limit.',
    'Paying back counts from the day you paid, once your friend confirms it.',
    'Expenses count when they’re shared with someone on SplitIT.',
    `A week counts when you shared money and nothing you owed was over ${OVERDUE_DAYS} days old. Quiet weeks never break it.`,
] as const;

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** "+15", for the end of a row. */
export const plusPoints = (points: number) => `+${points}`;

/** "3 weeks in a row", "Best so far: 5 weeks", "No streak yet". */
export function streakTitle(streak: Habits['streak']): string {
    if (streak.weeks > 0) return `${plural(streak.weeks, 'week')} in a row`;
    return streak.best > 0 ? `Best so far: ${plural(streak.best, 'week')}` : 'No streak yet';
}

/** Where this week stands, in one line. */
export function streakLine(streak: Habits['streak']): string {
    if (streak.thisWeek === 'overdue') return 'Settle what’s overdue and the next week can count.';
    if (streak.thisWeek === 'counts') return 'This week counts: nothing overdue.';
    return streak.weeks > 0 ? 'Quiet so far this week. That doesn’t break it.' : 'One starts with a week of sharing and nothing overdue.';
}

/** "18 Dec" from "2026-12-18". */
function shortDay(dateKey: string): string {
    return new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "Goa · 12 Dec", under what earned the points. */
export function awardLine(award: Pick<HabitAward, 'at' | 'group'>): string {
    const day = shortDay(istDateKey(new Date(award.at)));
    return award.group ? `${award.group.name} · ${day}` : day;
}

/** "Pay by 18 Dec", "Was due 3 Dec". */
export function dueLine(owing: Pick<HabitOwing, 'dueOn' | 'overdue'>): string {
    return owing.overdue ? `Was due ${shortDay(owing.dueOn)}` : `Pay by ${shortDay(owing.dueOn)}`;
}
