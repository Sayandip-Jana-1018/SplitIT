import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keptBy, missingFrom, partOf, zipFiles } from '../../apps/mobile/scripts/checkApk.mjs';

/*
 * The smaller app (21 December): the config plugin that packs the APK (apps/mobile/plugins), the
 * check it passes before it is published (apps/mobile/scripts), and the icons the app brings along.
 */

interface Property {
    type: string;
    key?: string;
    value: string;
}
const MOBILE = join(process.cwd(), 'apps/mobile');
const { keepEnglish, setProperties } = createRequire(import.meta.url)('../../apps/mobile/plugins/smallerApk.js') as {
    keepEnglish: (gradle: string) => string;
    setProperties: (properties: Property[]) => Property[];
};

const { isLeftOut } = createRequire(import.meta.url)('../../apps/mobile/leftOut.js') as { isLeftOut: (origin: string, name: string) => boolean };

describe('what the app’s JavaScript leaves out', () => {
    // Metro gives paths as the computer writes them: GitHub builds on Linux, the laptop runs Windows.
    it.each([
        ['Linux', (path: string) => `/home/runner/app/node_modules/${path}`],
        ['Windows', (path: string) => `C:\\app\\node_modules\\${path.replaceAll('/', '\\')}`],
    ])('is the same on %s', (_system, at) => {
        const browser = at('@sentry/browser/build/npm/esm/prod/index.js');
        expect(isLeftOut(at('zod/v4/classic/external.js'), '../locales/index.js')).toBe(true);
        expect(isLeftOut(browser, '@sentry/replay')).toBe(true);
        expect(isLeftOut(browser, '@sentry/feedback')).toBe(true);
        // These call the feedback package as they load: without them too, the app crashes as it opens.
        expect(isLeftOut(browser, './feedbackSync.js')).toBe(true);
        expect(isLeftOut(browser, './feedbackAsync.js')).toBe(true);
        expect(isLeftOut(at('@sentry/core/build/esm/index.js'), './integrations/express/index.js')).toBe(true);
    });

    it('is nothing the app does use', () => {
        expect(isLeftOut('/app/node_modules/zod/v4/classic/external.js', '../locales/en.js')).toBe(false);
        expect(isLeftOut('/app/src/monitoring.ts', '@sentry/react-native')).toBe(false);
        expect(isLeftOut('/app/node_modules/@sentry/react-native/dist/js/client.js', '@sentry/browser')).toBe(false);
        expect(isLeftOut('/app/node_modules/@sentry/core/build/esm/index.js', './integrations/dedupe.js')).toBe(false);
        expect(isLeftOut('/app/src/app/add.tsx', '../integrations/http')).toBe(false);
    });
});

describe('the build settings', () => {
    const generated: Property[] = [
        { type: 'comment', value: 'Project-wide Gradle settings.' },
        { type: 'property', key: 'hermesEnabled', value: 'true' },
        { type: 'property', key: 'expo.gif.enabled', value: 'true' },
        { type: 'property', key: 'expo.useLegacyPackaging', value: 'false' },
    ];

    it('packs the native code and drops what nothing uses, once each, and leaves the rest alone', () => {
        const set = setProperties(generated);
        const named = (key: string) => set.filter((item) => item.key === key).map((item) => item.value);
        expect(named('expo.useLegacyPackaging')).toEqual(['true']);
        expect(named('android.enableShrinkResourcesInReleaseBuilds')).toEqual(['true']);
        expect(named('expo.gif.enabled')).toEqual(['false']);
        expect(named('hermesEnabled')).toEqual(['true']);
        expect(set[0]).toEqual(generated[0]);
        expect(setProperties(set)).toEqual(set);
    });

    it('keeps English texts alone, once, and stops the build rather than guess', () => {
        const english = keepEnglish("android {\n    androidResources {\n        ignoreAssetsPattern '!.git'\n    }\n}");
        expect(english).toContain("androidResources {\n        localeFilters += ['en']\n        ignoreAssetsPattern");
        expect(keepEnglish(english)).toBe(english);
        expect(() => keepEnglish('android { }')).toThrow(/withSmallerApk/);
    });
});

describe('the check before an APK is published', () => {
    it('reads a zip’s files and sizes from its index', () => {
        const name = 'lib/arm64-v8a/librnskia.so';
        const entry = Buffer.alloc(46);
        entry.write('PK\x01\x02', 'latin1');
        entry.writeUInt32LE(6_000_000, 20);
        entry.writeUInt32LE(14_000_000, 24);
        entry.writeUInt16LE(name.length, 28);
        const end = Buffer.alloc(22);
        end.write('PK\x05\x06', 'latin1');
        end.writeUInt16LE(1, 10);
        end.writeUInt32LE(4, 16);
        const zip = Buffer.concat([Buffer.alloc(4), entry, Buffer.from(name), end]);
        expect(zipFiles(zip)).toEqual([{ name, packed: 6_000_000, open: 14_000_000 }]);
        expect(() => zipFiles(Buffer.from('not an APK'))).toThrow(/zip/);
    });

    it('sorts files into the parts of the app', () => {
        expect(['lib/arm64-v8a/librnskia.so', 'assets/index.android.bundle', 'classes2.dex', 'res/Rq.png', 'resources.arsc', 'assets/mlkit_barcode_models/a.tflite', 'META-INF/x'].map(partOf)).toEqual([
            'Native code', 'JavaScript', 'Kotlin and Java', 'Pictures, fonts and texts', 'Pictures, fonts and texts', 'Scanner models', 'The rest',
        ]);
    });

    it('finds a font that was dropped, whether its name is gone or only its file', () => {
        const wanted = keptBy('<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@drawable/assets_logo,@raw/font_bold,@raw/font_heavy" />');
        expect(wanted).toEqual(['drawable/assets_logo', 'raw/font_bold', 'raw/font_heavy']);
        const dump = '    resource 0x7f070001 drawable/assets_logo\n      (mdpi) (file) res/aB.png type=PNG\n    resource 0x7f0f0001 raw/font_bold\n    resource 0x7f0f0002 raw/other PUBLIC\n      () (file) res/c.ttf\n';
        expect(missingFrom(dump, wanted)).toEqual(['raw/font_bold', 'raw/font_heavy']);
    });
});

describe('the icons the app brings along', () => {
    const files = readdirSync(join(MOBILE, 'src'), { recursive: true, encoding: 'utf8' }).filter((path) => /\.tsx?$/.test(path));
    const read = (path: string) => readFileSync(join(MOBILE, 'src', path), 'utf8');

    it('come one by one through ~/ui/icons, never from the package that holds all 2,000', () => {
        expect(files.filter((path) => !path.endsWith('icons.ts') && read(path).includes('lucide-react-native'))).toEqual([]);
    });

    it('are all shown somewhere: one nobody uses leaves the list', () => {
        const listed = [...read('ui/icons.ts').matchAll(/default as (\w+)/g)].map((match) => match[1]);
        const used = new Set(files.flatMap((path) => [...read(path).matchAll(/import \{([^}]*)\} from ['"]~\/ui\/icons['"]/g)].flatMap((match) => match[1].split(',').map((name) => name.trim().split(' as ')[0]))));
        expect(listed.length).toBeGreaterThan(50);
        expect(listed.filter((name) => !used.has(name))).toEqual([]);
    });
});
