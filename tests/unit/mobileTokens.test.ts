import { describe, expect, it } from 'vitest';
import { GLASS_THEMES, glassPalette, type GlassMode, type PaletteId, type Rgb } from '@/lib/glass/palette';
import { readable } from '../../apps/mobile/src/glass/uniforms';
import { staticTokensFor, tokensFor } from '../../apps/mobile/src/theme/tokens';

/*
 * The phone app's words, in every colour it offers (Phase 8, step 5). WCAG asks for 4.5 to 1. In
 * Static that holds on the page and its cards. In Liquid the liquid moves, so words that sit
 * straight on it are measured against each colour it is made of; its thin shining edge is left out.
 */
type Colour = [number, number, number, number];
const parse = (css: string): Colour => {
    if (css.startsWith('#')) return [...[1, 3, 5].map((i) => Number.parseInt(css.slice(i, i + 2), 16) / 255), 1] as Colour;
    const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
    return [r / 255, g / 255, b / 255, a];
};
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
function contrast(words: string, ground: Rgb): number {
    const [r, g, b, a] = parse(words);
    const seen: Rgb = [r * a + ground[0] * (1 - a), g * a + ground[1] * (1 - a), b * a + ground[2] * (1 - a)];
    const [hi, lo] = [luminance(seen), luminance(ground)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}
const rgb = (css: string): Rgb => parse(css).slice(0, 3) as unknown as Rgb;

const PALETTES = Object.keys(GLASS_THEMES) as PaletteId[];

describe.each(['light', 'dark'] as GlassMode[])('the phone app’s words (%s)', (mode) => {
    it('read on Static’s page and cards in every colour', () => {
        const faint = PALETTES.flatMap((id) => {
            const t = staticTokensFor(id, mode);
            const words = { fg: t.fg, fg2: t.fg2, fg3: t.fg3, muted: t.muted, onLiquid: t.onLiquid, moneyIn: t.moneyIn, moneyOut: t.moneyOut, danger: t.danger, accentText: t.accentText, accentOnLiquid: t.accentOnLiquid };
            return Object.entries(words).flatMap(([name, colour]) => [t.bg, t.card, t.bubble].filter((ground) => contrast(colour, rgb(ground)) < 4.5).map((ground) => `${id} ${name} on ${ground}: ${contrast(colour, rgb(ground)).toFixed(2)}`));
        });
        expect(faint).toEqual([]);
    });

    it('read straight on the liquid in every colour', () => {
        const faint = PALETTES.flatMap((id) => {
            const t = tokensFor(id, mode);
            const { a0, a1, c1, c2, light } = glassPalette(id, mode);
            return Object.entries({ a0, a1, c1: readable(c1, light), c2: readable(c2, light) }).flatMap(([part, ground]) =>
                Object.entries({ fg: t.fg, onLiquid: t.onLiquid, accentOnLiquid: t.accentOnLiquid })
                    .filter(([, colour]) => contrast(colour, ground) < 4.5)
                    .map(([name, colour]) => `${id} ${name} on ${part}: ${contrast(colour, ground).toFixed(2)}`));
        });
        expect(faint).toEqual([]);
    });
});
