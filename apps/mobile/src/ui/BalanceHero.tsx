/**
 * Static's hero on Home, in place of the glass coin: one bold card in the palette's accent
 * (AccentCard), the screen's single statement piece. Everything else on the page stays quiet around it.
 */
import { router } from 'expo-router';
import { ChevronRight, type LucideIcon } from '~/ui/icons';
import { Pressable } from 'react-native';
import { useLook } from '~/theme/ThemeProvider';
import { AccentCard, onCard } from './AccentCard';
import { RollingAmount } from './RollingAmount';
import { Text } from './Text';

export function BalanceHero({ net, label, arrow: Arrow }: { net: number; label: string; arrow: LucideIcon }) {
    const { tokens } = useLook();
    const ink = tokens.onAccent;
    return (
        <AccentCard contentStyle={{ paddingVertical: 30, paddingHorizontal: 22, gap: 8 }}>
            <Text variant="eyebrow" onLiquid style={{ color: ink, opacity: 0.95 }}>
                {label}
            </Text>
            <RollingAmount paise={net} sign variant="hero" weight="heavy" tone="onAccent" numberOfLines={1} adjustsFontSizeToFit />
            <Pressable
                accessibilityRole="button"
                accessibilityHint="Opens your Balance Journey"
                onPress={() => router.push('/journey')}
                hitSlop={8}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, backgroundColor: onCard(ink, pressed), borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 })}
            >
                <Arrow size={14} color={ink} strokeWidth={2.4} />
                <Text variant="caption" weight="bold" tone="onAccent">
                    Across your groups
                </Text>
                <ChevronRight size={14} color={ink} strokeWidth={2.4} />
            </Pressable>
        </AccentCard>
    );
}
