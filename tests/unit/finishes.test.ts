import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finishMetal, finishOf, FINISHES, FINISH_IDS, isFinish } from '@/lib/finishes';
import { COIN_FS } from '@/lib/glass/shaders';

const css = readFileSync(new URL('../../src/styles/themes/finishes.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../../src/app/layout.tsx', import.meta.url), 'utf8');

const channel = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => [1, 3, 5].map((at) => channel(Number.parseInt(hex.slice(at, at + 2), 16) / 255)).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a: string, b: string) => {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
};
/** Half way between two colours, as the face's shading passes under its number. */
const between = (a: string, b: string) => `#${[1, 3, 5].map((at) => Math.round((Number.parseInt(a.slice(at, at + 2), 16) + Number.parseInt(b.slice(at, at + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')}`;

describe('coin finishes', () => {
    it('are the same colours in the website’s stylesheet', () => {
        for (const { id, colours } of FINISHES) {
            const block = css.match(new RegExp(`\\[data-finish='${id}'\\] \\{([^}]*)\\}`))?.[1] ?? '';
            const value = (name: string) => block.match(new RegExp(`--finish-${name}: ([^;]+);`))?.[1];
            if (!colours) {
                expect([1, 2, 3, 4].map((step) => value(String(step)))).toEqual(['var(--coin-1)', 'var(--coin-2)', 'var(--coin-3)', 'var(--coin-4)']);
                continue;
            }
            expect([1, 2, 3, 4].map((step) => value(String(step)))).toEqual([...colours.metal]);
            expect([value('face-1'), value('face-2')]).toEqual([...colours.face]);
            expect([value('ink'), value('flat'), value('flat-ink'), value('line')]).toEqual([colours.ink, colours.flat, colours.flatInk, colours.line]);
        }
    });

    it('can be read: the number on the face, and on Static’s flat medallion', () => {
        for (const { id, colours } of FINISHES) {
            if (!colours) continue;
            expect(contrast(between(...colours.face), colours.ink), `${id}'s face`).toBeGreaterThan(4.5);
            expect(contrast(colours.flat, colours.flatInk), `${id}'s medallion`).toBeGreaterThan(4.5);
        }
    });

    it('a name this version doesn’t know is the classic coin', () => {
        expect(FINISHES.map((finish) => finish.id)).toEqual([...FINISH_IDS]);
        expect(finishOf('platinum').id).toBe('classic');
        expect(finishOf(null).id).toBe('classic');
        expect(isFinish('pearl')).toBe(true);
        expect(isFinish(7)).toBe(false);
    });

    it('the glass coins’ metal goes from dark to bright, and the classic coin keeps the palette’s', () => {
        expect(finishMetal('classic').amount).toBe(0);
        for (const id of FINISH_IDS.filter((each) => each !== 'classic')) {
            const { low, high, amount } = finishMetal(id);
            expect(amount).toBeGreaterThanOrEqual(1);
            expect([...low, ...high].every((part) => part >= 0 && part <= 1)).toBe(true);
            expect(high.reduce((sum, part) => sum + part)).toBeGreaterThan(low.reduce((sum, part) => sum + part) + 0.8);
        }
        expect(COIN_FS).toContain('shine=mix(shine,mix(uMLo');
    });

    it('is put on before the first paint', () => {
        expect(layout).toContain("s.getItem('SplitX-finish')");
        expect(layout).toContain("d.setAttribute('data-finish',f)");
    });
});
