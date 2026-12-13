/**
 * Working out quests and badges (docs/mobile/ROADMAP.md, Phase 7 step 4) from what already earned
 * points. Like the points they are worked out each time and never stored, and they count only what
 * the daily limits let through, so adding and deleting gets nobody a quest or a badge.
 */
import type { HabitBadge, HabitQuest } from '@/lib/contract/v1';
import { HABIT_RULES } from '@/lib/habits';
import { istDay, istMonthKey, istMonthStart, istWeekEnd } from '@/lib/indiaTime';
import { BADGES, QUESTS_FROM, questsOf, questTitle, type BadgeId, type QuestKind } from '@/lib/progress';

interface Earned {
    kind: string;
    at: Date;
}

export interface QuestDone {
    id: string;
    month: string;
    title: string;
    at: Date;
}

/** The first of each day, in order. */
function oneADay(times: readonly Date[]): Date[] {
    const days = new Set<number>();
    return times.filter((at) => !days.has(istDay(at)) && days.add(istDay(at)));
}

/** Every month from the first with quests, or the account's own first, up to now's. */
function monthsTo(now: Date, since: Date): string[] {
    const months: string[] = [];
    for (let back = 0; ; back -= 1) {
        const month = istMonthKey(istMonthStart(now, back));
        if (month < QUESTS_FROM || month < istMonthKey(since)) return months.reverse();
        months.push(month);
    }
}

/**
 * This month's quests as they stand, and every one finished so far. `awards` are what earned points,
 * oldest first; `goodWeeks` are the finished weeks with money shared and nothing overdue. A week
 * belongs to the month its Sunday falls in.
 */
export function countQuests(awards: readonly Earned[], goodWeeks: readonly number[], since: Date, now: Date): { current: HabitQuest[]; done: QuestDone[] } {
    const expenses = awards.filter((award) => award.kind === 'expense').map((award) => award.at);
    const receipts = awards.filter((award) => award.kind === 'receipt').map((award) => award.at);
    const times: Record<QuestKind, Date[]> = {
        expenses,
        days: oneADay(expenses),
        receipts,
        receiptDays: oneADay(receipts),
        weeks: [...goodWeeks].sort((a, b) => a - b).map(istWeekEnd),
    };
    const thisMonth = istMonthKey(now);
    const current: HabitQuest[] = [];
    const done: QuestDone[] = [];
    for (const month of monthsTo(now, since)) {
        for (const rule of questsOf(month)) {
            const counted = times[rule.kind].filter((at) => istMonthKey(at) === month);
            const id = `${month}:${rule.kind}`;
            const title = questTitle(rule);
            if (counted.length >= rule.need) done.push({ id, month, title, at: counted[rule.need - 1] });
            if (month === thisMonth) current.push({ id, kind: rule.kind, title, have: Math.min(counted.length, rule.need), need: rule.need, points: HABIT_RULES.quest.points });
        }
    }
    return { current, done };
}

/** Each badge with how far along it is and, once earned, since when. `streaks[n]` is when the streak first reached n + 1 weeks. */
export function countBadges(awards: readonly Earned[], streaks: readonly Date[], done: readonly QuestDone[]): HabitBadge[] {
    const of = (...kinds: string[]) => awards.filter((award) => kinds.includes(award.kind)).map((award) => award.at);
    const months = [...new Set(done.map((quest) => quest.month))].map((month) =>
        done.filter((quest) => quest.month === month).map((quest) => quest.at).sort((a, b) => a.getTime() - b.getTime()),
    );
    const bestMonth = months.reduce<Date[]>((best, month) => (month.length > best.length ? month : best), []);
    const times: Record<BadgeId, readonly Date[]> = {
        first: of('expense'),
        paid: of('quick', 'settled'),
        quick: of('quick'),
        receipts: of('receipt'),
        days: of('expense'),
        friend: of('friend'),
        month: streaks,
        quarter: streaks,
        quests: bestMonth,
    };
    return BADGES.map(({ id, name, how, need }) => ({ id, name, how, need, have: Math.min(times[id].length, need), earnedAt: times[id][need - 1]?.toISOString() ?? null }));
}
