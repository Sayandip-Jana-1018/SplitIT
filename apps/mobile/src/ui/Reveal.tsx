/**
 * The switch moment: changing engine (or light and dark) spreads from your finger. A circle in the
 * new look's own colour grows from where you tapped until it covers the screen; behind it the app
 * changes; then it fades away and the new look is there. With reduced motion the change is instant.
 *
 * The fade waits for the change to be on screen (the effect below runs after React has drawn it),
 * so a slow change never shows half done.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useLook } from '~/theme/ThemeProvider';

type Reveal = (x: number, y: number, color: string, change: () => void) => void;

/**
 * The solid circle the owner liked, a little quicker than at first (440 ms out, 360 ms away), so
 * the screen stays covered only for a moment. It never goes see-through: a part-clear circle
 * looked washed out. The cover lifts as soon as the new look is drawn.
 */
const GROW_MS = 320;
const FADE_MS = 280;

const RevealContext = createContext<Reveal>((_x, _y, _color, change) => change());

interface Wipe {
    x: number;
    y: number;
    color: string;
}

export function RevealProvider({ children }: { children: ReactNode }) {
    const { width, height } = useWindowDimensions();
    const { calm } = useLook();
    const [wipe, setWipe] = useState<Wipe | null>(null);
    const grow = useSharedValue(0);
    const cover = useSharedValue(1);
    const pending = useRef<(() => void) | null>(null);
    // Counts changes made under the cover; the change and this count are drawn in the same render.
    const [swaps, setSwaps] = useState(0);

    const done = useCallback(() => setWipe(null), []);

    // The circle has covered the screen: change what's behind it.
    const swap = useCallback(() => {
        pending.current?.();
        pending.current = null;
        setSwaps((count) => count + 1);
    }, []);

    // The new look is drawn: let the cover go.
    useEffect(() => {
        if (swaps === 0) return;
        const frame = requestAnimationFrame(() => {
            cover.set(
                withTiming(0, { duration: FADE_MS, easing: Easing.out(Easing.cubic) }, (finished) => {
                    if (finished) scheduleOnRN(done);
                }),
            );
        });
        return () => cancelAnimationFrame(frame);
    }, [swaps, cover, done]);

    const reveal = useCallback<Reveal>(
        (x, y, color, change) => {
            if (calm || wipe) {
                change();
                return;
            }
            pending.current = change;
            grow.set(0);
            cover.set(1);
            setWipe({ x, y, color });
            grow.set(
                withTiming(1, { duration: GROW_MS, easing: Easing.inOut(Easing.cubic) }, (finished) => {
                    if (finished) scheduleOnRN(swap);
                }),
            );
        },
        [calm, wipe, grow, cover, swap],
    );

    const radius = wipe ? Math.hypot(Math.max(wipe.x, width - wipe.x), Math.max(wipe.y, height - wipe.y)) + 4 : 0;
    const circle = useAnimatedStyle(() => ({ opacity: cover.value, transform: [{ scale: Math.max(0.001, grow.value) }] }));

    return (
        <RevealContext.Provider value={reveal}>
            {children}
            {wipe ? (
                <Animated.View
                    pointerEvents="none"
                    style={[{ position: 'absolute', left: wipe.x - radius, top: wipe.y - radius, width: radius * 2, height: radius * 2, borderRadius: radius, backgroundColor: wipe.color }, circle]}
                />
            ) : null}
        </RevealContext.Provider>
    );
}

export const useReveal = () => useContext(RevealContext);
