import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolveSplits } from '@/lib/expenseSplits';
import { lockedFromShares, planSplit, restPhrase, settleRestOn } from '@/lib/splitModel';

/*
 * Add expense's one split rule (the 29 November redesign), at random: tick who's in, type some
 * amounts, the rest shared equally. Whenever it says the split can be saved, the server's own
 * rules (resolveSplits) accept what it would send, to the paisa.
 */

const PEOPLE = ['asha', 'ravi', 'meera', 'kabir', 'nisha'];

const draft = fc
    .record({
        amount: fc.integer({ min: 1, max: 10_000_000 }),
        included: fc.subarray(PEOPLE, { minLength: 1 }),
        typed: fc.dictionary(fc.constantFrom(...PEOPLE), fc.integer({ min: 0, max: 5_000_000 }), { maxKeys: PEOPLE.length }),
    });

describe('the split as Add expense works it out', () => {
    it('adds up exactly, keeps what was typed, shares the rest within a paisa, and the server accepts it', () => {
        fc.assert(
            fc.property(draft, ({ amount, included, typed }) => {
                const plan = planSplit(amount, PEOPLE, included, typed);
                if (plan.problem) return;
                expect(plan.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(amount);
                for (const share of plan.shares) {
                    if (!included.includes(share.userId)) expect(share.amount).toBe(0);
                    else if (typed[share.userId] !== undefined) expect(share.amount).toBe(typed[share.userId]);
                }
                const rest = plan.shares.filter((share) => plan.sharingRest.includes(share.userId)).map((share) => share.amount);
                if (rest.length > 0) expect(Math.max(...rest) - Math.min(...rest)).toBeLessThanOrEqual(1);
                expect(plan.request).not.toBeNull();
                const resolved = resolveSplits(plan.request!, PEOPLE);
                expect(resolved.ok).toBe(true);
                if (resolved.ok) expect(Object.fromEntries(resolved.splits.filter((split) => split.amount > 0).map((split) => [split.userId, split.amount]))).toEqual(Object.fromEntries(plan.shares.filter((share) => share.amount > 0).map((share) => [share.userId, share.amount])));
            }),
            { numRuns: 3000 },
        );
    });

    it('says what is wrong instead: over, unplaced, nobody in, no amount', () => {
        fc.assert(
            fc.property(draft, ({ amount, included, typed }) => {
                const plan = planSplit(amount, PEOPLE, included, typed);
                const typedIn = included.filter((id) => typed[id] !== undefined).reduce((sum, id) => sum + typed[id], 0);
                const everyoneTyped = included.every((id) => typed[id] !== undefined);
                if (typedIn > amount) expect(plan.problem).toEqual({ kind: 'over', by: typedIn - amount });
                else if (everyoneTyped && typedIn < amount) expect(plan.problem).toEqual({ kind: 'unplaced', left: amount - typedIn });
                else expect(plan.problem).toBeNull();
            }),
            { numRuns: 3000 },
        );
        expect(planSplit(0, PEOPLE, PEOPLE, {}).problem).toEqual({ kind: 'no_amount' });
        expect(planSplit(100, PEOPLE, [], {}).problem).toEqual({ kind: 'none_in' });
    });

    it('fixes "left over" and "over" in one tap by moving it onto someone', () => {
        fc.assert(
            fc.property(draft, fc.constantFrom(...PEOPLE), ({ amount, included, typed }, who) => {
                const plan = planSplit(amount, PEOPLE, included, typed);
                if (plan.problem?.kind !== 'unplaced' || !included.includes(who)) return;
                const fixed = planSplit(amount, PEOPLE, included, settleRestOn(typed, plan, who));
                expect(fixed.problem).toBeNull();
            }),
            { numRuns: 2000 },
        );
    });
});

describe('the common cases, by hand', () => {
    it('nothing typed is an equal split, saved as one', () => {
        const plan = planSplit(120_000, PEOPLE, ['asha', 'ravi', 'meera'], {});
        expect(plan.request).toEqual({ amount: 120_000, splitType: 'equal', splitAmong: ['asha', 'ravi', 'meera'] });
        expect(plan.shares.filter((share) => share.amount > 0).map((share) => share.amount)).toEqual([40_000, 40_000, 40_000]);
    });

    it('two of four, one amount typed: the other takes the rest', () => {
        const plan = planSplit(120_000, PEOPLE, ['asha', 'ravi'], { ravi: 50_000 });
        expect(plan.shares.find((share) => share.userId === 'asha')?.amount).toBe(70_000);
        expect(plan.request).toEqual({ amount: 120_000, splitType: 'custom', splits: [{ userId: 'asha', amount: 70_000 }, { userId: 'ravi', amount: 50_000 }] });
    });

    it('says who takes the rest', () => {
        expect(restPhrase(['You'])).toBe('You take the rest');
        expect(restPhrase(['Meera'])).toBe('Meera takes the rest');
        expect(restPhrase(['You', 'Meera', 'Kabir'])).toBe('You, Meera and Kabir share the rest');
        expect(restPhrase([])).toBe('');
    });

    it('editing a saved split starts with every share but the last typed', () => {
        expect(lockedFromShares([{ userId: 'asha', amount: 70_000 }, { userId: 'ravi', amount: 50_000 }], false)).toEqual({ included: ['asha', 'ravi'], locked: { asha: 70_000 } });
        expect(lockedFromShares([{ userId: 'asha', amount: 60_000 }, { userId: 'ravi', amount: 60_000 }], true)).toEqual({ included: ['asha', 'ravi'], locked: {} });
    });
});
