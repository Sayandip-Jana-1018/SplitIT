/**
 * The finish your coins wear (src/lib/finishes.ts): the account's own choice, so the same on every
 * phone and on the website. AuthProvider says which, whenever the account changes; signed out and in
 * the demo it is the classic coin. Kept outside React's context because a toast's coin wears it too,
 * and toasts sit above the account in the tree.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { LOGO_GOLD } from '@/lib/brand';
import { finishMetal, finishOf, type FinishId } from '@/lib/finishes';
import { GLASS_THEMES, oklchToSrgb } from '@shared/glass/palette';
import { useLook } from './ThemeProvider';
import { rgbString } from './tokens';

let worn: FinishId = 'classic';
const listeners = new Set<() => void>();

export function wearFinish(id: string | null | undefined) {
    const next = finishOf(id).id;
    if (next === worn) return;
    worn = next;
    for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export const useFinish = (): FinishId => useSyncExternalStore(subscribe, () => worn);

/** The worn finish as the glass coins' shader takes it. */
export function useFinishMetal() {
    const finish = useFinish();
    return useMemo(() => {
        const { low, high, amount } = finishMetal(finish);
        return { uMLo: low, uMHi: high, uMK: amount };
    }, [finish]);
}

/** A finish's colours, for coins drawn flat. The classic one's face is your palette's own, deep. */
export function useFinishColours(finish: FinishId) {
    const { tokens, paletteId } = useLook();
    return useMemo(() => {
        const { colours } = finishOf(finish);
        if (colours) return colours;
        const { h, c } = GLASS_THEMES[paletteId];
        return {
            metal: LOGO_GOLD,
            face: [rgbString(oklchToSrgb(0.36, 0.14 * c, h)), rgbString(oklchToSrgb(0.24, 0.13 * c, h))] as const,
            ink: LOGO_GOLD[1],
            flat: tokens.accentSoft,
            flatInk: tokens.accentText,
            line: tokens.accentText,
        };
    }, [finish, tokens, paletteId]);
}
