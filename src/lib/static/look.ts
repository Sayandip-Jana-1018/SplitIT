/**
 * The Static look (docs/mobile/DESIGN-ENGINES.md): solid cards on a calm page, with one of eight
 * hand-picked accents. The same colours for the phone and, later, the website.
 *
 * Every pair of words and what they sit on reads at WCAG AA (4.5:1) or better, checked by
 * tests/unit/staticLook.test.ts. That is why an accent has more than one shade:
 * - `fill`: a filled button or the hero card, with `onFill` words on it;
 * - `ink`: words and icons in the accent, on the page and on cards;
 * - `bright`: where a hero's gradient runs to, and soft glows (never under words on its own).
 * The jewel tones carry white words; the warm brights (Tangerine, Champagne Gold) carry near-black
 * ones, which keeps them vivid instead of darkening them to rust.
 */
import { GLASS_THEMES, type PaletteId } from '../glass/palette';

export const ACCENT_IDS = ['tangerine', 'coral', 'rose', 'violet', 'cobalt', 'emerald', 'gold', 'graphite'] as const;
export type AccentId = (typeof ACCENT_IDS)[number];
export const DEFAULT_ACCENT: AccentId = 'tangerine';

export type StaticMode = 'light' | 'dark';

interface AccentShades {
    fill: string;
    onFill: string;
    ink: string;
    bright: string;
}

export interface Accent {
    name: string;
    /** For a small label, when the name is long. */
    short?: string;
    light: AccentShades;
    dark: AccentShades;
}

const WHITE = '#FFFFFF';

/** One set of shades for both modes, with the words in the accent lighter on dark cards. */
const both = (fill: string, onFill: string, inkLight: string, inkDark: string, bright: string): Pick<Accent, 'light' | 'dark'> => ({
    light: { fill, onFill, ink: inkLight, bright },
    dark: { fill, onFill, ink: inkDark, bright },
});

export const ACCENTS: Record<AccentId, Accent> = {
    tangerine: { name: 'Tangerine', ...both('#FF6A0D', '#1F0B00', '#B74901', '#FE8F5D', '#FFA571') },
    coral: { name: 'Coral', ...both('#D33B39', WHITE, '#CA3131', '#FE8B81', '#FF7269') },
    rose: { name: 'Rose', ...both('#CC397A', WHITE, '#C33072', '#FE83B1', '#FF67A4') },
    violet: { name: 'Violet', ...both('#8755DF', WHITE, '#7F4DD6', '#B99EFE', '#AE8AFF') },
    cobalt: { name: 'Cobalt', ...both('#2D6CE9', WHITE, '#2564E0', '#86B1FF', '#699DFF') },
    emerald: { name: 'Emerald', ...both('#018455', WHITE, '#027B50', '#5DCA95', '#02B477') },
    gold: { name: 'Champagne Gold', short: 'Champagne', ...both('#E3BF76', '#1A1408', '#8B6706', '#E9C57D', '#F4D392') },
    // Ink on paper in light mode; turned over (light on black) in dark mode.
    graphite: {
        name: 'Graphite',
        light: { fill: '#1F1F23', onFill: WHITE, ink: '#1F1F23', bright: '#55555E' },
        dark: { fill: '#EDEDF0', onFill: '#111113', ink: '#EDEDF0', bright: '#FFFFFF' },
    },
};

export function isAccent(id: string | null | undefined): id is AccentId {
    return (ACCENT_IDS as readonly string[]).includes(id ?? '');
}

/** Where each colourful accent sits on the colour wheel (OKLCH hue). */
const ACCENT_HUES: [AccentId, number][] = [
    ['tangerine', 44],
    ['coral', 26],
    ['rose', 358],
    ['violet', 296],
    ['cobalt', 262],
    ['emerald', 160],
];

/**
 * The accent nearest a Liquid colour, so the first time someone opens Static it still feels like
 * their app: golds and ambers become Champagne Gold, the quiet greys Graphite, the rest the
 * nearest hue (Ocean becomes Cobalt).
 */
export function accentNear(paletteId: PaletteId): AccentId {
    const { h, c } = GLASS_THEMES[paletteId];
    if (h >= 60 && h <= 100) return 'gold';
    if (c < 0.35) return 'graphite';
    const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    let nearest = ACCENT_HUES[0];
    for (const candidate of ACCENT_HUES) if (apart(candidate[1], h) < apart(nearest[1], h)) nearest = candidate;
    return nearest[0];
}

/** The page, its surfaces and its words. */
export interface StaticNeutrals {
    /** The page. */
    bg: string;
    /** A card on the page. */
    card: string;
    /** A card that floats above others: sheets, the tab bar, toasts. */
    raised: string;
    /** A control sitting inside a card: a chip, a field, a key. */
    inset: string;
    fg: string;
    fg2: string;
    fg3: string;
    muted: string;
    border: string;
    borderStrong: string;
    moneyIn: string;
    moneyOut: string;
    danger: string;
}

export const STATIC_NEUTRALS: Record<StaticMode, StaticNeutrals> = {
    light: {
        bg: '#F5F3EF',
        card: '#FFFFFF',
        raised: '#FFFFFF',
        inset: '#EFECE7',
        fg: '#17140F',
        fg2: '#4A453F',
        fg3: '#625C55',
        muted: '#716B64',
        border: 'rgba(23,20,15,0.08)',
        borderStrong: 'rgba(23,20,15,0.16)',
        moneyIn: '#0E7A45',
        moneyOut: '#C2364A',
        danger: '#C8102E',
    },
    dark: {
        bg: '#0C0C0E',
        card: '#161619',
        raised: '#1E1E22',
        inset: '#26262B',
        fg: '#F5F3F0',
        fg2: '#C9C6C1',
        fg3: '#A6A39E',
        muted: '#8A8885',
        border: 'rgba(255,255,255,0.07)',
        borderStrong: 'rgba(255,255,255,0.14)',
        moneyIn: '#3DD68C',
        moneyOut: '#FF7A85',
        danger: '#FF6B7D',
    },
};

/** `#RRGGBB` at an opacity, for tints and glows. */
export function withAlpha(hex: string, alpha: number): string {
    const value = Number.parseInt(hex.slice(1), 16);
    return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/**
 * Each category's own colour, Static's stand-in for photos: its tile is a soft wash of it, and its
 * share of a chart is drawn in it. Distinct hues, so neighbours in a list never look alike.
 */
const CATEGORY_COLOURS: Record<string, string> = {
    general: '#8E8A84',
    food: '#FF8A3D',
    groceries: '#22C55E',
    transport: '#3B82F6',
    fuel: '#EAB308',
    stay: '#8B5CF6',
    shopping: '#EC4899',
    tickets: '#14B8A6',
    entertainment: '#F43F5E',
    bills: '#6366F1',
    medical: '#06B6D4',
    other: '#A3A3A3',
    settlement: '#10B981',
};

export function categoryColour(category: string): string {
    return CATEGORY_COLOURS[category] ?? CATEGORY_COLOURS.general;
}

/** The colour a group's emoji suggests, for its cover: the sea for a beach, green for a camp. */
const EMOJI_COLOURS: Record<string, string> = {
    '🏖️': '#0EA5E9',
    '🏝️': '#14B8A6',
    '🌴': '#10B981',
    '🏠': '#F97316',
    '🏡': '#22C55E',
    '🏢': '#64748B',
    '✈️': '#3B82F6',
    '🚗': '#3B82F6',
    '🏔️': '#6366F1',
    '⛰️': '#6366F1',
    '🏕️': '#16A34A',
    '🍕': '#FF8A3D',
    '🍻': '#EAB308',
    '🎉': '#EC4899',
    '🎂': '#EC4899',
    '❤️': '#F43F5E',
    '💼': '#8B5CF6',
    '🎓': '#6366F1',
    '⚽': '#22C55E',
    '🎮': '#8B5CF6',
    '🛒': '#22C55E',
};

const COVER_FALLBACK = ['#FF8A3D', '#3B82F6', '#8B5CF6', '#10B981', '#EC4899', '#06B6D4', '#EAB308', '#F43F5E'];

/** A group's cover colour: from its emoji when known, otherwise always the same one for that group. */
export function coverColour(emoji: string, groupId: string): string {
    const known = EMOJI_COLOURS[emoji];
    if (known) return known;
    let hash = 0;
    for (const char of groupId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return COVER_FALLBACK[hash % COVER_FALLBACK.length];
}
