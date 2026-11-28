/**
 * The one way Add expense splits money, on the website and the phone alike (the redesign of
 * 29 November: "too many options" for the common case).
 *
 * Tick who's in. Type an amount for anyone and it stays as typed ("locked"); whatever is left is
 * shared equally among the others who are in. Typing nothing is an equal split, and is saved as
 * one (splitType "equal"), so the server keeps re-splitting it equally when the amount changes;
 * anything typed is saved as the exact amounts it comes to. Percent and shares are still there,
 * behind "More options", as weights turned into exact amounts (src/lib/splits.ts).
 */
import type { SplitRequest } from '@/lib/expenseSplits';
import { equalSharesById } from '@/lib/splits';

type SplitProblem =
    | { kind: 'no_amount' }
    | { kind: 'none_in' }
    /** What was typed comes to more than the expense. */
    | { kind: 'over'; by: number }
    /** Everyone in has an amount typed, and they come to less: this much is nobody's yet. */
    | { kind: 'unplaced'; left: number };

export interface SplitPlan {
    /** Each person's share, in the order given; 0 for anyone out. */
    shares: { userId: string; amount: number }[];
    /** What was typed, in all, for the people who are in. */
    lockedTotal: number;
    /** What is left after the typed amounts, shared among `sharingRest`. */
    rest: number;
    /** In, with nothing typed: they share what is left, equally. */
    sharingRest: string[];
    problem: SplitProblem | null;
    /** What to send to the server; null while there is a problem. */
    request: SplitRequest | null;
}

/**
 * `people` in the order to show them; `included` who's in; `locked` the amounts typed, in paise
 * (only those of people who are in count).
 */
export function planSplit(amount: number, people: readonly string[], included: readonly string[], locked: Readonly<Record<string, number>>): SplitPlan {
    const inSet = people.filter((id) => included.includes(id));
    const lockedIn = inSet.filter((id) => locked[id] !== undefined);
    const lockedTotal = lockedIn.reduce((sum, id) => sum + Math.max(0, locked[id]), 0);
    const rest = amount - lockedTotal;
    const sharingRest = inSet.filter((id) => locked[id] === undefined);
    const restShares = sharingRest.length > 0 && rest > 0 ? equalSharesById(rest, sharingRest) : new Map<string, number>();
    const shares = people.map((userId) => ({
        userId,
        amount: !inSet.includes(userId) ? 0 : locked[userId] !== undefined ? Math.max(0, locked[userId]) : (restShares.get(userId) ?? 0),
    }));

    const problem: SplitProblem | null =
        amount <= 0
            ? { kind: 'no_amount' }
            : inSet.length === 0
              ? { kind: 'none_in' }
              : rest < 0
                ? { kind: 'over', by: -rest }
                : sharingRest.length === 0 && rest > 0
                  ? { kind: 'unplaced', left: rest }
                  : null;

    let request: SplitRequest | null = null;
    if (!problem) {
        request =
            lockedIn.length === 0
                ? { amount, splitType: 'equal', splitAmong: inSet }
                : { amount, splitType: 'custom', splits: shares.filter((share) => share.amount > 0) };
    }
    return { shares, lockedTotal, rest, sharingRest, problem, request };
}

/** "Give the ₹100 left to Meera": her typed amount grows by what's unplaced (or shrinks by what's over, never below 0). */
export function settleRestOn(locked: Readonly<Record<string, number>>, plan: SplitPlan, userId: string): Record<string, number> {
    const current = locked[userId] ?? plan.shares.find((share) => share.userId === userId)?.amount ?? 0;
    const change = plan.problem?.kind === 'unplaced' ? plan.problem.left : plan.problem?.kind === 'over' ? -plan.problem.by : 0;
    return { ...locked, [userId]: Math.max(0, current + change) };
}

/** Who takes what's left, in the words both apps show: "You take the rest", "Meera and Kabir share the rest". */
export function restPhrase(names: readonly string[]): string {
    if (names.length === 0) return '';
    if (names.length === 1) return names[0] === 'You' ? 'You take the rest' : `${names[0]} takes the rest`;
    const list = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `${list} share the rest`;
}

/**
 * An expense's saved shares as the list starts when editing it: an equal split types nothing; any
 * other has every share typed but the last, which then takes whatever is left, so a new amount
 * still adds up.
 */
export function lockedFromShares(shares: readonly { userId: string; amount: number }[], equal: boolean): { included: string[]; locked: Record<string, number> } {
    const included = shares.filter((share) => share.amount > 0).map((share) => share.userId);
    if (equal || included.length <= 1) return { included, locked: {} };
    const typed = shares.filter((share) => share.amount > 0).slice(0, -1);
    return { included, locked: Object.fromEntries(typed.map((share) => [share.userId, share.amount])) };
}
