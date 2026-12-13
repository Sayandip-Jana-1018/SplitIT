/**
 * Badges, as the website draws them (src/components/progress/BadgeMedal.tsx): struck like the logo's
 * coin once earned; until then, a ring that fills as it comes closer.
 */
import { ArrowRightLeft, CalendarCheck, CalendarHeart, HeartHandshake, ListChecks, ReceiptText, Sprout, Trophy, Zap, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { LOGO_VIEWBOX } from '@/lib/brand';
import type { GroupBadges } from '@/lib/contract/v1';
import { MEDAL, RING, ringLeft } from '@/lib/medal';
import type { BadgeId } from '@/lib/progress';
import { useLook } from '~/theme/ThemeProvider';
import { FinishCoin } from './LevelCoin';
import { Text } from './Text';

const ICONS: Record<BadgeId, LucideIcon> = {
    first: Sprout,
    paid: ArrowRightLeft,
    quick: Zap,
    receipts: ReceiptText,
    days: CalendarCheck,
    friend: HeartHandshake,
    month: CalendarHeart,
    quarter: Trophy,
    quests: ListChecks,
};

export function BadgeMedal({ id, size, have, need, earned }: { id: string; size: number; have: number; need: number; earned: boolean }) {
    const { tokens } = useLook();
    const Icon = ICONS[id as BadgeId] ?? Sprout;
    const icon = (colour: string) => <Icon size={Math.round(size * 0.36)} color={colour} strokeWidth={2.2} />;
    if (earned) {
        return (
            <FinishCoin finish="classic" size={size}>
                {icon}
            </FinishCoin>
        );
    }
    const { centre, face } = MEDAL;
    return (
        <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={size} height={size} viewBox={LOGO_VIEWBOX} style={StyleSheet.absoluteFill}>
                <Circle cx={centre} cy={centre} r={face} fill={tokens.chip} />
                <Circle cx={centre} cy={centre} r={RING.radius} fill="none" stroke={tokens.chip} strokeWidth={RING.width} />
                {have > 0 ? (
                    <Circle
                        cx={centre}
                        cy={centre}
                        r={RING.radius}
                        fill="none"
                        stroke={tokens.accentText}
                        strokeWidth={RING.width}
                        strokeLinecap="round"
                        strokeDasharray={RING.length}
                        strokeDashoffset={ringLeft(have, need)}
                        transform={`rotate(-90 ${centre} ${centre})`}
                    />
                ) : null}
            </Svg>
            <View>{icon(tokens.fg3)}</View>
        </View>
    );
}

/** The badges a member chose to show in their groups, small, under their name; a tap says their names. */
export function MemberBadges({ badges }: { badges: GroupBadges['people'][number]['badges'] }) {
    const [named, setNamed] = useState(false);
    const names = badges.map((badge) => badge.name).join(', ');
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={`Badges: ${names}`} hitSlop={8} onPress={() => setNamed(!named)} style={{ gap: 3, paddingTop: 4 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                {badges.map((badge) => <BadgeMedal key={badge.id} id={badge.id} size={24} have={1} need={1} earned />)}
            </View>
            {named ? (
                <Text variant="caption" tone="secondary" align="left">
                    {names}
                </Text>
            ) : null}
        </Pressable>
    );
}
