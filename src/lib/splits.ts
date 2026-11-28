/**
 * Equal shares of an amount in paise. The leftover paise go one each to the
 * first shares, so the shares always add up to the amount exactly and no one
 * pays more than one paisa above anyone else.
 */
export function equalShares(amount: number, count: number): number[] {
    const perPerson = Math.floor(amount / count);
    const remainder = amount - perPerson * count;
    return Array.from({ length: count }, (_, i) => perPerson + (i < remainder ? 1 : 0));
}

/**
 * Orders strings by their UTF-16 code units, as `sort()` does with no compare
 * function, said explicitly. It is not localeCompare on purpose: an order that
 * decides who gets the extra paisa must be the same on every server and phone,
 * whatever their locale.
 */
export function compareCodeUnits(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

/**
 * Equal shares keyed by user, in one fixed order: people sorted by ID. The
 * composer's preview and the server both call this, so the extra paisa lands
 * on the same person whichever of them computes it, and whatever order the
 * members were listed or ticked in.
 */
export function equalSharesById(amount: number, userIds: readonly string[]): Map<string, number> {
    const ordered = [...new Set(userIds)].sort(compareCodeUnits);
    const shares = equalShares(amount, ordered.length);
    return new Map(ordered.map((userId, i) => [userId, shares[i]]));
}

/**
 * Weights (percentages or shares: "Ravi 2, the rest 1") into whole paise that add up to the
 * amount exactly; the paise left over go one each to the largest remainders. The phone and the
 * website both split by percent and by shares with this, so they always agree.
 */
export function sharesByWeight(amount: number, weights: readonly { userId: string; weight: number }[]): { userId: string; amount: number }[] {
    const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
    if (total <= 0) return weights.map(({ userId }) => ({ userId, amount: 0 }));
    const parts = weights.map(({ userId, weight }) => {
        const exact = (amount * weight) / total;
        return { userId, amount: Math.floor(exact), remainder: exact - Math.floor(exact) };
    });
    let left = amount - parts.reduce((sum, part) => sum + part.amount, 0);
    for (const part of [...parts].sort((a, b) => b.remainder - a.remainder)) {
        if (left <= 0) break;
        part.amount += 1;
        left -= 1;
    }
    return parts.map(({ userId, amount: share }) => ({ userId, amount: share }));
}
