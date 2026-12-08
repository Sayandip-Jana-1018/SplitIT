/**
 * Moments: how SplitIT answers when money moves, the same on the website and the phone
 * (docs/mobile/ROADMAP.md, Phase 7 step 1). Celebrated in proportion, so the rare ones stay special:
 * - done: something saved that isn't money: the plain pill and its check;
 * - money: an expense added, a payment recorded: a small coin turns over from ₹ to ✓;
 * - square: a settlement that closes everything between two people: the coin turns and a ring of
 *   sparks bursts once.
 * Static shows a flat medallion instead of the metal coin; Reduce Motion shows the ✓ at once, no burst.
 */

export type MomentLevel = 'money' | 'square';

/** Under a paisa left is nothing left. */
const SQUARE = 1;

/**
 * What a settlement is celebrated as: square when it is confirmed (the money is in, or the cash was
 * handed over and taken) and leaves nothing of what was owed; money while it is only part of it, or
 * still waits for the other person to say it arrived.
 */
export function settlementMoment(paid: number, owed: number, confirmed: boolean): MomentLevel {
    return confirmed && owed - paid < SQUARE ? 'square' : 'money';
}

/** The timings, in milliseconds, both apps move by. */
export const MOMENT_TIMING = {
    /** The coin waits for the pill to land before it turns. */
    turnDelay: 180,
    turn: 620,
    /** The sparks leave as the coin shows its ✓. */
    burstDelay: 460,
    burst: 900,
    /** How long the pill stays. */
    hold: { done: 2600, money: 3200, square: 4000 },
} as const;

export interface Spark {
    /** From the coin's centre, in the same units as its radius. */
    x: number;
    y: number;
    size: number;
    /** After the burst begins, in milliseconds. */
    delay: number;
    /** Every third spark is the brighter tint of the accent. */
    bright: boolean;
}

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * The ring of sparks around a coin of `radius`: evenly round it, each a little nearer or further,
 * larger or smaller, and a few milliseconds apart, so it reads as a burst and not a clock face.
 */
export function sparkRing(radius: number, count = 10): Spark[] {
    return Array.from({ length: count }, (_, index) => {
        const angle = (index / count) * Math.PI * 2 - Math.PI / 2 + (index % 2 ? 0.16 : -0.1);
        const reach = radius * (1.9 + (index % 3) * 0.35);
        return {
            x: round(Math.cos(angle) * reach),
            y: round(Math.sin(angle) * reach),
            size: round(radius * (0.22 + (index % 4) * 0.06)),
            delay: (index % 3) * 40,
            bright: index % 3 === 0,
        };
    });
}
