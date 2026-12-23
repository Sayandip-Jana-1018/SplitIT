/**
 * Where the money went, by category and by where it was spent.
 *
 * All: everything that was yours, your share of every group expense and what you spent alone
 * (Personal, Phase 6 step 3). Groups: the groups only, your share or everyone's. Personal: just you.
 */
import { router } from 'expo-router';
import { ChevronRight } from '~/ui/icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { ME } from '~/data/ledger';
import { categoryColour, coverColour } from '@shared/static/look';
import { useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { rowWords, rowWraps, largeText } from '~/theme/type';
import { categoryEmoji, categoryLabel } from '~/ui/category';
import { EmptyState } from '~/ui/EmptyState';
import { Header } from '~/ui/Header';
import { rupees } from '~/ui/money';
import { RollingAmount } from '~/ui/RollingAmount';
import { PressRow } from '~/ui/PressRow';
import { Screen } from '~/ui/Screen';
import { Segmented } from '~/ui/Segmented';
import { Text } from '~/ui/Text';
import { Donut } from '~/ui/Donut';
import { EmojiTile } from '~/ui/Tile';

type Scope = 'all' | 'groups' | 'personal';
type Basis = 'mine' | 'everyone';
/** The "where" row for Personal, beside the groups. */
const PERSONAL = '__personal__';

/** A bar that grows to its share when it appears: in your colour, or in Static its row's own. */
function Bar({ fraction, colour }: { fraction: number; colour?: string }) {
    const { tokens, calm, solid } = useLook();
    const width = useSharedValue(calm ? fraction : 0);
    useEffect(() => {
        width.value = calm ? fraction : withTiming(fraction, { duration: 700, easing: Easing.out(Easing.cubic) });
    }, [fraction, calm, width]);
    const fill = useAnimatedStyle(() => ({ width: `${Math.max(width.value * 100, 2)}%` }));
    return (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: tokens.chip, overflow: 'hidden' }}>
            <Animated.View style={[{ height: 8, borderRadius: 4, backgroundColor: solid && colour ? colour : tokens.accent }, fill]} />
        </View>
    );
}

export default function Insights() {
    const { tokens, solid } = useLook();
    const { ledger } = useLedger();
    const [scope, setScope] = useState<Scope>('all');
    const [basis, setBasis] = useState<Basis>('mine');

    const { byCategory, byWhere, total, groupCount, personalCount } = useMemo(() => {
        // Everyone's spending only makes sense for the groups; everywhere else it's yours.
        const everyone = scope === 'groups' && basis === 'everyone';
        const categories = new Map<string, number>();
        const where = new Map<string, number>();
        let sum = 0;
        let fromGroups = 0;
        const add = (category: string, place: string, amount: number) => {
            if (amount <= 0) return;
            sum += amount;
            categories.set(category, (categories.get(category) ?? 0) + amount);
            where.set(place, (where.get(place) ?? 0) + amount);
        };
        if (scope !== 'personal') {
            for (const expense of ledger.expenses) {
                const amount = everyone ? expense.amount : (expense.splits.find((split) => split.userId === ME)?.amount ?? 0);
                if (amount > 0) fromGroups += 1;
                add(expense.category, expense.groupId, amount);
            }
        }
        if (scope !== 'groups') for (const item of ledger.personal) add(item.category, PERSONAL, item.amount);
        const sorted = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[1] - a[1]);
        return { byCategory: sorted(categories), byWhere: sorted(where), total: sum, groupCount: fromGroups, personalCount: scope === 'groups' ? 0 : ledger.personal.length };
    }, [ledger, scope, basis]);

    const rows = (entries: [string, number][], describe: (id: string) => { emoji: string; label: string; colour: string }, open?: (id: string) => (() => void) | undefined) => (
        <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
            {entries.map(([id, amount], index) => {
                const { emoji, label, colour } = describe(id);
                const fraction = total > 0 ? amount / total : 0;
                const onPress = open?.(id);
                return (
                    <PressRow key={id} onPress={onPress} style={() => ({ gap: 8, paddingVertical: 12, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border })}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, ...rowWraps() }}>
                            {solid ? <EmojiTile emoji={emoji} colour={colour} size={34} /> : <Text style={{ fontSize: 18, lineHeight: 22 }}>{emoji}</Text>}
                            <Text variant="label" align="left" style={rowWords()} numberOfLines={1}>
                                {label}
                            </Text>
                            <Text variant="caption" tone="muted" tabular>
                                {fraction > 0 && fraction < 0.01 ? '<1%' : `${Math.round(fraction * 100)}%`}
                            </Text>
                            <Text variant="label" tabular style={{ minWidth: 92 }} align="right">
                                {rupees(amount)}
                            </Text>
                            {onPress ? <ChevronRight size={16} color={tokens.muted} /> : null}
                        </View>
                        <Bar fraction={fraction} colour={colour} />
                    </PressRow>
                );
            })}
        </GlassSurface>
    );

    const headline = scope === 'personal' ? 'Spent just on you' : scope === 'groups' ? (basis === 'mine' ? 'Your share of your groups' : 'Spent together') : 'Everything that was yours';
    const counted = [
        scope !== 'personal' ? `${groupCount} group ${groupCount === 1 ? 'expense' : 'expenses'}` : null,
        scope !== 'groups' ? `${personalCount} personal` : null,
    ]
        .filter(Boolean)
        .join(' and ');

    return (
        <Screen tabBar={false}>
            <Header title="Insights" eyebrow="Where the money went" />

            <Segmented<Scope>
                options={[
                    { id: 'all', label: 'All' },
                    { id: 'groups', label: 'Groups' },
                    { id: 'personal', label: 'Personal' },
                ]}
                value={scope}
                onChange={setScope}
            />
            {scope === 'groups' ? (
                <Segmented<Basis>
                    compact
                    options={[
                        { id: 'mine', label: 'Your share' },
                        { id: 'everyone', label: 'Everyone' },
                    ]}
                    value={basis}
                    onChange={setBasis}
                />
            ) : null}

            {solid && total > 0 ? (
                // Static: the money as a ring, each category's arc in its own colour, the total inside.
                <GlassSurface kind="thick" style={{ paddingVertical: 22, gap: 12, alignItems: 'center' }}>
                    <Text variant="eyebrow" tone="secondary">
                        {headline}
                    </Text>
                    <Donut parts={byCategory.map(([id, amount]) => ({ id, fraction: amount / total, colour: categoryColour(id) }))} size={largeText() ? 252 : undefined}>
                        <RollingAmount paise={total} variant="title" weight="heavy" numberOfLines={1} adjustsFontSizeToFit />
                        <Text variant="caption" tone="secondary" numberOfLines={2} maxFontSizeMultiplier={1.6}>
                            {counted}
                        </Text>
                    </Donut>
                </GlassSurface>
            ) : (
                <GlassSurface kind="thick" style={{ paddingVertical: 20, gap: 6 }}>
                    <Text variant="eyebrow" tone="secondary">
                        {headline}
                    </Text>
                    <RollingAmount paise={total} variant="display" weight="semibold" />
                    <Text variant="caption" tone="secondary">
                        {counted}
                    </Text>
                </GlassSurface>
            )}

            {total === 0 ? (
                <EmptyState
                    emoji={scope === 'personal' ? '👤' : '📊'}
                    title="Nothing to show yet"
                    hint={scope === 'personal' ? 'Add an expense just for you and it lands here, sorted by what it was for.' : 'Add an expense and it lands here, sorted by what it was for.'}
                />
            ) : (
                <>
                    <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                        By category
                    </Text>
                    {rows(byCategory, (id) => ({ emoji: categoryEmoji(id), label: categoryLabel(id), colour: categoryColour(id) }))}
                    {scope === 'personal' ? null : (
                        <>
                            <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                                {scope === 'all' ? 'By where' : 'By group'}
                            </Text>
                            {rows(
                                byWhere,
                                (id) => {
                                    if (id === PERSONAL) return { emoji: '👤', label: 'Personal', colour: tokens.accent };
                                    const group = ledger.groups.find((candidate) => candidate.id === id);
                                    const emoji = group?.emoji ?? '👥';
                                    return { emoji, label: group?.name ?? 'Former group', colour: coverColour(emoji, id) };
                                },
                                (id) => (id === PERSONAL ? () => router.push('/personal') : ledger.groups.some((group) => group.id === id) ? () => router.push(`/group/${id}`) : undefined),
                            )}
                        </>
                    )}
                    {scope === 'personal' ? (
                        <Pressable accessibilityRole="button" onPress={() => router.push('/personal')} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', paddingVertical: 6 }}>
                            <Text variant="label" weight="bold" tone="secondary" onLiquid>
                                See every personal expense
                            </Text>
                            <ChevronRight size={16} color={tokens.fg2} />
                        </Pressable>
                    ) : null}
                </>
            )}
        </Screen>
    );
}
