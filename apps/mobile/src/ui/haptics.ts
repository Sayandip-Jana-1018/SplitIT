/**
 * The app's language of touch, the same in both engines:
 * - `tick`: a light click, choosing a chip, a tab, a key;
 * - `press`: a firmer tap, a main (filled) button;
 * - `success`: something saved or settled;
 * - `warning`: something deleted or refused.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

export type Feel = 'tick' | 'press' | 'success' | 'warning';

export function feel(kind: Feel) {
    if (Platform.OS === 'web') return;
    const done =
        kind === 'tick'
            ? Haptics.selectionAsync()
            : kind === 'press'
              ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              : Haptics.notificationAsync(kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
    done.catch(() => undefined);
}
