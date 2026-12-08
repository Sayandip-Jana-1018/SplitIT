import { describe, expect, it } from 'vitest';
import { balanceWords, expenseSum, nearestPoint, plotJourney, sinceSquareStart } from '@/lib/journey';

const money = (paise: number) => `₹${paise / 100}`;

describe('sinceSquareStart', () => {
    it('begins just after the last time the balance was square', () => {
        // owe 3, square, owe 2, owed 4: since square is the last two steps
        expect(sinceSquareStart([-300, 0, -200, 400])).toBe(2);
    });

    it('when square now, shows the stretch that ended in squaring up', () => {
        expect(sinceSquareStart([-300, 0, -200, 0])).toBe(2);
        expect(sinceSquareStart([500, 0])).toBe(0);
    });

    it('never square before: every step', () => {
        expect(sinceSquareStart([-300, -100, 250])).toBe(0);
        expect(sinceSquareStart([700])).toBe(0);
        expect(sinceSquareStart([])).toBe(0);
    });

    it('counts under a paisa either way as square', () => {
        expect(sinceSquareStart([100, 0.4, -50])).toBe(2);
    });
});

describe('expenseSum', () => {
    it('someone else paid: who, the whole bill, and your share', () => {
        expect(expenseSum({ total: 120_000, paid: 0, share: 30_000, payers: 'Ravi' }, money)).toBe('Ravi paid ₹1200 · your share ₹300');
    });

    it('you paid it all, in the split or not', () => {
        expect(expenseSum({ total: 120_000, paid: 120_000, share: 30_000, payers: 'You' }, money)).toBe('You paid ₹1200 · your share ₹300');
        expect(expenseSum({ total: 90_000, paid: 90_000, share: 0, payers: 'You' }, money)).toBe("You paid ₹900 · you're not in the split");
    });

    it('you paid part of it, with others', () => {
        expect(expenseSum({ total: 90_000, paid: 50_000, share: 30_000, payers: 'You and Ravi' }, money)).toBe('You paid ₹500 of ₹900 · your share ₹300');
    });

    it('names someone even when the payer is not known', () => {
        expect(expenseSum({ total: 600, paid: 0, share: 200, payers: '' }, money)).toBe('Someone paid ₹6 · your share ₹2');
    });
});

describe('balanceWords', () => {
    it('says who owes whom, or square', () => {
        expect(balanceWords(90_000, money)).toBe("You're owed ₹900");
        expect(balanceWords(-30_000, money)).toBe('You owe ₹300');
        expect(balanceWords(0, money)).toBe('All square');
        expect(balanceWords(0.5, money)).toBe('All square');
    });
});

describe('plotJourney', () => {
    const box = { width: 300, height: 200, padX: 10, padY: 20 };

    it('spreads the points evenly across, start to end', () => {
        const { points } = plotJourney([0, 500, -500], box);
        expect(points.map((point) => point.x)).toEqual([10, 150, 290]);
    });

    it('keeps zero in view between the highest and the lowest point', () => {
        const { points, zeroY } = plotJourney([0, 500, -500], box);
        expect(points[1].y).toBeLessThan(zeroY);
        expect(points[2].y).toBeGreaterThan(zeroY);
        expect(points[0].y).toBeCloseTo(zeroY);
        for (const point of points) {
            expect(point.y).toBeGreaterThanOrEqual(box.padY);
            expect(point.y).toBeLessThanOrEqual(box.height - box.padY);
        }
    });

    it('shows zero even when you were only ever owed', () => {
        const { points, zeroY } = plotJourney([300, 900], box);
        expect(zeroY).toBeGreaterThan(points[0].y);
        expect(zeroY).toBeLessThanOrEqual(box.height - box.padY);
    });

    it('puts a line that never leaves zero across the middle, and a lone point in the centre', () => {
        const flat = plotJourney([0, 0], box);
        expect(flat.zeroY).toBeCloseTo(100);
        const lone = plotJourney([400], box);
        expect(lone.points[0].x).toBe(150);
    });
});

describe('nearestPoint', () => {
    it('finds the point nearest across to a tap', () => {
        const points = [{ x: 10 }, { x: 150 }, { x: 290 }];
        expect(nearestPoint(points, 0)).toBe(0);
        expect(nearestPoint(points, 200)).toBe(1);
        expect(nearestPoint(points, 999)).toBe(2);
        expect(nearestPoint([], 50)).toBe(-1);
    });
});
