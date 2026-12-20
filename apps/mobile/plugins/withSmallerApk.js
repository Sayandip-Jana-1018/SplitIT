// A smaller APK to download (21 December): packed native code, and nothing the app doesn't use.
// android/ is generated on every build (`expo prebuild`), so the settings (smallerApk.js, which
// says why for each) are made here. scripts/checkApk.mjs holds the result to its limit.
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');
const { keepEnglish, setProperties } = require('./smallerApk');

module.exports = function withSmallerApk(config) {
    const withProperties = withGradleProperties(config, (mod) => {
        mod.modResults = setProperties(mod.modResults);
        return mod;
    });
    return withAppBuildGradle(withProperties, (mod) => {
        mod.modResults.contents = keepEnglish(mod.modResults.contents);
        return mod;
    });
};
