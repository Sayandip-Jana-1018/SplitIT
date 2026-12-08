import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { daysBetween, findRepeating, isDateKey, isRepeat, occurrence, repeatPhrase, sameName, scaleParts, type PastExpense } from '@/lib/recurring';

describe('occurrence', () => {
    it('counts months from the first day, so a 31st comes back after a short month', () => {
        const days = [0, 1, 2, 3, 4, 5].map((i) => occurrence('2026-08-31', 'month', i));
        expect(days).toEqual(['2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31']);
        expect(occurrence('2027-01-31', 'month', 1)).toBe('2027-02-28');
        expect(occurrence('2028-01-31', 'month', 1)).toBe('2028-02-29');
    });

    it('steps weeks by seven days across months and years', () => {
        expect(occurrence('2026-12-28', 'week', 1)).toBe('2027-01-04');
        expect(occurrence('2026-12-07', 'week', 52)).toBe('2027-12-06');
    });

    it('keeps the 29th of February on the 28th in other years', () => {
        expect(occurrence('2028-02-29', 'year', 1)).toBe('2029-02-28');
        expect(occurrence('2028-02-29', 'year', 4)).toBe('2032-02-29');
    });

    it('always moves forward, and never further than one repeat at a time', () => {
        fc.assert(fc.property(
            fc.date({ min: new Date('2020-01-01'), max: new Date('2035-12-31'), noInvalidDate: true }),
            fc.constantFrom('week' as const, 'month' as const, 'year' as const),
            fc.integer({ min: 0, max: 120 }),
            (start, every, index) => {
                const startsOn = start.toISOString().slice(0, 10);
                const a = occurrence(startsOn, every, index);
                const b = occurrence(startsOn, every, index + 1);
                const gap = daysBetween(a, b);
                expect(isDateKey(a) && isDateKey(b)).toBe(true);
                if (every === 'week') expect(gap).toBe(7);
                if (every === 'month') expect([28, 29, 30, 31]).toContain(gap);
                if (every === 'year') expect([365, 366]).toContain(gap);
            },
        ));
    });
});

describe('isDateKey', () => {
    it('knows real days', () => {
        expect(isDateKey('2026-02-28')).toBe(true);
        expect(isDateKey('2026-02-29')).toBe(false);
        expect(isDateKey('2026-2-28')).toBe(false);
        expect(isDateKey('yesterday')).toBe(false);
    });
});

describe('isRepeat', () => {
    it('names the three repeats and nothing else', () => {
        for (const value of ['week', 'month', 'year']) expect(isRepeat(value)).toBe(true);
        for (const value of ['never', 'Month', 'day', '', null, undefined, 1, ['month']]) expect(isRepeat(value)).toBe(false);
    });
});

describe('repeatPhrase', () => {
    it('says when it comes round', () => {
        expect(repeatPhrase('2026-12-01', 'month')).toBe('on the 1st');
        expect(repeatPhrase('2026-12-31', 'month')).toBe("on the 31st (or the month's last day)");
        expect(repeatPhrase('2026-12-07', 'week')).toBe('every Monday');
        expect(repeatPhrase('2026-03-14', 'year')).toBe('every year on 14 March');
    });
});

describe('scaleParts', () => {
    it('keeps proportions and adds up to the paisa', () => {
        expect(scaleParts([{ userId: 'a', amount: 50_000 }, { userId: 'b', amount: 25_000 }], 90_000)).toEqual([
            { userId: 'a', amount: 60_000 },
            { userId: 'b', amount: 30_000 },
        ]);
        expect(scaleParts([{ userId: 'a', amount: 1 }, { userId: 'b', amount: 1 }, { userId: 'c', amount: 1 }], 100).map((p) => p.amount)).toEqual([34, 33, 33]);
    });

    it('always adds up to the new total, with no negative share', () => {
        fc.assert(fc.property(
            fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 12 }),
            fc.integer({ min: 1, max: 100_000_000 }),
            (amounts, total) => {
                const scaled = scaleParts(amounts.map((amount, i) => ({ userId: `u${i}`, amount })), total);
                expect(scaled.reduce((sum, part) => sum + part.amount, 0)).toBe(total);
                expect(scaled.every((part) => part.amount >= 0 && Number.isInteger(part.amount))).toBe(true);
            },
        ));
    });
});

describe('sameName', () => {
    it('reads "Netflix (Dec)" and "netflix" as one', () => {
        expect(sameName('Netflix (Dec)')).toBe(sameName('netflix'));
        expect(sameName('Rent - November 2026')).toBe('rent');
    });
});

describe('findRepeating', () => {
    const at = (date: string, amount: number, title = 'Netflix', groupId: string | null = null): PastExpense => ({ title, amount, date, groupId, category: 'entertainment' });

    it('spots a monthly subscription and says when it is next due', () => {
        const found = findRepeating([at('2026-10-05', 64_900), at('2026-11-05', 64_900), at('2026-12-05', 64_900)], '2026-12-07');
        expect(found).toEqual([{ title: 'Netflix', amount: 64_900, every: 'month', groupId: null, category: 'entertainment', nextOn: '2027-01-05', seen: 3 }]);
    });

    it('spots rent in a group, with the amount changing a little', () => {
        const found = findRepeating([at('2026-10-01', 1_800_000, 'Rent', 'flat'), at('2026-11-01', 1_850_000, 'Rent Nov', 'flat')], '2026-11-20');
        expect(found[0]).toMatchObject({ every: 'month', groupId: 'flat', amount: 1_850_000, nextOn: '2026-12-01' });
    });

    it('needs three weeks for a weekly one, and ignores one-offs', () => {
        expect(findRepeating([at('2026-11-23', 30_000, 'Maid'), at('2026-11-30', 30_000, 'Maid')], '2026-12-01')).toEqual([]);
        expect(findRepeating([at('2026-11-16', 30_000, 'Maid'), at('2026-11-23', 30_000, 'Maid'), at('2026-11-30', 30_000, 'Maid')], '2026-12-01')[0])
            .toMatchObject({ every: 'week', nextOn: '2026-12-07' });
        expect(findRepeating([at('2026-11-02', 50_000, 'Dinner'), at('2026-11-20', 50_000, 'Dinner')], '2026-12-01')).toEqual([]);
    });

    it('drops one that stopped, one with a different amount, and one already repeating', () => {
        expect(findRepeating([at('2026-06-05', 64_900), at('2026-07-05', 64_900)], '2026-12-07')).toEqual([]);
        expect(findRepeating([at('2026-11-05', 19_900), at('2026-12-05', 64_900)], '2026-12-07')).toEqual([]);
        expect(findRepeating([at('2026-11-05', 64_900), at('2026-12-05', 64_900)], '2026-12-07', ({ name }) => name === 'netflix')).toEqual([]);
    });

    it('keeps personal and group spending apart', () => {
        const found = findRepeating([at('2026-11-05', 64_900, 'Netflix', 'flat'), at('2026-12-05', 64_900, 'Netflix', null)], '2026-12-07');
        expect(found).toEqual([]);
    });
});
