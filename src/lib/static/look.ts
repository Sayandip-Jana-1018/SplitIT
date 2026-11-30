/**
 * The Static look (docs/mobile/DESIGN-ENGINES.md): solid cards over a still version of the liquid,
 * in exactly the colours Liquid uses. One colour choice serves both looks (the 16 palettes and the
 * blends), so switching between them keeps the app's colour and only changes how it is drawn.
 *
 * - The page, cards and words are neutrals with a whisper of the palette's hue (a blend's page hue
 *   for a blend), so the whole page carries the colour quietly.
 * - The page behind the cards is the liquid frozen: soft pools of the palette's own colours.
 * - Filled buttons, the hero card and accent words are the palette's own accent, as in Liquid.
 *
 * Every word reads at WCAG AA (4.5:1) or better on every page and card in every palette, checked by
 * tests/unit/staticLook.test.ts. The website draws the same from the same numbers (static.css).
 */
import { GLASS_THEMES, oklchToSrgb, type PaletteId } from '../glass/palette';

export type StaticMode = 'light' | 'dark';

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

/** Lightness and chroma (before the palette's own strength) of each neutral. */
export const NEUTRAL_RECIPE: Record<StaticMode, Record<'bg' | 'card' | 'raised' | 'inset' | 'fg' | 'fg2' | 'fg3' | 'muted', [number, number]>> = {
    light: { bg: [0.965, 0.018], card: [0.995, 0.005], raised: [0.998, 0.004], inset: [0.94, 0.02], fg: [0.21, 0.03], fg2: [0.37, 0.03], fg3: [0.45, 0.025], muted: [0.5, 0.02] },
    dark: { bg: [0.16, 0.024], card: [0.215, 0.026], raised: [0.25, 0.028], inset: [0.285, 0.03], fg: [0.97, 0.008], fg2: [0.86, 0.016], fg3: [0.78, 0.016], muted: [0.71, 0.016] },
};

/** `#RRGGBB` for an OKLCH colour, held inside the screen's colours. */
function hexOf(L: number, C: number, h: number): string {
    const to255 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
    return `#${oklchToSrgb(L, C, h)
        .map((v) => to255(v).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()}`;
}

/** The hue the page is tinted with, and how strongly: a blend's page hue, or the palette's own. */
function pageHue(paletteId: PaletteId): { h: number; k: number } {
    const theme = GLASS_THEMES[paletteId];
    if (theme.blend) return { h: theme.blend.base.h, k: Math.min(1, theme.blend.base.c / 0.08) };
    return { h: theme.h, k: theme.c };
}

export function staticNeutrals(paletteId: PaletteId, mode: StaticMode): StaticNeutrals {
    const { h, k } = pageHue(paletteId);
    const r = NEUTRAL_RECIPE[mode];
    const tone = (name: keyof typeof r) => hexOf(r[name][0], r[name][1] * k, h);
    const fg = tone('fg');
    const dark = mode === 'dark';
    return {
        bg: tone('bg'),
        card: tone('card'),
        raised: tone('raised'),
        inset: tone('inset'),
        fg,
        fg2: tone('fg2'),
        fg3: tone('fg3'),
        muted: tone('muted'),
        border: dark ? 'rgba(255,255,255,0.08)' : withAlpha(fg, 0.08),
        borderStrong: dark ? 'rgba(255,255,255,0.15)' : withAlpha(fg, 0.16),
        moneyIn: dark ? '#3DD68C' : '#0E7A45',
        moneyOut: dark ? '#FF7A85' : '#C2364A',
        danger: dark ? '#FF6B7D' : '#C8102E',
    };
}

/**
 * The liquid frozen: three colours for the soft pools behind Static's cards, the same the liquid
 * flows with. A blend's own two floating colours; one colour's hue a little either way.
 */
export function meshColours(paletteId: PaletteId): [string, string, string] {
    const theme = GLASS_THEMES[paletteId];
    const fill = hexOf(theme.l, 0.2 * theme.c, theme.h);
    if (theme.blend) {
        const [a, b] = theme.blend.blobs;
        return [fill, hexOf(a.l, a.c, a.h), hexOf(b.l, b.c, b.h)];
    }
    return [fill, hexOf(0.74, 0.15 * theme.c, theme.h + 38), hexOf(0.66, 0.17 * theme.c, theme.h - 34)];
}

/** `#RRGGBB` at an opacity, for tints and glows. */
export function withAlpha(hex: string, alpha: number): string {
    const value = Number.parseInt(hex.slice(1, 7), 16);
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

/** Deep tones for a person's initials in Static, each carrying white letters at AA: one per person, always the same. */
const AVATAR_COLOURS = ['#C2410C', '#1D4ED8', '#7C3AED', '#047857', '#BE185D', '#0E7490', '#A16207', '#BE123C'];

export function avatarColour(name: string): string {
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return AVATAR_COLOURS[hash % AVATAR_COLOURS.length];
}

export const AVATAR_PALETTE: readonly string[] = AVATAR_COLOURS;
