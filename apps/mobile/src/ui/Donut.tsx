/**
 * Static's ring for Insights: each category's share of the money as an arc in its own colour, drawn
 * round from the top as it appears, with the total in the middle. With reduced motion it is simply there.
 */
import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useLook } from '~/theme/ThemeProvider';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** The gap between two arcs, in points along the ring. */
const GAP = 3;

function Arc({ start, length, colour, progress, radius, stroke, size }: { start: number; length: number; colour: string; progress: SharedValue<number>; radius: number; stroke: number; size: number }) {
    const circumference = 2 * Math.PI * radius;
    const props = useAnimatedProps(() => {
        // Each arc grows in its own turn as the sweep passes it.
        const reached = Math.max(0, Math.min(length, progress.value * circumference - start));
        const shown = Math.max(0, reached - GAP);
        return { strokeDasharray: [shown, circumference], strokeDashoffset: -start };
    });
    // Square ends: rounded ones reach past an arc's own length and pile up on the small ones.
    return <AnimatedCircle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={colour} strokeWidth={stroke} strokeLinecap="butt" animatedProps={props} />;
}

export function Donut({ parts, size = 196, stroke = 18, children }: { parts: { id: string; fraction: number; colour: string }[]; size?: number; stroke?: number; children?: ReactNode }) {
    const { tokens, calm } = useLook();
    const progress = useSharedValue(calm ? 1 : 0);
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    const key = parts.map((part) => `${part.id}${part.fraction.toFixed(3)}`).join();

    useEffect(() => {
        progress.set(0);
        progress.set(calm ? 1 : withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
    }, [key, calm, progress]);

    // Each arc starts where the ones before it end.
    const arcs = parts.map((part, index) => ({
        ...part,
        start: parts.slice(0, index).reduce((sum, before) => sum + before.fraction * circumference, 0),
        length: part.fraction * circumference,
    }));

    return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            {/* Turned a quarter back, so the ring starts at the top. */}
            <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
                <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tokens.inset} strokeWidth={stroke} />
                {arcs.map((arc) => (
                    <Arc key={arc.id} start={arc.start} length={arc.length} colour={arc.colour} progress={progress} radius={radius} stroke={stroke} size={size} />
                ))}
            </Svg>
            <View style={{ width: size - stroke * 2 - 16, alignItems: 'center', gap: 2 }}>{children}</View>
        </View>
    );
}
