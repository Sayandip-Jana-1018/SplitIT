/**
 * Static's hero on Home, in place of the glass coin: one bold card in your accent, the screen's
 * single statement piece. Its colour runs from the accent's fill to its bright, a soft light falls
 * from the top corner, and fine rings in the corner echo the coin it stands in for. Everything
 * else on the page stays quiet around it.
 */
import { router } from 'expo-router';
import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useLook } from '~/theme/ThemeProvider';
import { RollingAmount } from './RollingAmount';
import { Text } from './Text';

export function BalanceHero({ net, label, arrow: Arrow }: { net: number; label: string; arrow: LucideIcon }) {
    const { tokens } = useLook();
    const ink = tokens.onAccent;
    return (
        <View style={{ borderRadius: 30, boxShadow: `0px 18px 40px ${tokens.accent}59` }}>
            <View style={{ borderRadius: 30, overflow: 'hidden', paddingVertical: 30, paddingHorizontal: 22, alignItems: 'center', gap: 8 }}>
                <Svg style={{ position: 'absolute', left: 0, top: 0 }} width="100%" height="100%">
                    <Defs>
                        <LinearGradient id="hero-fill" x1="0" y1="1" x2="1" y2="0">
                            <Stop offset="0" stopColor={tokens.accent} />
                            <Stop offset="1" stopColor={tokens.accent2} />
                        </LinearGradient>
                        <RadialGradient id="hero-light" cx="12%" cy="0%" r="75%">
                            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.28} />
                            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                        </RadialGradient>
                    </Defs>
                    <Rect width="100%" height="100%" fill="url(#hero-fill)" />
                    <Rect width="100%" height="100%" fill="url(#hero-light)" />
                    {[46, 84, 122, 160].map((r, index) => (
                        <Circle key={r} cx="92%" cy="16%" r={r} fill="none" stroke={ink} strokeOpacity={0.14 - index * 0.025} strokeWidth={1.2} />
                    ))}
                </Svg>
                <Text variant="eyebrow" style={{ color: ink, opacity: 0.78 }}>
                    {label}
                </Text>
                <RollingAmount paise={net} sign variant="hero" weight="heavy" tone="onAccent" numberOfLines={1} adjustsFontSizeToFit />
                <Pressable
                    accessibilityRole="button"
                    accessibilityHint="Opens your Balance Journey"
                    onPress={() => router.push('/journey')}
                    hitSlop={8}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, backgroundColor: ink === '#FFFFFF' ? `rgba(255,255,255,${pressed ? 0.3 : 0.2})` : `rgba(0,0,0,${pressed ? 0.16 : 0.1})`, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 })}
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
