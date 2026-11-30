import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GLASS_THEMES, oklchToSrgb, type PaletteId } from '@/lib/glass/palette';
import { AVATAR_PALETTE, avatarColour, categoryColour, coverColour, meshColours, NEUTRAL_RECIPE, staticNeutrals, withAlpha, type StaticMode } from '@/lib/static/look';

/** WCAG 2 contrast between two `#RRGGBB` colours. */
function contrast(a: string, b: string): number {
    const luminance = (hex: string) => {
        const value = Number.parseInt(hex.slice(1, 7), 16);
        const [r, g, bl] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
            const v = channel / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const hex = (L: number, C: number, h: number) =>
    `#${oklchToSrgb(L, C, h)
        .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
        .join('')}`;

const AA = 4.5;
const MODES: StaticMode[] = ['light', 'dark'];
const PALETTES = Object.keys(GLASS_THEMES) as PaletteId[];

describe('the Static look (docs/mobile/DESIGN-ENGINES.md)', () => {
    it.each(MODES)('every word colour reads at AA on the page and on both cards, in every palette (%s)', (mode) => {
        for (const id of PALETTES) {
            const n = staticNeutrals(id, mode);
            for (const word of [n.fg, n.fg2, n.fg3, n.muted, n.moneyIn, n.moneyOut, n.danger]) {
                for (const ground of [n.bg, n.card, n.raised]) expect(contrast(word, ground), `${id}: ${word} on ${ground}`).toBeGreaterThanOrEqual(AA);
            }
        }
    });

    it.each(MODES)('Liquid’s own accent words read at AA on Static’s page and cards too (%s)', (mode) => {
        for (const id of PALETTES) {
            const { h, c } = GLASS_THEMES[id];
            // tokens.ts accentText: the same words in both looks.
            const ink = mode === 'light' ? hex(0.45, 0.2 * c, h) : hex(0.82, 0.13 * c, h);
            const n = staticNeutrals(id, mode);
            for (const ground of [n.bg, n.card]) expect(contrast(ink, ground), `${id}: accent on ${ground}`).toBeGreaterThanOrEqual(AA);
        }
    });

    it('carries the palette: the page is tinted with its hue, the pools are its own colours', () => {
        expect(staticNeutrals('amethyst-haze', 'dark').bg).not.toBe(staticNeutrals('emerald-glow', 'dark').bg);
        const [fill, second, third] = meshColours('ocean');
        expect(new Set([fill, second, third]).size).toBe(3);
        for (const colour of meshColours('amethyst-haze')) expect(colour).toMatch(/^#[0-9A-F]{6}$/);
        expect(withAlpha('#FF6A0D', 0.12)).toBe('rgba(255,106,13,0.12)');
    });
});

describe('Static colour in place of photos', () => {
    it('gives every category a colour of its own, General for one it doesn’t know', () => {
        expect(categoryColour('food')).not.toBe(categoryColour('groceries'));
        expect(categoryColour('no-such-category')).toBe(categoryColour('general'));
    });

    it('gives each person’s initials a deep colour of their own, with white letters at AA', () => {
        for (const colour of AVATAR_PALETTE) expect(contrast('#ffffff', colour), colour).toBeGreaterThanOrEqual(AA);
        expect(avatarColour('Asha Sharma')).toBe(avatarColour('Asha Sharma'));
        expect(new Set(['Asha', 'Kabir', 'Meera', 'Ravi', 'Neha'].map(avatarColour)).size).toBeGreaterThan(1);
    });

    it('takes a group’s cover from its emoji, or the same colour for that group every time', () => {
        expect(coverColour('🏖️', 'g1')).toBe('#0EA5E9');
        expect(coverColour('🦄', 'cgroup000000001')).toBe(coverColour('🦄', 'cgroup000000001'));
        expect(coverColour('🦄', 'cgroup000000001')).toMatch(/^#[0-9A-F]{6}$/);
    });
});

describe('the website draws Static from the same numbers', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/themes/static.css'), 'utf8');
    const VARS = { bg: '--bg-primary', card: '--surface-card', inset: '--static-inset', fg: '--fg-primary', fg2: '--fg-secondary', fg3: '--fg-tertiary', muted: '--fg-muted' } as const;
    it.each(MODES)('each neutral is look.ts’s lightness and chroma on the palette’s hue (%s)', (mode) => {
        const start = css.indexOf(`html[data-engine='static'][data-theme='${mode}'] {`);
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start, css.indexOf('}', start));
        for (const [name, variable] of Object.entries(VARS)) {
            const [L, C] = NEUTRAL_RECIPE[mode][name as keyof typeof VARS];
            expect(block, variable).toContain(`${variable}: oklch(${L} calc(${C} * var(--c)) var(--h));`);
        }
    });
});
