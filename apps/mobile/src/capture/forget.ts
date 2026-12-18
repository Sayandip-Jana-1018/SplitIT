/**
 * Signing out ends payment capture on this phone: it turns off, and the alerts it kept and the
 * choices made about them are deleted. They belong to the person who turned it on, not to whoever
 * signs in here next. Android's Notification access stays as it was: only its own settings change it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { stopCapture } from '../../modules/payment-alerts';

/** The payments you have decided on (ReviewList.tsx), by alert id. */
export const REVIEWED_KEY = 'splitit.capture.reviewed';

export function forgetCapture(): void {
    stopCapture();
    AsyncStorage.removeItem(REVIEWED_KEY).catch(() => undefined);
}
