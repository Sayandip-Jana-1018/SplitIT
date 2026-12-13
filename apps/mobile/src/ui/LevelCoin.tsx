/**
 * Coins drawn face on, as the website draws them (src/components/progress/LevelCoin.tsx): a beaded
 * rim of metal round a lit face, struck in a finish. Static draws the same shape flat, in the
 * finish's one colour with its fine line.
 */
import { useEffect, useId, useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { LOGO_GOLD, LOGO_VIEWBOX } from '@/lib/brand';
import type { FinishId } from '@/lib/finishes';
import { BEADS, LEVEL_TURN, MEDAL } from '@/lib/medal';
import { sparkRing } from '@/lib/moments';
import { useFinishColours } from '~/theme/finish';
import { useLook } from '~/theme/ThemeProvider';
import { feel } from './haptics';
import { burstRun, Sparks } from './Sparks';
import { Text } from './Text';

/** A coin in a finish, with what's put inside on its face, in its ink. */
export function FinishCoin({ finish, size, children }: { finish: FinishId; size: number; children?: (ink: string) => ReactNode }) {
    const { solid } = useLook();
    const colours = useFinishColours(finish);
    const id = useId().replace(/[^a-zA-Z0-9]/g, '');
    const { centre, rim, face, line } = MEDAL;
    const ink = solid ? colours.flatInk : colours.ink;
    return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={size} height={size} viewBox={LOGO_VIEWBOX} style={StyleSheet.absoluteFill}>
                <Defs>
                    <LinearGradient id={`${id}rim`} x1="0.1" y1="0" x2="0.9" y2="1">
                        {colours.metal.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
                    </LinearGradient>
                    <RadialGradient id={`${id}face`} cx="0.35" cy="0.3" r="0.8">
                        <Stop offset="0" stopColor={colours.face[0]} />
                        <Stop offset="1" stopColor={colours.face[1]} />
                    </RadialGradient>
                </Defs>
                {solid ? (
                    <>
                        <Circle cx={centre} cy={centre} r={rim} fill={colours.flat} />
                        <Circle cx={centre} cy={centre} r={line} fill="none" stroke={colours.line} strokeWidth={5} strokeOpacity={0.55} />
                    </>
                ) : (
                    <>
                        <Circle cx={centre} cy={centre} r={rim} fill={`url(#${id}rim)`} />
                        {size >= 48 ? (
                            <G fill={colours.metal[0]} fillOpacity={0.75}>
                                {BEADS.map((bead) => <Circle key={`${bead.x},${bead.y}`} cx={bead.x} cy={bead.y} r={5} />)}
                            </G>
                        ) : null}
                        <Circle cx={centre} cy={centre} r={face} fill={`url(#${id}face)`} />
                        <Circle cx={centre} cy={centre} r={line} fill="none" stroke={colours.ink} strokeWidth={3} strokeOpacity={0.32} />
                    </>
                )}
            </Svg>
            {/* In a view of its own, so it stands over the drawing on every platform. */}
            <View>{children?.(ink)}</View>
        </View>
    );
}

export interface CoinSide {
    level: number;
    finish: FinishId;
}

const COIN = 132;
const SPARKS = sparkRing(COIN / 2, 14).map((spark) => ({ ...spark, size: Math.min(9, spark.size) }));

/**
 * Your level on your coin. Given what it showed `before`, it turns over to what it shows now; a new
 * level adds a ring of sparks and a tap. Reduce Motion shows the new side at once. Give it a new
 * `key` for each turn.
 */
export function LevelCoin({ now, before, celebrate }: { now: CoinSide; before: CoinSide | null; celebrate: boolean }) {
    const { tokens, calm, solid } = useLook();
    const turns = before !== null && !calm;
    const turn = useSharedValue(turns ? 0 : 1);
    const burst = useSharedValue(0);
    const run = useMemo(() => burstRun(SPARKS, LEVEL_TURN.burst), []);

    useEffect(() => {
        if (!turns) {
            if (celebrate) feel('celebrate');
            return;
        }
        const wait = celebrate ? LEVEL_TURN.delay : 0;
        turn.set(
            withDelay(
                wait,
                withSequence(
                    withTiming(192 / 180, { duration: LEVEL_TURN.turn * 0.74, easing: Easing.inOut(Easing.cubic) }),
                    withTiming(1, { duration: LEVEL_TURN.turn * 0.26, easing: Easing.out(Easing.quad) }),
                ),
            ),
        );
        if (!celebrate) return;
        const landed = wait + LEVEL_TURN.turn * 0.55;
        burst.set(withDelay(landed, withTiming(1, { duration: run, easing: Easing.linear })));
        const tap = setTimeout(() => feel('celebrate'), landed);
        return () => clearTimeout(tap);
    }, [turns, celebrate, turn, burst, run]);

    // Each side shows while it is the nearer, so no platform has to hide a back face for us.
    const front = useAnimatedStyle(() => {
        const angle = turn.value * 180;
        return { opacity: angle < 90 ? 1 : 0, transform: [{ perspective: 760 }, { rotateY: `${angle}deg` }] };
    });
    const back = useAnimatedStyle(() => {
        const angle = turn.value * 180;
        return { opacity: angle < 90 ? 0 : 1, transform: [{ perspective: 760 }, { rotateY: `${angle - 180}deg` }] };
    });

    const side = ({ level, finish }: CoinSide) => (
        <FinishCoin finish={finish} size={COIN}>
            {(ink) => (
                <Text variant="hero" tabular style={{ color: ink, fontSize: 52, lineHeight: 64, letterSpacing: -2 }} maxFontSizeMultiplier={1}>
                    {level}
                </Text>
            )}
        </FinishCoin>
    );
    return (
        <View style={{ width: COIN, height: COIN }} accessible={false} importantForAccessibility="no-hide-descendants">
            {turns && celebrate ? <Sparks sparks={SPARKS} burst={burst} flight={LEVEL_TURN.burst} size={COIN} colour={tokens.accentText} bright={solid ? tokens.accent : LOGO_GOLD[1]} /> : null}
            {turns && before ? <Animated.View style={[StyleSheet.absoluteFill, front]}>{side(before)}</Animated.View> : null}
            <Animated.View style={[StyleSheet.absoluteFill, back]}>{side(now)}</Animated.View>
        </View>
    );
}
