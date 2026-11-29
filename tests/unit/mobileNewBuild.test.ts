import { describe, expect, it } from 'vitest';
import { LATEST_URL, megabytes, readLatest, RELEASES, shouldOffer, type NewBuild } from '../../apps/mobile/src/updates/newBuild';

/*
 * The in-app "new build" offer: what it accepts from a release's latest.json, and when it shows.
 */

const latest: NewBuild = { versionCode: 60, runtimeVersion: 'fp-new', apk: `${RELEASES}/download/app-v60/SplitIT-60.apk`, notes: 'Faster sync', sizeBytes: 61_500_000 };
const NOW = Date.UTC(2026, 10, 29, 12);

describe('reading latest.json', () => {
    it('takes what the workflow writes', () => {
        expect(readLatest({ ...latest, publishedAt: '2026-11-29T12:00:00Z' })).toEqual(latest);
        expect(LATEST_URL).toBe('https://github.com/Sayandip-Jana-1018/SplitIT/releases/latest/download/latest.json');
    });

    it('refuses an APK from anywhere but this repository’s releases', () => {
        expect(readLatest({ ...latest, apk: 'https://example.com/SplitIT-60.apk' })).toBeNull();
        expect(readLatest({ ...latest, apk: 'https://github.com/someone-else/SplitIT/releases/download/x/SplitIT.apk' })).toBeNull();
        expect(readLatest({ ...latest, apk: `${RELEASES}/download/app-v60/notes.txt` })).toBeNull();
    });

    it('refuses the wrong shape', () => {
        for (const bad of [null, 'text', 42, {}, { ...latest, versionCode: '60' }, { ...latest, versionCode: 0 }, { ...latest, versionCode: 1.5 }, { ...latest, runtimeVersion: '' }]) {
            expect(readLatest(bad)).toBeNull();
        }
    });

    it('words the notes for people, not for git', () => {
        expect(readLatest({ ...latest, notes: 'fix(app): tapping "Not in it" puts that person back in the split' })?.notes).toBe('Tapping "Not in it" puts that person back in the split');
        expect(readLatest({ ...latest, notes: 'feat: several payers' })?.notes).toBe('Several payers');
        expect(readLatest({ ...latest, notes: 'Faster sync' })?.notes).toBe('Faster sync');
    });

    it('keeps the notes to one short line and leaves out a size it can’t trust', () => {
        const read = readLatest({ ...latest, notes: `${'x'.repeat(200)}\nsecond line`, sizeBytes: -1 });
        expect(read?.notes).toHaveLength(140);
        expect(read?.sizeBytes).toBeNull();
        expect(megabytes(61_500_000)).toBe('62 MB');
        expect(megabytes(null)).toBeNull();
    });
});

describe('when to offer it', () => {
    const mine = { build: 55, runtime: 'fp-old' };

    it('offers a newer build for a different runtime', () => {
        expect(shouldOffer(latest, mine, null, NOW)).toBe(true);
    });

    it('doesn’t offer this build, an older one, or one the over-the-air update already covers', () => {
        expect(shouldOffer({ ...latest, versionCode: 55 }, mine, null, NOW)).toBe(false);
        expect(shouldOffer({ ...latest, versionCode: 40 }, mine, null, NOW)).toBe(false);
        expect(shouldOffer({ ...latest, runtimeVersion: 'fp-old' }, mine, null, NOW)).toBe(false);
    });

    it('waits a day after Later, for that build only, unless asked from Profile', () => {
        const later = { versionCode: 60, until: NOW + 1000 };
        expect(shouldOffer(latest, mine, later, NOW)).toBe(false);
        expect(shouldOffer(latest, mine, later, NOW, true)).toBe(true);
        expect(shouldOffer(latest, mine, { versionCode: 60, until: NOW - 1 }, NOW)).toBe(true);
        expect(shouldOffer({ ...latest, versionCode: 61 }, mine, later, NOW)).toBe(true);
    });

    it('offers by build number alone when the runtime is unknown', () => {
        expect(shouldOffer(latest, { build: 55, runtime: null }, null, NOW)).toBe(true);
    });
});
