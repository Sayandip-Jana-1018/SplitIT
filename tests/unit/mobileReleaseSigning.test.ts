import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/*
 * The config plugin that signs release builds with SplitIT's own key (apps/mobile/plugins), on the
 * signing part of the app/build.gradle that `expo prebuild` generates.
 */

const { addReleaseSigning } = createRequire(import.meta.url)('../../apps/mobile/plugins/withReleaseSigning.js') as { addReleaseSigning: (gradle: string) => string };

const GENERATED = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}`;

describe('signing release builds with our own key', () => {
    const signed = addReleaseSigning(GENERATED);

    it('signs the release build with the release key when the build has it, and with the debug key otherwise', () => {
        expect(signed).toContain("signingConfig(System.getenv('SPLITIT_KEYSTORE') ? signingConfigs.release : signingConfigs.debug)");
        expect(signed).toContain("storeFile file(System.getenv('SPLITIT_KEYSTORE'))");
        expect(signed).toContain("storePassword System.getenv('SPLITIT_KEYSTORE_PASSWORD')");
    });

    it('leaves debug builds on the debug key', () => {
        const debugType = signed.slice(signed.indexOf('buildTypes {'), signed.indexOf('release {', signed.indexOf('buildTypes {')));
        expect(debugType).toContain('signingConfig signingConfigs.debug');
        expect(signed).toContain("storeFile file('debug.keystore')");
    });

    it('changes a build file once, however often prebuild runs it', () => {
        expect(addReleaseSigning(signed)).toBe(signed);
    });

    it('stops the build rather than guess when the file isn’t the one it knows', () => {
        expect(() => addReleaseSigning('android { buildTypes { release { } } }')).toThrow(/withReleaseSigning/);
    });
});
