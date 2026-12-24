import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { breakageOf, OFFLINE_CACHE, partMissing } from '@/lib/pageRecovery';

// What a broken page does next (src/app/error.tsx): a new version is loaded once; a lost connection
// is said to be one, not "a newer version"; anything else is the page's own fault.

const chunk = Object.assign(new Error('Failed to load chunk /_next/static/chunks/x.js from module 1'), { name: 'ChunkLoadError' });
const mixed = new Error('Minified React error #418; visit https://react.dev/errors/418');
const own = new TypeError('Cannot read properties of undefined');
const fresh = { online: true, reloadedAlready: false };

describe('a page that broke', () => {
    it('loads a new version once', () => {
        expect(breakageOf(chunk, fresh)).toBe('new_version');
        expect(breakageOf(mixed, fresh)).toBe('new_version');
        expect(breakageOf(chunk, { ...fresh, reloadedAlready: true })).toBe('no_connection');
        expect(breakageOf(mixed, { ...fresh, reloadedAlready: true })).toBe('broken');
    });

    it('waits for the connection when there is none', () => {
        expect(breakageOf(chunk, { ...fresh, online: false })).toBe('no_connection');
        expect(breakageOf(mixed, { ...fresh, online: false })).toBe('broken');
    });

    it('owns up to its own faults', () => {
        expect(breakageOf(own, fresh)).toBe('broken');
    });

    it('knows a missing part in every browser’s words', () => {
        for (const said of ['Failed to fetch dynamically imported module: https://a/b.js', 'Importing a module script failed.', 'Loading chunk 12 failed.']) expect(partMissing(said)).toBe(true);
        expect(partMissing('TypeError: x is undefined')).toBe(false);
    });

    it('never clears the page kept for being offline', () => {
        expect(readFileSync('public/sw.js', 'utf8')).toContain(`const OFFLINE_CACHE = '${OFFLINE_CACHE}';`);
        expect(readFileSync('src/app/error.tsx', 'utf8')).toContain('key !== OFFLINE_CACHE');
    });
});
