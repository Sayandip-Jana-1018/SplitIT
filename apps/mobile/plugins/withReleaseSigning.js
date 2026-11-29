// Release builds signed with SplitIT's own key (29 November), not React Native's public debug key.
//
// Android only installs an update signed with the same key as the app already on the phone, so
// every release from now on must carry this one. The APK workflow (.github/workflows/app-apk.yml)
// writes the key from the ANDROID_KEYSTORE_BASE64 secret and passes its path and password in the
// environment; it refuses to build a release without them. Without them (the laptop, a quick
// local build) the release build falls back to the debug key, as before.
//
// android/ is generated on every build (`expo prebuild`), so the change is made here, to the
// generated app/build.gradle, rather than by hand.
const { withAppBuildGradle } = require('expo/config-plugins');

const HAS_KEY = "System.getenv('SPLITIT_KEYSTORE')";

const RELEASE_CONFIG = `
        release {
            if (${HAS_KEY}) {
                storeFile file(${HAS_KEY})
                storePassword System.getenv('SPLITIT_KEYSTORE_PASSWORD')
                keyAlias System.getenv('SPLITIT_KEY_ALIAS') ?: 'splitit'
                keyPassword System.getenv('SPLITIT_KEYSTORE_PASSWORD')
            }
        }`;

/** app/build.gradle with the release signing config, and the release build type using it when the key is there. */
function addReleaseSigning(gradle) {
    if (gradle.includes(HAS_KEY)) return gradle;

    const types = gradle.indexOf('buildTypes {');
    const release = types < 0 ? -1 : gradle.indexOf('release {', types);
    const debugSigning = 'signingConfig signingConfigs.debug';
    const at = release < 0 ? -1 : gradle.indexOf(debugSigning, release);
    if (at < 0) throw new Error('withReleaseSigning: no release build type signing with the debug key in app/build.gradle');
    gradle = `${gradle.slice(0, at)}signingConfig(${HAS_KEY} ? signingConfigs.release : signingConfigs.debug)${gradle.slice(at + debugSigning.length)}`;

    const configs = gradle.indexOf('signingConfigs {');
    if (configs < 0) throw new Error('withReleaseSigning: no signingConfigs block in app/build.gradle');
    const after = configs + 'signingConfigs {'.length;
    return `${gradle.slice(0, after)}${RELEASE_CONFIG}${gradle.slice(after)}`;
}

module.exports = function withReleaseSigning(config) {
    return withAppBuildGradle(config, (mod) => {
        mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
        return mod;
    });
};

module.exports.addReleaseSigning = addReleaseSigning;
