import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * iOS zooms the page in when a text field under 16 px is tapped, and leaves it zoomed (2026-12-20:
 * every field for a share's amount was 15 px, so typing one pushed the whole app off to the right).
 * globals.css gives every field 16 px; this reads each field's own class and style for one that
 * goes below it, in sheets and panels a browser test may never open.
 */

const FIELD = /<(input|textarea|select)\b([\s\S]*?)\/?>\s*(?=[\n<{])/g;
const NOT_TEXT = /type="(?:checkbox|radio|range|file|hidden|color)"/;

/** The smallest a font-size can come out, in px: "15px", "1rem", "clamp(17px, …)", "var(--text-base)". */
function smallest(size: string, variables: Record<string, string>): number {
    const value = size.trim().replace(/var\((--[\w-]+)[^)]*\)/g, (_, name: string) => variables[name] ?? '0px');
    const first = /^(?:clamp|max)\(\s*([\d.]+)(px|rem)/.exec(value) ?? /^([\d.]+)(px|rem)?/.exec(value);
    if (!first) return 0; // inherit, smaller, calc(): nothing says it is large enough
    return Number(first[1]) * (first[2] === 'rem' ? 16 : 1);
}

/** Each class's font sizes in a stylesheet, whichever rule gives them. */
function sizesByClass(css: string): Map<string, string[]> {
    const sizes = new Map<string, string[]>();
    for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const size = /(?:^|[;\s])font-size:\s*([^;]+)/.exec(body)?.[1];
        // A placeholder's own size changes nothing for iOS.
        if (!size || selector.includes('::placeholder')) continue;
        for (const [, name] of selector.matchAll(/\.([\w-]+)(?=[^.\s>]*(?:,|\s*$))/g)) sizes.set(name, [...(sizes.get(name) ?? []), size]);
    }
    return sizes;
}

const variables = Object.fromEntries(
    globSync('src/{app,styles}/*.css').flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value])),
);

function tooSmall(file: string): string[] {
    const source = readFileSync(file, 'utf8');
    const sheet = /import styles from '([^']+)'/.exec(source)?.[1];
    const css = sheet ? sizesByClass(readFileSync(sheet.startsWith('@/') ? sheet.replace('@/', 'src/') : join(dirname(file), sheet), 'utf8')) : new Map<string, string[]>();
    const found: string[] = [];
    for (const match of source.matchAll(FIELD)) {
        const [, tag, attributes] = match;
        if (NOT_TEXT.test(attributes)) continue;
        const where = `${file.replaceAll('\\', '/')}:${source.slice(0, match.index).split('\n').length} <${tag}>`;
        for (const [, name] of attributes.matchAll(/styles\.(\w+)/g)) {
            for (const size of css.get(name) ?? []) if (smallest(size, variables) < 16) found.push(`${where} .${name} is ${size}`);
        }
        for (const [, size] of attributes.matchAll(/fontSize:\s*['"]?([\w.]+)/g)) if (smallest(size, variables) < 16) found.push(`${where} style is ${size}`);
        if (/\bfont:\s*['"]/.test(attributes)) found.push(`${where} sets its whole font inline: set the size, 16 or more`);
    }
    return found;
}

describe('text fields on an iPhone', () => {
    const files = globSync('src/**/*.tsx').filter((file) => /<(?:input|textarea|select)\b/.test(readFileSync(file, 'utf8')));

    it('finds the fields to check', () => {
        expect(files.length).toBeGreaterThan(10);
        expect(readFileSync('src/app/globals.css', 'utf8')).toMatch(/input,\s*textarea,\s*select \{[^}]*font-size: 16px/);
    });

    it('never has one under 16 px, which iOS would zoom in on and stay', () => {
        expect(files.flatMap(tooSmall)).toEqual([]);
    });

    it('would catch one', () => {
        expect(smallest('15px', {})).toBe(15);
        expect(smallest('0.9rem', {})).toBeCloseTo(14.4);
        expect(smallest('clamp(17px, 5vw, 40px)', {})).toBe(17);
        expect(smallest('var(--small)', { '--small': '13px' })).toBe(13);
        expect(smallest('inherit', {})).toBe(0);
        expect(sizesByClass('.a .input, .b { font-size: 15px; } .input::placeholder { font-size: 9px; }')).toEqual(new Map([['input', ['15px']], ['b', ['15px']]]));
    });
});
