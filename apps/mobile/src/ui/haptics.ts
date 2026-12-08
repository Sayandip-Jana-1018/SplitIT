/**
 * The app's language of touch, the same in both engines:
 * - `tick`: a light click, choosing a chip, a tab, a key;
 * - `press`: a firmer tap, a main (filled) button;
 * - `success`: something saved or settled;
 * - `celebrate`: all square with someone: the success, and a light tap as the sparks leave;
 * - `warning`: something deleted or refused.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export type Feel = 'tick' | 'press' | 'success' | 'celebrate' | 'warning';

/** The celebrate's second tap follows its first by this much. */
const CELEBRATE_GAP_MS = 160;

export function feel(kind: Feel) {
    if (Platform.OS === 'web') return;
    const done =
        kind === 'tick'
            ? Haptics.selectionAsync()
            : kind === 'press'
              ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              : Haptics.notificationAsync(kind === 'warning' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success);
    done.catch(() => undefined);
    if (kind === 'celebrate') {
        setTimeout(() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        }, CELEBRATE_GAP_MS);
    }
}
