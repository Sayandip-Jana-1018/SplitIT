/**
 * Recurring expenses (docs/mobile/ROADMAP.md, Phase 6 step 4): the calendar and
 * the guesswork, kept free of the database so the website, the phone and the
 * tests share them.
 *
 * Days are India dates, "2026-12-07" (src/lib/indiaTime.ts): rent is due on
 * the 1st in India, whatever the server's clock says.
 */

export const REPEATS = ['week', 'month', 'year'] as const;
export type Repeat = (typeof REPEATS)[number];

export const REPEAT_LABEL: Record<Repeat, string> = { week: 'Every week', month: 'Every month', year: 'Every year' };

/** Whether a value (a stored row's, a link's `?repeat=`) names one of the repeats. */
export const isRepeat = (value: unknown): value is Repeat => typeof value === 'string' && (REPEATS as readonly string[]).includes(value);

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether text is a real calendar day as "YYYY-MM-DD". */
export function isDateKey(text: string): boolean {
    const match = DATE_PATTERN.exec(text);
    if (!match) return false;
    const [, y, m, d] = match.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const parts = (key: string) => {
    const match = DATE_PATTERN.exec(key);
    if (!match) throw new Error(`Not a date: ${key}`);
    return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
};

const keyOf = (date: Date) => date.toISOString().slice(0, 10);

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/**
 * The day of the `index`-th time (0 is the first) a repeat starting on `startsOn`
 * comes round. Months and years count from the first day, never from the one
 * before, so a rent due on the 31st is due on the 30th in November and on the
 * 31st again in December, and the 29th of February falls on the 28th in other
 * years.
 */
export function occurrence(startsOn: string, every: Repeat, index: number): string {
    const { year, month, day } = parts(startsOn);
    if (every === 'week') return keyOf(new Date(Date.UTC(year, month, day) + index * 7 * DAY_MS));
    const months = every === 'month' ? index : index * 12;
    const targetYear = year + Math.floor((month + months) / 12);
    const targetMonth = (month + months) % 12;
    return keyOf(new Date(Date.UTC(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)))));
}

/** Whole days from one India date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
    const a = parts(from);
    const b = parts(to);
    return Math.round((Date.UTC(b.year, b.month, b.day) - Date.UTC(a.year, a.month, a.day)) / DAY_MS);
}

/** "on the 1st", "on Mondays", "on 14 March": when a repeat comes round, in words. */
export function repeatPhrase(startsOn: string, every: Repeat): string {
    const { year, month, day } = parts(startsOn);
    if (every === 'week') {
        const weekday = new Date(Date.UTC(year, month, day)).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
        return `every ${weekday}`;
    }
    if (every === 'month') return day >= 29 ? `on the ${ordinal(day)} (or the month's last day)` : `on the ${ordinal(day)}`;
    const monthName = new Date(Date.UTC(year, month, 1)).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
    return `every year on ${day} ${monthName}`;
}

function ordinal(day: number): string {
    const tens = day % 100;
    if (tens >= 11 && tens <= 13) return `${day}th`;
    return `${day}${{ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th'}`;
}

/** A share of an expense: who, and how much (paise). */
export interface Part {
    userId: string;
    amount: number;
}

/**
 * Parts resized to a new total, keeping their proportions: each gets its exact
 * share rounded down, and the paise left over go to the largest remainders
 * (ties to the earlier part), so they add up to the total exactly.
 */
export function scaleParts(items: readonly Part[], total: number): Part[] {
    const before = items.reduce((sum, item) => sum + item.amount, 0);
    if (items.length === 0) return [];
    if (before <= 0) {
        // Nothing to keep in proportion: share it equally.
        return scaleParts(items.map((item) => ({ ...item, amount: 1 })), total);
    }
    const exact = items.map((item) => (item.amount * total) / before);
    const result = items.map((item, i) => ({ userId: item.userId, amount: Math.floor(exact[i]) }));
    let left = total - result.reduce((sum, item) => sum + item.amount, 0);
    const order = exact
        .map((value, i) => ({ i, remainder: value - Math.floor(value) }))
        .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
    for (const { i } of order) {
        if (left <= 0) break;
        result[i].amount += 1;
        left -= 1;
    }
    return result;
}

/** One expense of the past, as the suggestions read it. */
export interface PastExpense {
    title: string;
    /** Paise. */
    amount: number;
    /** India date. */
    date: string;
    /** Null for a personal expense. */
    groupId: string | null;
    category: string;
}

export interface RepeatSuggestion {
    title: string;
    amount: number;
    every: Repeat;
    groupId: string | null;
    category: string;
    /** When the next one would be due, if it carries on. */
    nextOn: string;
    /** How many times it was seen. */
    seen: number;
}

/** A title as the same thing would be called each time: "Netflix (Dec)" and "netflix" are one. */
export function sameName(title: string): string {
    return title
        .toLowerCase()
        .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/g, ' ')
        .replace(/[^a-z]+/g, ' ')
        .trim();
}

/** The gap, in days, that each repeat shows between one time and the next. */
const GAPS: Record<Repeat, { min: number; max: number; seen: number; days: number }> = {
    week: { min: 6, max: 8, seen: 3, days: 7 },
    month: { min: 26, max: 35, seen: 2, days: 30 },
    year: { min: 350, max: 380, seen: 2, days: 365 },
};

/**
 * Expenses that look like they come round on their own: the same name in the
 * same place (a group, or personal), the same amount give or take 10%, seen at
 * least twice (three times weekly) a week, a month or a year apart, and seen
 * recently enough to still be going. Newest first by when they're next due.
 * `covered` says whether a repeat already exists for one, so it isn't offered.
 */
export function findRepeating(
    history: readonly PastExpense[],
    today: string,
    covered: (candidate: { name: string; groupId: string | null; amount: number }) => boolean = () => false,
): RepeatSuggestion[] {
    const series = new Map<string, PastExpense[]>();
    for (const expense of history) {
        const name = sameName(expense.title);
        if (!name) continue;
        const key = `${expense.groupId ?? ''}\u0000${name}`;
        const list = series.get(key) ?? [];
        list.push(expense);
        series.set(key, list);
    }

    const found: RepeatSuggestion[] = [];
    for (const list of series.values()) {
        const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
        const latest = sorted.at(-1)!;
        const name = sameName(latest.title);
        // One a day at most: two payments on one day are not a repeat.
        const days: PastExpense[] = [];
        for (const expense of sorted) {
            if (days.length === 0 || days.at(-1)!.date !== expense.date) days.push(expense);
            else days[days.length - 1] = expense;
        }
        for (const every of REPEATS) {
            const gap = GAPS[every];
            // The latest run of evenly spaced, similar amounts, counted back from the newest.
            let run = 1;
            for (let i = days.length - 1; i > 0; i--) {
                const between = daysBetween(days[i - 1].date, days[i].date);
                const similar = Math.abs(days[i - 1].amount - latest.amount) <= latest.amount * 0.1;
                if (between < gap.min || between > gap.max || !similar) break;
                run++;
            }
            if (run < gap.seen) continue;
            // Still going: the latest one is no more than one and a half repeats ago.
            if (daysBetween(days.at(-1)!.date, today) > gap.days * 1.5) continue;
            if (covered({ name, groupId: latest.groupId, amount: latest.amount })) break;
            const last = days.at(-1)!.date;
            let next = occurrence(last, every, 1);
            for (let i = 2; next < today; i++) next = occurrence(last, every, i);
            found.push({ title: latest.title, amount: latest.amount, every, groupId: latest.groupId, category: latest.category, nextOn: next, seen: run });
            break;
        }
    }
    return found.sort((a, b) => a.nextOn.localeCompare(b.nextOn) || b.amount - a.amount);
}
