// Release builds signed with SplitIT's own key (29 November), not React Native's public debug key.
//
// Android only installs an update signed with the same key as the app already on the phone, so
// every release from now on must carry this one. The APK workflow (.github/workflows/app-apk.yml)
// writes the key from the ANDROID_KEYSTORE_BASE64 secret and passes its path and password in the
// environment; it refuses to build a release without them. Without them (the laptop, a quick
// local build) the release build falls back to the debug key, as before.
//
// android/ is generated on every build (`expo prebuild`), so the change (releaseSigning.js) is
// made here, to the generated app/build.gradle, rather than by hand.
const { withAppBuildGradle } = require('expo/config-plugins');
const { addReleaseSigning } = require('./releaseSigning');

module.exports = function withReleaseSigning(config) {
    return withAppBuildGradle(config, (mod) => {
        mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
        return mod;
    });
};
