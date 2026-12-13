/**
 * The struck parts of a coin or a badge drawn face on (docs/mobile/ROADMAP.md, Phase 7 step 4), for
 * the website's SVG and the phone's alike, in the logo's own box (src/lib/brand.ts): a rim of radius
 * 186 about (256, 256) and a face of 150.
 */
export const MEDAL = { centre: 256, rim: 186, face: 150, line: 136 } as const;

const round = (value: number) => Math.round(value * 10) / 10;

/** The beads round the rim, as points: the ones the glass coin's shader strikes. */
export const BEADS: readonly { x: number; y: number }[] = Array.from({ length: 48 }, (_, index) => {
    const angle = (index / 48) * Math.PI * 2;
    return { x: round(MEDAL.centre + Math.cos(angle) * 168), y: round(MEDAL.centre + Math.sin(angle) * 168) };
});

/** The ring that fills as a badge comes closer: its radius, its width and its whole length. */
export const RING = { radius: 172, width: 22, length: round(2 * Math.PI * 172) } as const;

/** How much of that ring to leave empty for `have` of `need`. */
export const ringLeft = (have: number, need: number): number => round(RING.length * (1 - Math.min(1, Math.max(0, have / Math.max(1, need)))));

/** The turn to a new level's coin, in milliseconds: slower than a payment's, as it is the rare one. */
export const LEVEL_TURN = { delay: 500, turn: 1100, burst: 1100 } as const;
