import AsyncStorage from '@react-native-async-storage/async-storage';
import { countUnsent, unsentKeys } from './phoneKeys';

/** How many changes an ended session left on this phone, still to be sent (phoneKeys.ts). */
export async function unsentOnPhone(): Promise<number> {
    try {
        const kept = await AsyncStorage.multiGet(unsentKeys(await AsyncStorage.getAllKeys()));
        return countUnsent(kept.map(([, text]) => text));
    } catch {
        return 0;
    }
}
