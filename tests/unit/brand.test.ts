import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOGO_GOLD, LOGO_RUPEE, LOGO_TICK } from '@/lib/brand';

const accents = readFileSync(new URL('../../src/styles/themes/accents.css', import.meta.url), 'utf8');

/** Every point an absolute path (M, L, H, C, S) names, control points included, as [x, y]. */
function points(path: string): [number, number][] {
    const found: [number, number][] = [];
    let y = 0;
    for (const [, command, args] of path.matchAll(/([MLHCS])([^MLHCS]*)/g)) {
        const numbers = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
        if (command === 'H') {
            for (const x of numbers) found.push([x, y]);
            continue;
        }
        for (let index = 0; index + 1 < numbers.length; index += 2) found.push([numbers[index], numbers[index + 1]]);
        y = found[found.length - 1][1];
    }
    return found;
}

describe('the logo coin', () => {
    it('is the same gold on the phone as the website’s stylesheet', () => {
        const css = [1, 2, 3, 4].map((step) => accents.match(new RegExp(`--coin-${step}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1]?.toLowerCase());
        expect(css).toEqual([...LOGO_GOLD]);
    });

    it('keeps the rupee and the tick on the face, inside the rim', () => {
        for (const path of [LOGO_RUPEE, LOGO_TICK]) {
            const found = points(path);
            expect(found.length).toBeGreaterThan(2);
            for (const [x, y] of found) expect(Math.hypot(x - 256, y - 256)).toBeLessThan(150);
        }
    });
});
