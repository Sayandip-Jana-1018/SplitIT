/** Rupees the Indian way: ₹1,23,456.78, from whole paise, as the server stores them. */
const FORMAT = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A bill's own line: a discount takes away, so it keeps its minus sign. */
export const billLine = (paise: number) => (paise < 0 ? rupees(paise, { sign: true }) : rupees(paise));

export function rupees(paise: number, options: { sign?: boolean } = {}): string {
    const value = FORMAT.format(Math.abs(paise) / 100);
    if (!options.sign || paise === 0) return `₹${value}`;
    return `${paise > 0 ? '+' : '−'}₹${value}`;
}

/** "+₹1,234.50" as its parts: sign and ₹, the rupees, and the paise with their point. */
export function moneyParts(text: string): { lead: string; whole: string; paise: string } | null {
    const match = /^([+−-]?₹)([\d,]+)(\.\d{2})$/.exec(text);
    return match ? { lead: match[1], whole: match[2], paise: match[3] } : null;
}

/** What a balance is, in words: Home's and the widget's. */
export const balanceLabel = (net: number) => (net === 0 ? 'All settled up' : net > 0 ? 'You are owed' : 'You owe');

/** "1 member", "3 members". */
export const members = (count: number) => (count === 1 ? '1 member' : `${count} members`);
