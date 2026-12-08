/**
 * A money moment's coin, in place of a toast's tick (src/lib/moments.ts), the website's own
 * (src/components/ui/MomentCoin.tsx) drawn natively: the logo's coin, gold rim and rupee on the
 * palette's dark face, turns over to a tick on the accent; a square one bursts a ring of sparks.
 * Static turns a flat medallion in the accent instead, as its toast's own tick sits on one (on
 * Static's turned-over pill a pale face would vanish); Calm shows the tick at once and no burst.
 */
import { useEffect, useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { LOGO_GOLD, LOGO_RUPEE, LOGO_TICK, LOGO_VIEWBOX } from '@/lib/brand';
import { MOMENT_TIMING, sparkRing, type MomentLevel, type Spark } from '@/lib/moments';
import { GLASS_THEMES, oklchToSrgb } from '@shared/glass/palette';
import { rgbString } from '~/theme/tokens';
import { useLook } from '~/theme/ThemeProvider';

const SIZE = 30;
const SPARKS = sparkRing(SIZE / 2);
/** The burst's whole run: the last spark leaves this much after the first. */
const BURST_RUN = MOMENT_TIMING.burst + Math.max(...SPARKS.map((spark) => spark.delay));

function SparkDot({ spark, burst, colour }: { spark: Spark; burst: SharedValue<number>; colour: string }) {
    const style = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (burst.value * BURST_RUN - spark.delay) / MOMENT_TIMING.burst));
        const out = 1 - (1 - p) ** 3;
        const opacity = p <= 0 ? 0 : p < 0.12 ? p / 0.12 : p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        const scale = p < 0.6 ? 0.3 + (0.7 * p) / 0.6 : 1 - (0.8 * (p - 0.6)) / 0.4;
        return { opacity, transform: [{ translateX: spark.x * out }, { translateY: spark.y * out }, { scale }] };
    });
    return (
        <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', left: SIZE / 2 - spark.size / 2, top: SIZE / 2 - spark.size / 2, width: spark.size, height: spark.size, borderRadius: spark.size / 2, backgroundColor: colour }, style]}
        />
    );
}

export function MomentCoin({ level }: { level: MomentLevel }) {
    const { tokens, calm, solid, paletteId } = useLook();
    const id = useId().replace(/[^a-zA-Z0-9]/g, '');
    const turn = useSharedValue(calm ? 1 : 0);
    const burst = useSharedValue(0);

    useEffect(() => {
        if (calm) {
            turn.set(1);
            return;
        }
        // Over a little past the far side, and back: a coin landing, not a card flipping.
        turn.set(
            withDelay(
                MOMENT_TIMING.turnDelay,
                withSequence(
                    withTiming(194 / 180, { duration: MOMENT_TIMING.turn * 0.72, easing: Easing.inOut(Easing.cubic) }),
                    withTiming(1, { duration: MOMENT_TIMING.turn * 0.28, easing: Easing.out(Easing.quad) }),
                ),
            ),
        );
        if (level === 'square') burst.set(withDelay(MOMENT_TIMING.burstDelay, withTiming(1, { duration: BURST_RUN, easing: Easing.linear })));
    }, [calm, level, turn, burst]);

    // Each face shows while it is the nearer, so no platform has to hide a back face for us.
    const front = useAnimatedStyle(() => {
        const angle = turn.value * 180;
        return { opacity: angle < 90 ? 1 : 0, transform: [{ perspective: 300 }, { rotateY: `${angle}deg` }] };
    });
    const back = useAnimatedStyle(() => {
        const angle = turn.value * 180;
        return { opacity: angle < 90 ? 0 : 1, transform: [{ perspective: 300 }, { rotateY: `${angle - 180}deg` }] };
    });

    // The logo's face: the palette's own hue, deep, lit from the top left.
    const face = useMemo(() => {
        const { h, c } = GLASS_THEMES[paletteId];
        return { light: rgbString(oklchToSrgb(0.36, 0.14 * c, h)), deep: rgbString(oklchToSrgb(0.24, 0.13 * c, h)) };
    }, [paletteId]);

    const sparkColour = solid ? tokens.accent : tokens.accentText;
    const brightColour = solid ? tokens.accentText : LOGO_GOLD[1];

    return (
        <View style={{ width: SIZE, height: SIZE }} accessible={false} importantForAccessibility="no-hide-descendants">
            {level === 'square' && !calm ? SPARKS.map((spark) => <SparkDot key={`${spark.x},${spark.y}`} spark={spark} burst={burst} colour={spark.bright ? brightColour : sparkColour} />) : null}
            <Animated.View style={[StyleSheet.absoluteFill, front]}>
                <Svg width={SIZE} height={SIZE} viewBox={LOGO_VIEWBOX}>
                    <Defs>
                        <LinearGradient id={`${id}rim`} x1="0.1" y1="0" x2="0.9" y2="1">
                            {LOGO_GOLD.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
                        </LinearGradient>
                        <RadialGradient id={`${id}face`} cx="0.35" cy="0.3" r="0.75">
                            <Stop offset="0" stopColor={face.light} />
                            <Stop offset="1" stopColor={face.deep} />
                        </RadialGradient>
                    </Defs>
                    {solid ? (
                        <Circle cx={256} cy={256} r={186} fill={tokens.accent} />
                    ) : (
                        <>
                            <Circle cx={256} cy={256} r={186} fill={`url(#${id}rim)`} />
                            <Circle cx={256} cy={256} r={150} fill={`url(#${id}face)`} />
                        </>
                    )}
                    <Path d={LOGO_RUPEE} fill="none" stroke={solid ? tokens.onAccent : LOGO_GOLD[1]} strokeWidth={34} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, back]}>
                <Svg width={SIZE} height={SIZE} viewBox={LOGO_VIEWBOX}>
                    <Defs>
                        <LinearGradient id={`${id}rim2`} x1="0.1" y1="0" x2="0.9" y2="1">
                            {LOGO_GOLD.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
                        </LinearGradient>
                        <LinearGradient id={`${id}fill`} x1="0.2" y1="0" x2="0.8" y2="1">
                            <Stop offset="0" stopColor={tokens.accent} />
                            <Stop offset="1" stopColor={tokens.accent2} />
                        </LinearGradient>
                    </Defs>
                    {solid ? (
                        <Circle cx={256} cy={256} r={186} fill={tokens.accent} />
                    ) : (
                        <>
                            <Circle cx={256} cy={256} r={186} fill={`url(#${id}rim2)`} />
                            <Circle cx={256} cy={256} r={150} fill={`url(#${id}fill)`} />
                        </>
                    )}
                    <Path d={LOGO_TICK} fill="none" stroke={tokens.onAccent} strokeWidth={44} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
            </Animated.View>
        </View>
    );
}
