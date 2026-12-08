/**
 * The Balance Journey's rules (docs/mobile/ROADMAP.md, Phase 6 step 12), for the website, the server
 * and the phone alike: where "Since square" begins, the sum behind each expense's change to your
 * balance, your balance in words, and where the line's points sit on the chart.
 *
 * Balances are in paise, positive when you are owed and negative when you owe.
 */

/** A balance under one paisa either way is square. */
const SQUARE = 1;

/**
 * Where "Since square" begins: just after the last step that left your balance square, the newest
 * step not counted. `afters` is your balance after each step, oldest first. When you are square now,
 * that shows the stretch that ended in squaring up rather than an empty view. Never square before:
 * 0, every step. The balance just before the returned step is always square (or the very start).
 */
export function sinceSquareStart(afters: readonly number[]): number {
    for (let index = afters.length - 2; index >= 0; index -= 1) {
        if (Math.abs(afters[index]) < SQUARE) return index + 1;
    }
    return 0;
}

/** What an expense did to you, in paise. */
export interface ExpenseSumParts {
    /** The whole expense. */
    total: number;
    /** What you paid towards it. */
    paid: number;
    /** Your share of it. */
    share: number;
    /** Who paid it, as a phrase ("Ravi", "Ravi and Meera"): named when you paid none of it. */
    payers: string;
}

/**
 * The arithmetic behind an expense's change to your balance, as one line: "Ravi paid ₹1,200 · your
 * share ₹300" (you owe ₹300 more), "You paid ₹1,200 · your share ₹300" (you are owed ₹900 more).
 */
export function expenseSum(parts: ExpenseSumParts, money: (paise: number) => string): string {
    let lead: string;
    if (parts.paid <= 0) lead = `${parts.payers || 'Someone'} paid ${money(parts.total)}`;
    else if (parts.paid >= parts.total) lead = `You paid ${money(parts.total)}`;
    else lead = `You paid ${money(parts.paid)} of ${money(parts.total)}`;
    const tail = parts.share > 0 ? `your share ${money(parts.share)}` : "you're not in the split";
    return `${lead} · ${tail}`;
}

/** Your balance in words: "You're owed ₹900", "You owe ₹300", "All square". */
export function balanceWords(balance: number, money: (paise: number) => string): string {
    if (Math.abs(balance) < SQUARE) return 'All square';
    return balance > 0 ? `You're owed ${money(balance)}` : `You owe ${money(-balance)}`;
}

export interface JourneyBox {
    width: number;
    height: number;
    /** Room at the left and right ends, for the end dots. */
    padX: number;
    /** Room above the highest point and below the lowest. */
    padY: number;
}

/**
 * Where the line's points and the zero line sit in a box: one point per balance (where the line
 * starts, then after each step), evenly spaced left to right, with zero always in view and a
 * little air above and below. A line that never leaves zero sits across the middle.
 */
export function plotJourney(balances: readonly number[], box: JourneyBox): { points: { x: number; y: number }[]; zeroY: number } {
    let low = Math.min(0, ...balances);
    let high = Math.max(0, ...balances);
    if (high === low) {
        low -= 1;
        high += 1;
    }
    const air = (high - low) * 0.08;
    low -= air;
    high += air;
    const wide = Math.max(1, box.width - box.padX * 2);
    const tall = Math.max(1, box.height - box.padY * 2);
    const y = (value: number) => box.padY + ((high - value) / (high - low)) * tall;
    const points = balances.map((value, index) => ({
        x: box.padX + (balances.length === 1 ? wide / 2 : (index * wide) / (balances.length - 1)),
        y: y(value),
    }));
    return { points, zeroY: y(0) };
}

/** The point nearest across to a tap at `x`: its index, or -1 with no points. */
export function nearestPoint(points: readonly { x: number }[], x: number): number {
    let best = -1;
    let gap = Infinity;
    points.forEach((point, index) => {
        const distance = Math.abs(point.x - x);
        if (distance < gap) {
            gap = distance;
            best = index;
        }
    });
    return best;
}
