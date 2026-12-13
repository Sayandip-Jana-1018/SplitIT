/**
 * Your progress (docs/mobile/ROADMAP.md, Phase 7 step 4): what your points add up to. Levels, the
 * month's three quests, badges, and the words for them, for the website and the phone alike. How
 * they are worked out is in src/lib/progressCount.ts; what earns a point is in src/lib/habits.ts.
 *
 * Only ever your own. You may show your badges to your groups; your points, level and streak are
 * never shown to anyone, and nothing here ranks people or says who owes.
 */
import type { HabitBadge, HabitQuest, Progress } from '@/lib/contract/v1';
import { FINISHES, finishOf, type CoinFinish } from '@/lib/finishes';
import { HABIT_RULES, OVERDUE_DAYS } from '@/lib/habits';
import { istDateKey, istMonthKey } from '@/lib/indiaTime';

/** The points each level begins at: level 1 at none, the last at 1,400. */
export const LEVELS = [0, 25, 60, 120, 200, 320, 480, 700, 1000, 1400] as const;

/** The level `points` reach, the points it began at, and what the next one needs (null at the top). */
export function levelOf(points: number): { level: number; from: number; next: number | null } {
    const level = Math.max(1, LEVELS.filter((from) => from <= points).length);
    return { level, from: LEVELS[level - 1], next: LEVELS[level] ?? null };
}

/** How far into the level, from 0 to 1; the top level is full. */
export function levelShare(points: number, { from, next }: Pick<Progress, 'from' | 'next'>): number {
    return next === null ? 1 : Math.min(1, Math.max(0, (points - from) / (next - from)));
}

/** "58 points to level 4", under the bar. */
export function levelLine(points: number, { level, next }: Pick<Progress, 'level' | 'next'>): string {
    if (next === null) return 'The highest level';
    const left = next - points;
    return `${left} ${left === 1 ? 'point' : 'points'} to level ${level + 1}`;
}

/** Whether the finish of that name may be chosen at `level`. */
export const finishOpen = (id: string, level: number): boolean => finishOf(id).id === id && finishOf(id).level <= level;

/** The newest finish that opened after level `seen`, up to `level`; null when none did. */
export function newFinish(seen: number, level: number): CoinFinish | null {
    return FINISHES.filter((finish) => finish.level > seen && finish.level <= level).at(-1) ?? null;
}

// ── Quests ──────────────────────────────────────────────────

/** The first month with quests. */
export const QUESTS_FROM = '2026-12';

export type QuestKind = 'expenses' | 'days' | 'receipts' | 'receiptDays' | 'weeks';
interface QuestRule {
    kind: QuestKind;
    need: number;
}

/**
 * Three a month, the same for everyone, taking turns. Each is something anybody can do, whatever
 * they owe or are owed: adding on the day, keeping receipts, and leaving nothing overdue.
 */
export const QUEST_SETS: readonly (readonly QuestRule[])[] = [
    [{ kind: 'expenses', need: 5 }, { kind: 'receipts', need: 3 }, { kind: 'weeks', need: 3 }],
    [{ kind: 'days', need: 4 }, { kind: 'receiptDays', need: 2 }, { kind: 'weeks', need: 3 }],
    [{ kind: 'expenses', need: 8 }, { kind: 'receiptDays', need: 3 }, { kind: 'weeks', need: 3 }],
    [{ kind: 'days', need: 6 }, { kind: 'receipts', need: 5 }, { kind: 'weeks', need: 3 }],
];

const QUEST_TITLES: Record<QuestKind, (need: number) => string> = {
    expenses: (need) => `Add ${need} expenses on their day`,
    days: (need) => `Add an expense on ${need} different days`,
    receipts: (need) => `Add ${need} receipts`,
    receiptDays: (need) => `Add a receipt on ${need} different days`,
    weeks: (need) => `Finish ${need} weeks with nothing overdue`,
};

export const questTitle = ({ kind, need }: QuestRule): string => QUEST_TITLES[kind](need);

/** Months from the first with quests, as whole numbers. */
const monthNumber = (monthKey: string) => Number(monthKey.slice(0, 4)) * 12 + Number(monthKey.slice(5, 7));

/** The quests of a month ("2026-12"); none before the first. */
export function questsOf(monthKey: string): readonly QuestRule[] {
    const since = monthNumber(monthKey) - monthNumber(QUESTS_FROM);
    return since < 0 ? [] : QUEST_SETS[since % QUEST_SETS.length];
}

/** "December’s quests", for the month `now` falls in, in India. */
export function questsTitle(now = new Date()): string {
    return `${new Date(`${istMonthKey(now)}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' })}’s quests`;
}

/** Under the quests: what they earn and how a week counts. */
export const QUEST_NOTE = `Each one earns ${HABIT_RULES.quest.points} points. A week counts once it’s over, if you shared money in it and owed nothing for more than ${OVERDUE_DAYS} days.`;

/** "2 of 5", or "Done". */
export const questLine = ({ have, need }: Pick<HabitQuest, 'have' | 'need'>): string => (have >= need ? 'Done' : `${have} of ${need}`);

// ── Badges ──────────────────────────────────────────────────

export const BADGES = [
    { id: 'first', name: 'First expense', how: 'Add a shared expense on its day', need: 1 },
    { id: 'paid', name: 'First payback', how: 'Pay a friend back', need: 1 },
    { id: 'quick', name: 'Quick payer', how: 'Pay back within a week, 5 times', need: 5 },
    { id: 'receipts', name: 'Receipt keeper', how: 'Add 10 receipts', need: 10 },
    { id: 'days', name: 'On the day', how: 'Add 25 expenses on their day', need: 25 },
    { id: 'friend', name: 'Good company', how: 'A friend joins by your invite', need: 1 },
    { id: 'month', name: 'Four good weeks', how: '4 weeks in a row, nothing overdue', need: 4 },
    { id: 'quarter', name: 'Twelve good weeks', how: '12 weeks in a row, nothing overdue', need: 12 },
    { id: 'quests', name: 'All three', how: 'Finish all three quests in a month', need: 3 },
] as const;
export type BadgeId = (typeof BADGES)[number]['id'];

/** "Earned 14 Dec 2026", or how far along: "3 of 10". */
export function badgeLine({ have, need, earnedAt }: Pick<HabitBadge, 'have' | 'need' | 'earnedAt'>): string {
    if (!earnedAt) return `${have} of ${need}`;
    const day = new Date(`${istDateKey(new Date(earnedAt))}T00:00:00Z`);
    return `Earned ${day.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
}

/** "3 of 9", beside the badges' heading. */
export const badgesEarned = (badges: readonly HabitBadge[]): string => `${badges.filter((badge) => badge.earnedAt).length} of ${badges.length}`;
