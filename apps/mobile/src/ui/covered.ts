/**
 * Whether a sheet is open over the screen. While one is, a screen reader must not wander into what
 * is behind it: every screen and the tab bar hide themselves from it (`aria-hidden`) until the sheet
 * closes. iOS does this by itself (accessibilityViewIsModal); Android has no such thing.
 */
import { useSyncExternalStore } from 'react';

let sheets = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

/** A sheet has opened; call what it returns when the sheet closes. */
export function cover(): () => void {
    sheets += 1;
    tell();
    return () => {
        sheets -= 1;
        tell();
    };
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const isCovered = () => sheets > 0;

export const useCovered = () => useSyncExternalStore(subscribe, isCovered, isCovered);
