/**
 * A control on glass (or, in Static, a solid card): it gives a little under the thumb, lights up
 * while held so a tap never feels unsure, and answers with a tap you can feel: a firmer one for a
 * filled (main) button. A small one is easier to hit than it looks: its touch area reaches 48 points.
 * A button of words is as tall as its `height` says, or taller when the phone's text is large.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import type { GlassKind } from '@shared/glass/styles';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { feel } from './haptics';

interface Props {
    kind?: GlassKind;
    radius?: number;
    onPress?: () => void;
    accessibilityLabel?: string;
    disabled?: boolean;
    style?: StyleProp<ViewStyle>;
    /** The glass itself: its padding, size and layout. */
    contentStyle?: StyleProp<ViewStyle>;
    children?: ReactNode;
}

const SPRING = { damping: 16, stiffness: 420, mass: 0.6 };

/** Room around a small button so a thumb finds it: 48 points across, at least. */
const REACH = 6;

/** An icon's button keeps the size it is given; one with words in it takes its height as the least it may be. */
function roomFor(contentStyle: StyleProp<ViewStyle>): StyleProp<ViewStyle> {
    const { height, ...rest } = StyleSheet.flatten(contentStyle) ?? {};
    if (height === undefined || rest.width !== undefined) return contentStyle;
    return { paddingVertical: 6, paddingHorizontal: 10, ...rest, minHeight: height };
}

/** The light tap of choosing something. */
export function tap() {
    feel('tick');
}

export function GlassButton({ kind = 'thin', radius = 999, onPress, accessibilityLabel, disabled, style, contentStyle, children }: Props) {
    const { calm, solid, tokens } = useLook();
    const scale = useSharedValue(1);
    const lit = useSharedValue(0);
    const pressed = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
    const glow = useAnimatedStyle(() => ({ opacity: lit.value }));
    // What a held button shows: glass brightens, a solid card dims a touch (a filled one brightens).
    const held = solid && kind !== 'accent' ? (tokens.mode === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(23,20,15,0.05)') : tokens.mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.32)';
    return (
        <Animated.View style={[pressed, style, disabled ? { opacity: 0.5 } : null]}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                accessibilityState={{ disabled }}
                disabled={disabled}
                hitSlop={REACH}
                onPressIn={() => {
                    if (!calm) scale.set(withSpring(solid ? 0.97 : 0.95, SPRING));
                    lit.set(withTiming(1, { duration: 90 }));
                }}
                onPressOut={() => {
                    scale.set(withSpring(1, SPRING));
                    lit.set(withTiming(0, { duration: 220 }));
                }}
                onPress={() => {
                    feel(kind === 'accent' ? 'press' : 'tick');
                    onPress?.();
                }}
            >
                <GlassSurface kind={kind} radius={radius} scale={scale} dimmed={disabled} style={[{ alignItems: 'center', justifyContent: 'center' }, roomFor(contentStyle)]}>
                    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: held }, glow]} />
                    {children}
                </GlassSurface>
            </Pressable>
        </Animated.View>
    );
}
