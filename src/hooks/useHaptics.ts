'use client';

import { useMemo } from 'react';

/**
 * The website's sense of touch, as the phone app's (apps/mobile/src/ui/haptics.ts).
 *
 * Android's browsers vibrate (`navigator.vibrate`). Safari has no vibrate, but since iOS 18 flipping a
 * switch (`<input type="checkbox" switch>`) gives the iPhone's own selection tap, even when the switch
 * is never shown: so on an iPhone each pulse below clicks a hidden one. Safari allows it only soon
 * after a touch, which every pulse here follows. Elsewhere, nothing happens.
 */
export type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'celebrate';

/** Vibration patterns (on, off, on… in milliseconds), and the taps an iPhone gives instead. */
const PATTERNS: Record<HapticKind, { vibrate: number | number[]; taps: number }> = {
    light: { vibrate: 10, taps: 1 },
    medium: { vibrate: 25, taps: 1 },
    heavy: { vibrate: [15, 30, 15], taps: 2 },
    success: { vibrate: [10, 50, 20], taps: 2 },
    celebrate: { vibrate: [12, 60, 12, 60, 28], taps: 3 },
};

/** The gap between an iPhone's taps, close enough to feel as one pattern. */
const TAP_GAP_MS = 90;

function switchTap() {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
}

export function pulse(kind: HapticKind) {
    if (typeof navigator === 'undefined' || typeof document === 'undefined') return;
    const pattern = PATTERNS[kind];
    const nav: Navigator = navigator;
    try {
        if (typeof nav.vibrate === 'function') {
            nav.vibrate(pattern.vibrate);
            return;
        }
        // iPadOS calls itself a Mac, but a Mac has no touch.
        if (!/iP(hone|ad|od)/.test(nav.userAgent) && !(nav.maxTouchPoints > 1 && /Macintosh/.test(nav.userAgent))) return;
        for (let tap = 0; tap < pattern.taps; tap += 1) {
            if (tap === 0) switchTap();
            else window.setTimeout(switchTap, tap * TAP_GAP_MS);
        }
    } catch {
        // A browser that refuses is a browser without touch feedback.
    }
}

export function useHaptics() {
    return useMemo(
        () => ({
            light: () => pulse('light'),
            medium: () => pulse('medium'),
            heavy: () => pulse('heavy'),
            success: () => pulse('success'),
            celebrate: () => pulse('celebrate'),
        }),
        [],
    );
}
