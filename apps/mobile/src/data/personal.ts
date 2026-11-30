/**
 * Personal expenses on the phone (Phase 6 step 3): money that's only yours, apart from groups.
 * Kept on the phone per account as the server last sent them, and shown newest first, by month.
 *
 * Pure TypeScript, tested by the website's runner (tests/unit/mobilePersonal.test.ts).
 */
import { PersonalExpense } from '@/lib/contract/v1';
import type { PersonalItem } from './ledger';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** One from the server, in the app's terms. */
export const personalItem = (row: PersonalExpense): PersonalItem => ({
    id: row.id,
    title: row.title,
    category: row.category,
    amount: row.amount,
    date: new Date(row.date),
    note: row.note,
    reference: row.reference,
    updatedAt: row.updatedAt,
});

/** Newest first, by when the money went. */
export const newestFirst = (a: PersonalItem, b: PersonalItem) => b.date.getTime() - a.date.getTime();

/** The list kept on the phone; whatever doesn't read as the contract says is dropped, and comes again with the next fetch. */
export function revivePersonal(text: string | null): PersonalExpense[] {
    try {
        const raw: unknown = text ? JSON.parse(text) : null;
        if (!Array.isArray(raw)) return [];
        return raw.flatMap((row) => {
            const parsed = PersonalExpense.safeParse(row);
            return parsed.success ? [parsed.data] : [];
        });
    } catch {
        return [];
    }
}

export interface PersonalMonth {
    /** "2026-12": stable, for keys. */
    key: string;
    /** "December 2026". */
    label: string;
    total: number;
    items: PersonalItem[];
}

/** By month, newest first, each with its total. */
export function byMonth(items: readonly PersonalItem[]): PersonalMonth[] {
    const months = new Map<string, PersonalMonth>();
    for (const item of [...items].sort(newestFirst)) {
        const key = `${item.date.getFullYear()}-${String(item.date.getMonth() + 1).padStart(2, '0')}`;
        const month = months.get(key) ?? { key, label: `${MONTHS[item.date.getMonth()]} ${item.date.getFullYear()}`, total: 0, items: [] };
        month.total += item.amount;
        month.items.push(item);
        months.set(key, month);
    }
    return [...months.values()];
}

/** What you spent on yourself in the month `now` falls in. */
export function thisMonth(items: readonly PersonalItem[], now: Date): number {
    return items.filter((item) => item.date.getFullYear() === now.getFullYear() && item.date.getMonth() === now.getMonth()).reduce((sum, item) => sum + item.amount, 0);
}
