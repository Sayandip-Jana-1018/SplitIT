/**
 * Every group and trip you share money in, with where you stand in each; then Personal, money that's
 * only yours (Phase 6 step 3), which is in no group.
 */
import { router } from 'expo-router';
import { ChevronRight } from '~/ui/icons';
import { View } from 'react-native';
import { groupBalances, ME } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { thisMonth } from '~/data/personal';
import { useLook } from '~/theme/ThemeProvider';
import { rowWords, rowWraps } from '~/theme/type';
import { Appear } from '~/ui/Appear';
import { AvatarStack } from '~/ui/Avatar';
import { EmptyState } from '~/ui/EmptyState';
import { GroupActions } from '~/ui/GroupActions';
import { Invitations } from '~/ui/Invitations';
import { SyncNote } from '~/ui/SyncNote';
import { GlassButton } from '~/ui/GlassButton';
import { members, rupees } from '~/ui/money';
import { Screen } from '~/ui/Screen';
import { Text } from '~/ui/Text';
import { GroupBadge } from '~/ui/Tile';
import { TopBar } from '~/ui/TopBar';

export default function Groups() {
    const { tokens } = useLook();
    const { ledger, real, personOf, onRefresh } = useLedger();
    const total = ledger.expenses.reduce((sum, expense) => sum + expense.amount, 0);
    return (
        <Screen onRefresh={onRefresh}>
            <TopBar />
            <View style={{ alignItems: 'center', gap: 4 }}>
                <Text variant="eyebrow" tone="secondary" onLiquid>
                    Shared spaces
                </Text>
                <Text variant="display" accessibilityRole="header" onLiquid>
                    Your groups
                </Text>
                <Text variant="label" tone="secondary" onLiquid tabular>
                    {ledger.groups.length === 1 ? '1 group' : `${ledger.groups.length} groups`} · {rupees(total)} tracked together
                </Text>
            </View>
            <SyncNote />
            <Invitations />
            <GroupActions />
            {ledger.groups.length === 0 ? <EmptyState emoji="👥" title="No groups yet" hint="Make one for a trip, a flat or a dinner, or join one with the invite link someone sent you." /> : null}
            {ledger.groups.map((group, index) => {
                const mine = groupBalances(ledger, group.id)[ME] ?? 0;
                return (
                    <Appear key={group.id} delay={60 + index * 70}>
                        <GlassButton kind="reg" radius={24} contentStyle={{ padding: 16, gap: 14, alignItems: 'stretch' }} onPress={() => router.push(`/group/${group.id}`)}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                                <GroupBadge group={group} size={48} />
                                <View style={{ ...rowWords(), gap: 2 }}>
                                    <Text variant="heading" align="left">
                                        {group.name}
                                    </Text>
                                    <Text variant="caption" tone="secondary" align="left">
                                        {members(group.memberIds.length)}
                                    </Text>
                                </View>
                                <ChevronRight size={20} color={tokens.muted} />
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <AvatarStack people={group.memberIds.map((id) => personOf(id))} size={28} />
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text variant="caption" tone="muted" align="right" numberOfLines={1} style={{ alignSelf: 'stretch', minWidth: 80 }}>
                                        {mine === 0 ? 'All square' : mine > 0 ? 'You get back' : 'You owe'}
                                    </Text>
                                    <Text variant="heading" tone={mine >= 0 ? 'in' : 'out'} align="right" tabular>
                                        {rupees(Math.abs(mine))}
                                    </Text>
                                </View>
                            </View>
                        </GlassButton>
                    </Appear>
                );
            })}
            <Appear delay={60 + ledger.groups.length * 70}>
                <GlassButton kind="thin" radius={24} contentStyle={{ padding: 16, alignItems: 'stretch' }} onPress={() => router.push('/personal')}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, ...rowWraps() }}>
                        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                            <Text maxFontSizeMultiplier={1} style={{ fontSize: 24, lineHeight: 30 }}>👤</Text>
                        </View>
                        <View style={{ ...rowWords(), gap: 2 }}>
                            <Text variant="heading" align="left">
                                Personal
                            </Text>
                            <Text variant="caption" tone="secondary" align="left">
                                Only you see these
                            </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                            <Text variant="caption" tone="muted" align="right" numberOfLines={1} style={{ alignSelf: 'stretch', minWidth: 80 }}>
                                This month
                            </Text>
                            <Text variant="heading" align="right" tabular>
                                {rupees(thisMonth(ledger.personal, new Date()))}
                            </Text>
                        </View>
                        <ChevronRight size={20} color={tokens.muted} />
                    </View>
                </GlassButton>
            </Appear>
            {real ? (
                <Appear delay={120 + ledger.groups.length * 70}>
                    <GlassButton kind="thin" radius={24} contentStyle={{ padding: 16, alignItems: 'stretch' }} onPress={() => router.push('/recurring')}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                                <Text maxFontSizeMultiplier={1} style={{ fontSize: 24, lineHeight: 30 }}>🔁</Text>
                            </View>
                            <View style={{ ...rowWords(), gap: 2 }}>
                                <Text variant="heading" align="left">
                                    Recurring
                                </Text>
                                <Text variant="caption" tone="secondary" align="left">
                                    Rent, Wi-Fi, subscriptions: added on their day
                                </Text>
                            </View>
                            <ChevronRight size={20} color={tokens.muted} />
                        </View>
                    </GlassButton>
                </Appear>
            ) : null}
        </Screen>
    );
}
