/**
 * Who paid for an expense (docs/mobile/ROADMAP.md, Phase 6 step 2), for the website, the server
 * and the phone alike.
 *
 * Most expenses have one payer: `payerId` paid the whole amount, and nothing else is stored. An
 * expense several people paid for keeps each one's part (TransactionPayer rows, `payers` here);
 * the parts add up to the amount, and `payerId` is then the main payer, whoever paid most, so
 * anything that names one payer still names someone sensible.
 */

export interface PayerPart {
    userId: string;
    /** In paise. */
    amount: number;
}

/** Who paid how much: the expense's own parts when several paid, else its one payer, the whole amount. */
export function paidBy(expense: { payerId: string; amount: number; payers?: readonly PayerPart[] | null }): PayerPart[] {
    if (expense.payers && expense.payers.length > 1) return expense.payers.map((part) => ({ userId: part.userId, amount: part.amount }));
    return [{ userId: expense.payerId, amount: expense.amount }];
}

/** The main payer: whoever paid most, the first of them on a tie. */
export function mainPayer(parts: readonly PayerPart[]): string {
    return parts.reduce((best, part) => (part.amount > best.amount ? part : best), parts[0]).userId;
}

/** How much one person paid towards an expense. */
export function paidByPerson(expense: { payerId: string; amount: number; payers?: readonly PayerPart[] | null }, userId: string): number {
    return paidBy(expense)
        .filter((part) => part.userId === userId)
        .reduce((sum, part) => sum + part.amount, 0);
}

/**
 * Several payers, as given: two or more different people of the group, each a whole number of
 * paise above zero, adding up to the amount exactly. The problem, as a sentence, or null.
 */
export function checkPayers(amount: number, parts: readonly PayerPart[], memberIds: readonly string[]): string | null {
    if (parts.length < 2) return 'Several payers means at least two people.';
    if (new Set(parts.map((part) => part.userId)).size !== parts.length) return 'Each person can be a payer once.';
    if (parts.some((part) => !memberIds.includes(part.userId))) return 'Every payer must be in the group.';
    if (parts.some((part) => !Number.isInteger(part.amount) || part.amount <= 0)) return 'Each payer must have paid something.';
    const total = parts.reduce((sum, part) => sum + part.amount, 0);
    if (total !== amount) return `What they paid adds up to ${(total / 100).toFixed(2)}, not ${(amount / 100).toFixed(2)}.`;
    return null;
}

/** "Ravi and You", "Ravi, Meera and You": the payers' names as one phrase, main payer first. */
export function payersPhrase(parts: readonly PayerPart[], nameOf: (userId: string) => string): string {
    const ordered = [...parts].sort((a, b) => b.amount - a.amount).map((part) => nameOf(part.userId));
    return ordered.length <= 1 ? (ordered[0] ?? '') : `${ordered.slice(0, -1).join(', ')} and ${ordered[ordered.length - 1]}`;
}

/** A row as the website's APIs send it: the main payer, and each part with the payer's name when several paid. */
interface PaidRow {
    payer: { id: string; name: string | null } | null;
    payers?: readonly { userId: string; amount: number; user?: { name: string | null } | null }[];
}

/** Who paid, for a screen: "You", "Ravi", or "Ravi and You" when several did (first names, main payer first). */
export function whoPaid(row: PaidRow, me: string | null | undefined): string {
    const first = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || 'Someone';
    if (row.payers && row.payers.length > 1) {
        return payersPhrase(row.payers, (userId) => (userId === me ? 'You' : first(row.payers?.find((part) => part.userId === userId)?.user?.name)));
    }
    return row.payer?.id === me ? 'You' : first(row.payer?.name);
}
