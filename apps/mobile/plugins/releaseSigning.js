// The change withReleaseSigning.js makes to the generated app/build.gradle, on its own: plain
// text in, plain text out, with nothing from Expo, so the website's tests can run it.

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

module.exports = { addReleaseSigning };
