import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { checkPayers, mainPayer, paidBy, paidByPerson, payersPhrase } from '@/lib/payers';

vi.mock('@/lib/db', () => ({ prisma: {} }));
const { computeGroupBalances } = await import('@/lib/groupFinance');

/*
 * Expenses several people paid for (Phase 6 step 2), against the one balance rule the website,
 * the server and the phone all use (computeGroupBalances). Thousands of random groups:
 *
 * - a group still nets to zero, in whole paise;
 * - an expense with one payer balances exactly as before several payers existed;
 * - an expense several paid for balances exactly as its main payer paying it all, plus each other
 *   payer settling their part with the main payer: the same money, moved the long way round.
 */

const PEOPLE = ['asha', 'ravi', 'meera', 'kabir', 'nisha'];

/** An amount split into `n` positive whole-paise parts, at random. */
const partsOf = (amount: number, n: number) =>
    fc.uniqueArray(fc.integer({ min: 1, max: amount - 1 }), { minLength: n - 1, maxLength: n - 1 }).map((cuts) => {
        const sorted = [...cuts].sort((a, b) => a - b);
        return [...sorted, amount].map((cut, index) => cut - (index === 0 ? 0 : sorted[index - 1]));
    });

/** Shares of `amount` among some of the people, adding up exactly. */
const sharesOf = (amount: number) =>
    fc.integer({ min: 1, max: PEOPLE.length }).chain((n) =>
        fc.tuple(fc.shuffledSubarray(PEOPLE, { minLength: n, maxLength: n }), n === 1 ? fc.constant([amount]) : partsOf(amount, n)).map(([who, parts]) => who.map((userId, index) => ({ userId, amount: parts[index] }))),
    );

const expense = fc.integer({ min: 100, max: 10_000_000 }).chain((amount) =>
    fc.record({
        amount: fc.constant(amount),
        splits: sharesOf(amount),
        payers: fc.integer({ min: 1, max: Math.min(PEOPLE.length, amount) }).chain((n) =>
            fc.tuple(fc.shuffledSubarray(PEOPLE, { minLength: n, maxLength: n }), n === 1 ? fc.constant([amount]) : partsOf(amount, n)).map(([who, parts]) => who.map((userId, index) => ({ userId, amount: parts[index] }))),
        ),
    }),
);

const asTransaction = (item: { amount: number; splits: { userId: string; amount: number }[]; payers: { userId: string; amount: number }[] }) => ({
    payerId: mainPayer(item.payers),
    amount: item.amount,
    deletedAt: null,
    splits: item.splits,
    ...(item.payers.length > 1 ? { payers: item.payers } : {}),
});

describe('several payers, in the shared balance rule', () => {
    it('keeps every group netting to zero', () => {
        fc.assert(
            fc.property(fc.array(expense, { minLength: 1, maxLength: 12 }), (items) => {
                const balances = computeGroupBalances({ memberIds: PEOPLE, transactions: items.map(asTransaction), settlements: [] });
                expect(Object.values(balances).reduce((sum, value) => sum + value, 0)).toBe(0);
                expect(Object.values(balances).every(Number.isInteger)).toBe(true);
            }),
            { numRuns: 2000 },
        );
    });

    it('balances several payers as the main payer paying it all, and the others settling up with them', () => {
        fc.assert(
            fc.property(fc.array(expense, { minLength: 1, maxLength: 8 }), (items) => {
                const direct = computeGroupBalances({ memberIds: PEOPLE, transactions: items.map(asTransaction), settlements: [] });
                const longWay = computeGroupBalances({
                    memberIds: PEOPLE,
                    transactions: items.map((item) => ({ payerId: mainPayer(item.payers), amount: item.amount, deletedAt: null, splits: item.splits })),
                    settlements: items.flatMap((item) => {
                        const main = mainPayer(item.payers);
                        return item.payers.filter((part) => part.userId !== main).map((part) => ({ fromId: part.userId, toId: main, amount: part.amount, status: 'completed', deletedAt: null }));
                    }),
                });
                expect(direct).toEqual(longWay);
            }),
            { numRuns: 2000 },
        );
    });

    it('leaves an expense with one payer exactly as it was', () => {
        fc.assert(
            fc.property(fc.array(expense, { minLength: 1, maxLength: 8 }), (items) => {
                const single = items.map((item) => ({ ...item, payers: [{ userId: item.payers[0].userId, amount: item.amount }] }));
                const asBefore = computeGroupBalances({ memberIds: PEOPLE, transactions: single.map((item) => ({ payerId: item.payers[0].userId, amount: item.amount, deletedAt: null, splits: item.splits })), settlements: [] });
                const now = computeGroupBalances({ memberIds: PEOPLE, transactions: single.map(asTransaction), settlements: [] });
                expect(now).toEqual(asBefore);
            }),
            { numRuns: 1000 },
        );
    });
});

describe('payers, one by one', () => {
    it('reads who paid how much, one payer or several', () => {
        expect(paidBy({ payerId: 'asha', amount: 300_000 })).toEqual([{ userId: 'asha', amount: 300_000 }]);
        expect(paidBy({ payerId: 'ravi', amount: 300_000, payers: [{ userId: 'ravi', amount: 200_000 }, { userId: 'asha', amount: 100_000 }] })).toEqual([
            { userId: 'ravi', amount: 200_000 },
            { userId: 'asha', amount: 100_000 },
        ]);
        expect(paidByPerson({ payerId: 'ravi', amount: 300_000, payers: [{ userId: 'ravi', amount: 200_000 }, { userId: 'asha', amount: 100_000 }] }, 'asha')).toBe(100_000);
        expect(paidByPerson({ payerId: 'ravi', amount: 300_000 }, 'asha')).toBe(0);
    });

    it('names the main payer as whoever paid most, the first on a tie', () => {
        expect(mainPayer([{ userId: 'asha', amount: 100 }, { userId: 'ravi', amount: 200 }])).toBe('ravi');
        expect(mainPayer([{ userId: 'asha', amount: 150 }, { userId: 'ravi', amount: 150 }])).toBe('asha');
    });

    it('refuses parts that are not two or more members, each paying something, adding up', () => {
        const members = ['asha', 'ravi', 'meera'];
        expect(checkPayers(300, [{ userId: 'asha', amount: 100 }, { userId: 'ravi', amount: 200 }], members)).toBeNull();
        expect(checkPayers(300, [{ userId: 'asha', amount: 300 }], members)).toMatch(/at least two/);
        expect(checkPayers(300, [{ userId: 'asha', amount: 100 }, { userId: 'asha', amount: 200 }], members)).toMatch(/once/);
        expect(checkPayers(300, [{ userId: 'asha', amount: 100 }, { userId: 'zed', amount: 200 }], members)).toMatch(/in the group/);
        expect(checkPayers(300, [{ userId: 'asha', amount: 300 }, { userId: 'ravi', amount: 0 }], members)).toMatch(/paid something/);
        expect(checkPayers(300, [{ userId: 'asha', amount: 100 }, { userId: 'ravi', amount: 150 }], members)).toMatch(/adds up to 2.50, not 3.00/);
    });

    it('says who paid as one phrase, the main payer first', () => {
        const names: Record<string, string> = { asha: 'You', ravi: 'Ravi', meera: 'Meera' };
        expect(payersPhrase([{ userId: 'asha', amount: 100 }, { userId: 'ravi', amount: 200 }], (id) => names[id])).toBe('Ravi and You');
        expect(payersPhrase([{ userId: 'asha', amount: 100 }, { userId: 'ravi', amount: 200 }, { userId: 'meera', amount: 50 }], (id) => names[id])).toBe('Ravi, You and Meera');
    });
});
