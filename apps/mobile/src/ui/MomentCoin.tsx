/**
 * A money moment's coin, in place of a toast's tick (src/lib/moments.ts), the website's own
 * (src/components/ui/MomentCoin.tsx) drawn natively: your coin, in the finish you wear (the classic
 * one is the logo's, gold rim and rupee on the palette's dark face), turns over to a tick on the
 * accent; a square one bursts a ring of sparks. Static turns a flat medallion instead: the finish's
 * own colour, or the accent, as its toast's own tick sits on one (on Static's turned-over pill a pale
 * face would vanish). Calm shows the tick at once and no burst.
 */
import { useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { LOGO_GOLD, LOGO_RUPEE, LOGO_TICK, LOGO_VIEWBOX } from '@/lib/brand';
import { MOMENT_TIMING, sparkRing, type MomentLevel } from '@/lib/moments';
import { useFinish, useFinishColours } from '~/theme/finish';
import { useLook } from '~/theme/ThemeProvider';
import { burstRun, Sparks } from './Sparks';

const SIZE = 30;
const SPARKS = sparkRing(SIZE / 2);
const BURST_RUN = burstRun(SPARKS, MOMENT_TIMING.burst);

export function MomentCoin({ level }: { level: MomentLevel }) {
    const { tokens, calm, solid } = useLook();
    const finish = useFinish();
    const coin = useFinishColours(finish);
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

    const flat = finish === 'classic' ? { face: tokens.accent, ink: tokens.onAccent } : { face: coin.flat, ink: coin.flatInk };

    return (
        <View style={{ width: SIZE, height: SIZE }} accessible={false} importantForAccessibility="no-hide-descendants">
            {level === 'square' && !calm ? (
                <Sparks sparks={SPARKS} burst={burst} flight={MOMENT_TIMING.burst} size={SIZE} colour={solid ? tokens.accent : tokens.accentText} bright={solid ? tokens.accentText : LOGO_GOLD[1]} />
            ) : null}
            <Animated.View style={[StyleSheet.absoluteFill, front]}>
                <Svg width={SIZE} height={SIZE} viewBox={LOGO_VIEWBOX}>
                    <Defs>
                        <LinearGradient id={`${id}rim`} x1="0.1" y1="0" x2="0.9" y2="1">
                            {coin.metal.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
                        </LinearGradient>
                        <RadialGradient id={`${id}face`} cx="0.35" cy="0.3" r="0.75">
                            <Stop offset="0" stopColor={coin.face[0]} />
                            <Stop offset="1" stopColor={coin.face[1]} />
                        </RadialGradient>
                    </Defs>
                    {solid ? (
                        <Circle cx={256} cy={256} r={186} fill={flat.face} />
                    ) : (
                        <>
                            <Circle cx={256} cy={256} r={186} fill={`url(#${id}rim)`} />
                            <Circle cx={256} cy={256} r={150} fill={`url(#${id}face)`} />
                        </>
                    )}
                    <Path d={LOGO_RUPEE} fill="none" stroke={solid ? flat.ink : coin.ink} strokeWidth={34} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, back]}>
                <Svg width={SIZE} height={SIZE} viewBox={LOGO_VIEWBOX}>
                    <Defs>
                        <LinearGradient id={`${id}rim2`} x1="0.1" y1="0" x2="0.9" y2="1">
                            {coin.metal.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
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
