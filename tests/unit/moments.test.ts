import { describe, expect, it } from 'vitest';
import { MOMENT_TIMING, settlementMoment, sparkRing } from '@/lib/moments';

describe('settlementMoment', () => {
    it('is square when a confirmed payment closes what was owed', () => {
        expect(settlementMoment(45_000, 45_000, true)).toBe('square');
        expect(settlementMoment(50_000, 45_000, true)).toBe('square');
        // Under a paisa left over is nothing left.
        expect(settlementMoment(44_999.5, 45_000, true)).toBe('square');
    });

    it('is money while only part is paid, or the other person has yet to confirm', () => {
        expect(settlementMoment(20_000, 45_000, true)).toBe('money');
        expect(settlementMoment(45_000, 45_000, false)).toBe('money');
    });
});

describe('sparkRing', () => {
    const ring = sparkRing(15);

    it('makes ten sparks by default, or as many as asked', () => {
        expect(ring).toHaveLength(10);
        expect(sparkRing(15, 6)).toHaveLength(6);
    });

    it('throws every spark clear of the coin, all the way round', () => {
        for (const spark of ring) expect(Math.hypot(spark.x, spark.y)).toBeGreaterThan(15 * 1.8);
        const angles = ring.map((spark) => Math.atan2(spark.y, spark.x));
        expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(Math.PI * 1.5);
        expect(ring.some((spark) => spark.y < 0) && ring.some((spark) => spark.y > 0)).toBe(true);
    });

    it('varies size and timing, with every third spark bright', () => {
        expect(new Set(ring.map((spark) => spark.size)).size).toBeGreaterThan(2);
        expect(new Set(ring.map((spark) => spark.delay))).toEqual(new Set([0, 40, 80]));
        expect(ring.filter((spark) => spark.bright)).toHaveLength(4);
    });

    it('draws the same ring every time, so both apps burst alike', () => {
        expect(sparkRing(15)).toEqual(ring);
    });
});

describe('MOMENT_TIMING', () => {
    it('lets the coin land before it turns, and bursts as the turn ends', () => {
        expect(MOMENT_TIMING.turnDelay).toBeLessThan(MOMENT_TIMING.burstDelay);
        expect(MOMENT_TIMING.burstDelay).toBeLessThanOrEqual(MOMENT_TIMING.turnDelay + MOMENT_TIMING.turn);
        expect(MOMENT_TIMING.hold.square).toBeGreaterThan(MOMENT_TIMING.hold.money);
        expect(MOMENT_TIMING.hold.money).toBeGreaterThan(MOMENT_TIMING.hold.done);
    });
});
