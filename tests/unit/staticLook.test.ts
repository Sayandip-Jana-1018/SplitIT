import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCENT_IDS, accentNear, ACCENTS, categoryColour, coverColour, DEFAULT_ACCENT, isAccent, STATIC_NEUTRALS, withAlpha, type StaticMode } from '@/lib/static/look';

/** WCAG 2 contrast between two `#RRGGBB` colours. */
function contrast(a: string, b: string): number {
    const luminance = (hex: string) => {
        const value = Number.parseInt(hex.slice(1), 16);
        const [r, g, bl] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
            const v = channel / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

const AA = 4.5;
const MODES: StaticMode[] = ['light', 'dark'];

describe('the Static look (docs/mobile/DESIGN-ENGINES.md)', () => {
    it.each(MODES)('every word colour reads at AA on the page and on both cards (%s)', (mode) => {
        const n = STATIC_NEUTRALS[mode];
        for (const word of [n.fg, n.fg2, n.fg3, n.muted, n.moneyIn, n.moneyOut, n.danger]) {
            for (const ground of [n.bg, n.card, n.raised]) expect(contrast(word, ground), `${word} on ${ground}`).toBeGreaterThanOrEqual(AA);
        }
    });

    it.each(MODES)('each of the eight accents reads at AA: on its fill, and as words on the page and cards (%s)', (mode) => {
        const n = STATIC_NEUTRALS[mode];
        expect(ACCENT_IDS).toHaveLength(8);
        for (const id of ACCENT_IDS) {
            const shades = ACCENTS[id][mode];
            expect(contrast(shades.onFill, shades.fill), `${id} words on its fill`).toBeGreaterThanOrEqual(AA);
            for (const ground of [n.bg, n.card, n.raised]) expect(contrast(shades.ink, ground), `${id} ink on ${ground}`).toBeGreaterThanOrEqual(AA);
        }
    });

    it('opens Static the first time in the accent nearest your Liquid colour', () => {
        expect(accentNear('ocean-breeze')).toBe('cobalt');
        expect(accentNear('noir-gold')).toBe('gold');
        expect(accentNear('champagne')).toBe('gold');
        expect(accentNear('graphite-mono')).toBe('graphite');
        expect(accentNear('amethyst-haze')).toBe('violet');
        expect(accentNear('solar-dusk')).toBe('tangerine');
        expect(accentNear('quantum-rose')).toBe('rose');
        expect(accentNear('emerald-glow')).toBe('emerald');
    });

    it('knows its accents, and makes tints of them', () => {
        // The references' orange, for anyone who never had a Liquid colour.
        expect(DEFAULT_ACCENT).toBe('tangerine');
        expect(isAccent('gold')).toBe(true);
        expect(isAccent('amber')).toBe(false);
        expect(isAccent(null)).toBe(false);
        expect(withAlpha('#FF6A0D', 0.12)).toBe('rgba(255,106,13,0.12)');
    });
});

describe('Static colour in place of photos', () => {
    it('gives every category a colour of its own, General for one it doesn’t know', () => {
        expect(categoryColour('food')).not.toBe(categoryColour('groceries'));
        expect(categoryColour('no-such-category')).toBe(categoryColour('general'));
    });

    it('takes a group’s cover from its emoji, or the same colour for that group every time', () => {
        expect(coverColour('🏖️', 'g1')).toBe('#0EA5E9');
        expect(coverColour('🦄', 'cgroup000000001')).toBe(coverColour('🦄', 'cgroup000000001'));
        expect(coverColour('🦄', 'cgroup000000001')).toMatch(/^#[0-9A-F]{6}$/);
    });
});

describe('the website draws Static in the phone’s colours', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/themes/static.css'), 'utf8');
    it.each(MODES)('every accent’s block carries look.ts’s fill, words and ink (%s)', (mode) => {
        for (const id of ACCENT_IDS) {
            const start = css.indexOf(`[data-theme='${mode}'][data-accent='${id}'] {`);
            expect(start, `${id} ${mode} block`).toBeGreaterThan(-1);
            const block = css.slice(start, css.indexOf('}', start));
            const shades = ACCENTS[id][mode];
            expect(block).toContain(`--accent-500: ${shades.fill};`);
            expect(block).toContain(`--on-accent: ${shades.onFill};`);
            expect(block).toContain(`--accent-strong: ${shades.ink};`);
        }
    });

    it.each(MODES)('the page and its words are look.ts’s neutrals (%s)', (mode) => {
        const start = css.indexOf(`html[data-engine='static'][data-theme='${mode}'] {`);
        const block = css.slice(start, css.indexOf('}', start));
        const n = STATIC_NEUTRALS[mode];
        for (const [name, value] of [['--bg-primary', n.bg], ['--surface-card', n.card], ['--fg-primary', n.fg], ['--fg-secondary', n.fg2], ['--fg-muted', n.muted], ['--money-in', n.moneyIn], ['--money-out', n.moneyOut]]) {
            expect(block, name).toContain(`${name}: ${value};`);
        }
    });
});
