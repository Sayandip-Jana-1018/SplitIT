/**
 * Coin finishes (docs/mobile/ROADMAP.md, Phase 7 step 4): how your own coin is struck, on the
 * website and the phone alike. Each one opens at a level, and the one you choose is worn by the
 * glass coins and by the coin a money moment turns over. The logo's coin never changes
 * (src/lib/brand.ts), nor does the picture of a trip you share.
 *
 * The website draws with the same colours from src/styles/themes/finishes.css; a test keeps the two
 * alike (tests/unit/finishes.test.ts).
 */
import { LOGO_GOLD } from '@/lib/brand';

export const FINISH_IDS = ['classic', 'gold', 'rose', 'black', 'pearl'] as const;
export type FinishId = (typeof FINISH_IDS)[number];

interface FinishColours {
    /** The rim, light to deep and back to light. */
    metal: readonly [string, string, string, string];
    /** The face, lit from the top left. */
    face: readonly [string, string];
    /** What's struck into the face. */
    ink: string;
    /** Static's flat medallion: its one colour, what's written on it, and its fine inner line. */
    flat: string;
    flatInk: string;
    line: string;
}

export interface CoinFinish {
    id: FinishId;
    name: string;
    /** The level that opens it. */
    level: number;
    /** Null for the classic coin, whose face is your palette's own colour. */
    colours: FinishColours | null;
}

export const FINISHES: readonly CoinFinish[] = [
    { id: 'classic', name: 'Classic', level: 1, colours: null },
    {
        id: 'gold',
        name: 'Gold',
        level: 2,
        colours: { metal: LOGO_GOLD, face: ['#f9dd92', '#cf9526'], ink: '#4a3208', flat: '#e7b64c', flatInk: '#3a2705', line: '#fff1c4' },
    },
    {
        id: 'rose',
        name: 'Rose gold',
        level: 4,
        colours: { metal: ['#ffeae2', '#f3b8a2', '#b76e5a', '#f8cdbd'], face: ['#f6c4b2', '#b9705b'], ink: '#3f1a12', flat: '#e3a792', flatInk: '#3f1a12', line: '#ffe3da' },
    },
    {
        id: 'black',
        name: 'Black and gold',
        level: 6,
        colours: { metal: LOGO_GOLD, face: ['#34323a', '#0c0b0e'], ink: '#ffd978', flat: '#1c1b1f', flatInk: '#ffd978', line: '#ffd978' },
    },
    {
        id: 'pearl',
        name: 'Pearl',
        level: 8,
        colours: { metal: ['#ffffff', '#e9e4f2', '#b9b3c9', '#fdf8ff'], face: ['#ffffff', '#d5cde4'], ink: '#4b4560', flat: '#ebe6f4', flatInk: '#453f5a', line: '#ffffff' },
    },
];

const BY_ID = new Map<string, CoinFinish>(FINISHES.map((finish) => [finish.id, finish]));

export const isFinish = (value: unknown): value is FinishId => typeof value === 'string' && BY_ID.has(value);

/** The finish of that name, or the classic coin for a name this version doesn't know. */
export const finishOf = (id: string | null | undefined): CoinFinish => BY_ID.get(id ?? '') ?? FINISHES[0];

/**
 * The metal the glass coins' shader shines with: its darkest and its brightest, as red, green and
 * blue from 0 to 1, and how far it replaces the palette's own metal: 0 leaves the classic coin, 1 is
 * the finish, and more than 1 holds its brightness to a narrower band of the light.
 */
export function finishMetal(id: string | null | undefined): { low: number[]; high: number[]; amount: number } {
    const { id: known, colours } = finishOf(id);
    if (!colours) return { low: [0, 0, 0], high: [0, 0, 0], amount: 0 };
    const part = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    const rgb = (hex: string, by = 1) => [1, 3, 5].map((at) => part(hex, at) * by);
    // Black and gold is black metal that catches gold where the light falls.
    if (known === 'black') return { low: rgb(colours.face[1]), high: rgb(colours.metal[1]), amount: 2.6 };
    return { low: rgb(colours.metal[2], 0.62), high: rgb(colours.metal[0]), amount: 1 };
}
