// The changes withSmallerApk.js makes to the generated Android project, on their own: plain
// values in, plain values out, with nothing from Expo, so the website's tests can run them.

/** Settings of the generated gradle.properties, by name. */
const PROPERTIES = {
    // The native code is 55 of the APK's 77 MB. Packed, it downloads at under half of that; the
    // phone unpacks it once, at install. (The Play Store packs downloads itself: turn this off there.)
    'expo.useLegacyPackaging': 'true',
    // Pictures and texts no code refers to, mostly from Google's and AndroidX's libraries. What the
    // JavaScript uses is named in raw/keep.xml, which the bundler writes, so it stays.
    'android.enableShrinkResourcesInReleaseBuilds': 'true',
    // Moving GIFs, and WebP for Android versions older than the app runs on: it shows neither.
    'expo.gif.enabled': 'false',
    'expo.webp.enabled': 'false',
};

/** gradle.properties, as Expo hands it over, with those settings in place of its own. */
function setProperties(properties) {
    const others = properties.filter((item) => item.type !== 'property' || !(item.key in PROPERTIES));
    return [...others, ...Object.entries(PROPERTIES).map(([key, value]) => ({ type: 'property', key, value }))];
}

const ENGLISH_ONLY = "localeFilters += ['en']";

/** app/build.gradle keeping the libraries' texts in English alone, the language of the app, rather than in 80. */
function keepEnglish(gradle) {
    if (gradle.includes(ENGLISH_ONLY)) return gradle;
    const block = 'androidResources {';
    const at = gradle.indexOf(block);
    if (at < 0) throw new Error('withSmallerApk: no androidResources block in app/build.gradle');
    return `${gradle.slice(0, at + block.length)}\n        ${ENGLISH_ONLY}${gradle.slice(at + block.length)}`;
}

module.exports = { keepEnglish, setProperties };
