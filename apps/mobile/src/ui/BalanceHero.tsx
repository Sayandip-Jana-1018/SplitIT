/**
 * Static's hero on Home, in place of the glass coin: one bold card in the palette's accent, the
 * screen's single statement piece. Its colour runs from the accent's fill to its sheen, a pool of
 * the palette's second colour glows in the far corner, a soft light falls from the near one, and
 * fine rings echo the coin it stands in for. Everything else on the page stays quiet around it.
 *
 * The colour is drawn at the card's measured size: on Android a drawing sized "100%" took the
 * card's size from before its words were laid out, and covered only part of it.
 */
import { router } from 'expo-router';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { meshColours } from '@shared/static/look';
import { useLook } from '~/theme/ThemeProvider';
import { RollingAmount } from './RollingAmount';
import { Text } from './Text';

export function BalanceHero({ net, label, arrow: Arrow }: { net: number; label: string; arrow: LucideIcon }) {
    const { tokens, paletteId } = useLook();
    const [box, setBox] = useState({ width: 0, height: 0 });
    const ink = tokens.onAccent;
    const light = ink === '#ffffff';
    const [, pool] = meshColours(paletteId);
    const laidOut = (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    return (
        <View style={{ borderRadius: 30, backgroundColor: tokens.accent, boxShadow: tokens.shadowGlow }}>
            <View onLayout={laidOut} style={{ borderRadius: 30, overflow: 'hidden', paddingVertical: 30, paddingHorizontal: 22, alignItems: 'center', gap: 8 }}>
                {box.width > 0 ? (
                    <Svg style={StyleSheet.absoluteFill} width={box.width} height={box.height}>
                        <Defs>
                            <LinearGradient id="hero-fill" x1="0" y1="1" x2="1" y2="0">
                                <Stop offset="0" stopColor={tokens.accent} />
                                <Stop offset="1" stopColor={tokens.accent2} />
                            </LinearGradient>
                            <RadialGradient id="hero-pool" cx="100%" cy="0%" rx="70%" ry="80%" fx="100%" fy="0%">
                                <Stop offset="0" stopColor={pool} stopOpacity={0.55} />
                                <Stop offset="1" stopColor={pool} stopOpacity={0} />
                            </RadialGradient>
                            <RadialGradient id="hero-light" cx="8%" cy="0%" rx="70%" ry="90%" fx="8%" fy="0%">
                                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.26} />
                                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                            </RadialGradient>
                        </Defs>
                        <Rect width={box.width} height={box.height} fill="url(#hero-fill)" />
                        <Rect width={box.width} height={box.height} fill="url(#hero-pool)" />
                        <Rect width={box.width} height={box.height} fill="url(#hero-light)" />
                        {[46, 84, 122, 160].map((r, index) => (
                            <Circle key={r} cx={box.width * 0.92} cy={box.height * 0.14} r={r} fill="none" stroke={ink} strokeOpacity={0.16 - index * 0.03} strokeWidth={1.2} />
                        ))}
                    </Svg>
                ) : null}
                <Text variant="eyebrow" style={{ color: ink, opacity: 0.8 }}>
                    {label}
                </Text>
                <RollingAmount paise={net} sign variant="hero" weight="heavy" tone="onAccent" numberOfLines={1} adjustsFontSizeToFit />
                <Pressable
                    accessibilityRole="button"
                    accessibilityHint="Opens your Balance Journey"
                    onPress={() => router.push('/journey')}
                    hitSlop={8}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, backgroundColor: light ? `rgba(255,255,255,${pressed ? 0.3 : 0.2})` : `rgba(0,0,0,${pressed ? 0.16 : 0.1})`, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 })}
                >
                    <Arrow size={14} color={ink} strokeWidth={2.4} />
                    <Text variant="caption" weight="bold" tone="onAccent">
                        Across your groups
                    </Text>
                    <ChevronRight size={14} color={ink} strokeWidth={2.4} />
                </Pressable>
            </View>
        </View>
    );
}
