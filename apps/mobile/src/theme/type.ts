/**
 * Plus Jakarta Sans, as on the web. A custom font needs one family per weight on Android,
 * so a weight is named by its family rather than by fontWeight.
 *
 * One import a weight: the package's own index brings all 14 font files into the app.
 */
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { PixelRatio, type ViewStyle } from 'react-native';

export const FONT_FILES = {
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
};

export const FONT = {
    regular: 'PlusJakartaSans_400Regular',
    medium: 'PlusJakartaSans_500Medium',
    semibold: 'PlusJakartaSans_600SemiBold',
    bold: 'PlusJakartaSans_700Bold',
    heavy: 'PlusJakartaSans_800ExtraBold',
} as const;

export type Weight = keyof typeof FONT;

/**
 * One scale for the whole app: sizes, line heights and tracking that read well on a phone.
 * Every line height is at least 1.26 times its size, Plus Jakarta Sans's own line (ascent 1.038 em,
 * descent 0.222 em): Android centres the letters in a shorter line and cuts the tails of g, y and p.
 */
export const TYPE = {
    hero: { fontSize: 44, lineHeight: 56, letterSpacing: -1.6, weight: 'heavy' },
    display: { fontSize: 34, lineHeight: 43, letterSpacing: -1.1, weight: 'heavy' },
    title: { fontSize: 26, lineHeight: 33, letterSpacing: -0.6, weight: 'bold' },
    heading: { fontSize: 19, lineHeight: 24, letterSpacing: -0.3, weight: 'bold' },
    // A hair of letter spacing, never exactly 0: with 0, Android measures a line and draws it slightly
    // differently, and a short label shrunk to its width loses its last word ("You pay" drew as "You").
    body: { fontSize: 16, lineHeight: 22, letterSpacing: -0.01, weight: 'medium' },
    label: { fontSize: 14, lineHeight: 18, letterSpacing: -0.01, weight: 'semibold' },
    caption: { fontSize: 12.5, lineHeight: 16, letterSpacing: -0.01, weight: 'medium' },
    eyebrow: { fontSize: 11.5, lineHeight: 15, letterSpacing: 1.2, weight: 'bold' },
} as const;

export type Variant = keyof typeof TYPE;

/**
 * How far each size may grow when the phone asks for larger text. Small words double, as Android's
 * largest setting asks; the bigger a size already is the less it grows, as in Android's own curve,
 * so a title is still a title and an amount still fits its line.
 */
export const GROWS: Record<Variant, number> = { hero: 1.2, display: 1.3, title: 1.45, heading: 1.7, body: 2, label: 2, caption: 2, eyebrow: 2 };

/** Whether words are large enough that rows and one-line names need another line. */
export const largeText = () => PixelRatio.getFontScale() > 1.2;

/**
 * A list row with its amount (or button) beside its words. With large text the words take the line
 * and the amount goes under them, instead of squeezing them to a few letters: `rowWraps` is for the
 * row's style, `rowWords` for the words' column.
 */
export const rowWraps = (): ViewStyle | null => (largeText() ? { flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: 6 } : null);
export const rowWords = (): ViewStyle => (largeText() ? { flex: 1, minWidth: '70%' } : { flex: 1 });

// On Android a short label shrunk to its own width lost its last word ("You get back" drew as "You get")
// while its letter spacing was exactly 0; the scale above never uses 0. Labels in a right-hand column
// also take the column's width (`alignSelf: 'stretch'`), as ActivityList and the Groups tab do.
