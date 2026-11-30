/**
 * Personal (docs/mobile/ROADMAP.md, Phase 6 step 3): money that's only yours, apart from every group
 * and balance, seen by no one else. This month's total at the top, then each month, newest first.
 * A tap opens one to change or delete it; Add one starts a new one with Personal already chosen.
 * They come from here, from Add expense's Personal, and from Payment capture's Personal.
 */
import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { useLedger } from '~/data/LedgerProvider';
import { byMonth, thisMonth } from '~/data/personal';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { Appear } from '~/ui/Appear';
import { categoryEmoji, categoryLabel } from '~/ui/category';
import { EmptyState } from '~/ui/EmptyState';
import { GlassButton } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { rupees } from '~/ui/money';
import { RollingAmount } from '~/ui/RollingAmount';
import { Screen } from '~/ui/Screen';
import { Text } from '~/ui/Text';
import { when } from '~/ui/time';

export default function Personal() {
    const { tokens } = useLook();
    const { ledger, onRefresh } = useLedger();
    const months = useMemo(() => byMonth(ledger.personal), [ledger.personal]);
    const now = new Date();
    const spent = thisMonth(ledger.personal, now);
    const count = ledger.personal.filter((item) => item.date.getFullYear() === now.getFullYear() && item.date.getMonth() === now.getMonth()).length;

    return (
        <Screen tabBar={false} onRefresh={onRefresh}>
            <Header title="Personal" eyebrow="Only you see these" />

            <GlassSurface kind="thick" style={{ paddingVertical: 20, gap: 6 }}>
                <Text variant="eyebrow" tone="secondary">
                    This month, just you
                </Text>
                <RollingAmount paise={spent} variant="display" weight="semibold" />
                <Text variant="caption" tone="secondary">
                    {count === 1 ? '1 expense' : `${count} expenses`} · apart from your groups and their balances
                </Text>
            </GlassSurface>

            <GlassButton kind="accent" contentStyle={{ height: 52, flexDirection: 'row', gap: 8 }} accessibilityLabel="Add a personal expense" onPress={() => router.push({ pathname: '/add', params: { group: 'personal' } })}>
                <Plus size={18} color={tokens.onAccent} strokeWidth={2.6} />
                <Text variant="label" weight="bold" tone="onAccent">
                    Add one
                </Text>
            </GlassButton>

            {months.length === 0 ? (
                <EmptyState emoji="👤" title="Nothing here yet" hint="What only you pay for: your coffee, books, the gym. Add one here, choose Personal on a new expense, or tap Personal on a payment in Payment capture." />
            ) : (
                months.map((month, monthIndex) => (
                    <Appear key={month.key} delay={Math.min(monthIndex, 4) * 60} style={{ gap: 10 }}>
                        <Text variant="eyebrow" tone="secondary" onLiquid>
                            {month.label} · {rupees(month.total)}
                        </Text>
                        <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 2 }}>
                            {month.items.map((item, index) => (
                                <Pressable
                                    key={item.id}
                                    accessibilityRole="button"
                                    accessibilityLabel={`${item.title}, ${rupees(item.amount)}. Change or delete`}
                                    onPress={() => router.push({ pathname: '/add', params: { personal: item.id } })}
                                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 14, backgroundColor: pressed ? tokens.chip : 'transparent', borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border })}
                                >
                                    <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                                        <Text style={{ fontSize: 20, lineHeight: 26 }}>{categoryEmoji(item.category)}</Text>
                                    </View>
                                    <View style={{ flex: 1, gap: 2 }}>
                                        <Text variant="label" align="left" numberOfLines={1}>
                                            {item.title}
                                        </Text>
                                        <Text variant="caption" tone="secondary" align="left" numberOfLines={1}>
                                            {categoryLabel(item.category)} · {when(item.date, now)}
                                            {item.pending ? ' · sending' : ''}
                                        </Text>
                                    </View>
                                    <Text variant="label" align="right" tabular>
                                        {rupees(item.amount)}
                                    </Text>
                                </Pressable>
                            ))}
                        </GlassSurface>
                    </Appear>
                ))
            )}
        </Screen>
    );
}
