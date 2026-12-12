/**
 * Good habits (docs/mobile/ROADMAP.md, Phase 7 step 3): your points and weekly streak, what's due
 * and by when, how points work, and what earned each one. Only ever your own: nobody sees anyone
 * else's. The server counts them (src/lib/habitCount.ts), so the website shows the same; the switch
 * at the end turns the counting off.
 *
 * Online only, like Recurring. A pull counts them again.
 */
import { router } from 'expo-router';
import { ArrowRightLeft, CalendarCheck, Plus, ReceiptText, Sprout, UserPlus, Zap, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { Habits } from '@/lib/contract/v1';
import { awardLine, dueLine, HABIT_KINDS, HABIT_NOTES, HABIT_RULES, plusPoints, streakLine, streakTitle } from '@/lib/habits';
import { api } from '~/api';
import { authErrorMessage, useAuth } from '~/auth/AuthProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { Appear } from '~/ui/Appear';
import { EmptyState } from '~/ui/EmptyState';
import { GlassButton } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { rupees } from '~/ui/money';
import { Screen } from '~/ui/Screen';
import { Skeleton } from '~/ui/Skeleton';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';

const ICONS: Record<string, LucideIcon> = { quick: Zap, settled: ArrowRightLeft, friend: UserPlus, receipt: ReceiptText, expense: Plus };

export default function HabitsScreen() {
    const auth = useAuth();
    const toast = useToast();
    const [data, setData] = useState<Habits | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setFailed(null);
        try {
            setData(await api.habits());
        } catch (error) {
            setFailed(authErrorMessage(error));
        }
    }, []);

    useEffect(() => {
        if (auth.status !== 'signed_in') return;
        let live = true;
        api.habits()
            .then((habits) => live && setData(habits))
            .catch((error: unknown) => live && setFailed(authErrorMessage(error)));
        return () => {
            live = false;
        };
    }, [auth.status]);

    const turn = async (on: boolean) => {
        setSaving(true);
        try {
            setData(await api.setHabits(on));
            toast(on ? 'Good habits are on' : 'Off. Nothing is counted');
        } catch (error) {
            toast(authErrorMessage(error), 'info');
        } finally {
            setSaving(false);
        }
    };

    if (auth.status !== 'signed_in') {
        return (
            <Screen tabBar={false}>
                <Header title="Good habits" />
                <EmptyState emoji="🌱" title="Sign in to count them" hint="Points for paying back, adding expenses on their day and bringing friends, with a weekly streak. Only you see them." />
            </Screen>
        );
    }

    return (
        <Screen tabBar={false} onRefresh={load}>
            <Header title="Good habits" eyebrow="Only you see this" />
            {failed ? (
                <EmptyState
                    emoji="📡"
                    title="Couldn’t count your points"
                    hint={failed}
                    action={
                        <GlassButton kind="thin" contentStyle={{ height: 46, paddingHorizontal: 26 }} onPress={() => void load()}>
                            <Text variant="label">Try again</Text>
                        </GlassButton>
                    }
                />
            ) : data === null ? (
                <View style={{ gap: 10 }}>
                    <Skeleton height={190} radius={28} />
                    <Skeleton height={72} radius={22} />
                    <Skeleton height={72} radius={22} />
                </View>
            ) : data.on ? (
                <Counted habits={data} saving={saving} onOff={() => void turn(false)} />
            ) : (
                <EmptyState
                    emoji="🌱"
                    title="Good habits are off"
                    hint="Nothing is counted while this is off. Turn it on and your points and streak are there again, worked out from your expenses and payments."
                    action={
                        <GlassButton kind="accent" disabled={saving} contentStyle={{ height: 48, paddingHorizontal: 28 }} onPress={() => void turn(true)}>
                            <Text variant="label" weight="bold" tone="onAccent">
                                {saving ? 'Turning on…' : 'Turn it on'}
                            </Text>
                        </GlassButton>
                    }
                />
            )}
        </Screen>
    );
}

function Counted({ habits, saving, onOff }: { habits: Habits; saving: boolean; onOff: () => void }) {
    const { tokens } = useLook();
    return (
        <>
            <GlassSurface kind="thick" style={{ paddingVertical: 22, paddingHorizontal: 18, gap: 6, alignItems: 'center' }}>
                <Text variant="display" weight="semibold" tabular>
                    {habits.points.toLocaleString('en-IN')}
                </Text>
                <Text variant="caption" tone="secondary">
                    {habits.points === 1 ? 'point' : 'points'}
                    {habits.monthPoints > 0 ? ` · ${plusPoints(habits.monthPoints)} this month` : ''}
                </Text>
                <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: tokens.border, marginVertical: 10 }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <CalendarCheck size={18} color={tokens.accentText} strokeWidth={2.4} />
                    <Text variant="heading">{streakTitle(habits.streak)}</Text>
                </View>
                <Text variant="caption" tone="secondary" style={{ maxWidth: 290 }}>
                    {streakLine(habits.streak)}
                </Text>
            </GlassSurface>

            {habits.owing.length > 0 ? (
                <Block title="To pay back" delay={60}>
                    {habits.owing.map((row, index) => (
                        <Row
                            key={row.group.id}
                            first={index === 0}
                            leading={<Text style={{ fontSize: 22, lineHeight: 28 }}>{row.group.emoji}</Text>}
                            title={row.group.name}
                            hint={dueLine(row)}
                            late={row.overdue}
                            end={rupees(row.amount)}
                            onPress={() => router.push(`/group/${row.group.id}`)}
                        />
                    ))}
                </Block>
            ) : null}

            <Block title="How points work" delay={120}>
                {HABIT_KINDS.map((kind, index) => {
                    const earned = habits.kinds.find((row) => row.kind === kind);
                    return <Row key={kind} first={index === 0} leading={<KindIcon kind={kind} />} title={HABIT_RULES[kind].label} hint={earned ? `${earned.times} so far` : null} end={plusPoints(HABIT_RULES[kind].points)} />;
                })}
            </Block>
            <View style={{ gap: 8, paddingHorizontal: 10 }}>
                {HABIT_NOTES.map((note) => (
                    <Text key={note} variant="caption" tone="secondary" onLiquid>
                        {note}
                    </Text>
                ))}
            </View>

            {habits.recent.length > 0 ? (
                <Block title="What earned them" delay={180}>
                    {habits.recent.map((award, index) => {
                        const group = award.group?.open ? award.group : null;
                        return (
                            <Row
                                key={award.id}
                                first={index === 0}
                                leading={<KindIcon kind={award.kind} />}
                                title={award.title}
                                hint={awardLine(award)}
                                end={plusPoints(award.points)}
                                onPress={group ? () => router.push(`/group/${group.id}`) : undefined}
                            />
                        );
                    })}
                </Block>
            ) : null}

            <GlassButton kind="thin" disabled={saving} style={{ alignSelf: 'center' }} contentStyle={{ height: 46, paddingHorizontal: 24 }} onPress={onOff}>
                <Text variant="label" tone="secondary">
                    {saving ? 'Turning off…' : 'Turn good habits off'}
                </Text>
            </GlassButton>
        </>
    );
}

function KindIcon({ kind }: { kind: string }) {
    const { tokens } = useLook();
    const Icon = ICONS[kind] ?? Sprout;
    return <Icon size={18} color={tokens.accentText} strokeWidth={2.4} />;
}

function Block({ title, delay, children }: { title: string; delay: number; children: ReactNode }) {
    return (
        <Appear delay={delay} style={{ gap: 10 }}>
            <Text variant="eyebrow" tone="secondary" onLiquid>
                {title}
            </Text>
            <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 2 }}>{children}</GlassSurface>
        </Appear>
    );
}

interface RowProps {
    first: boolean;
    leading: ReactNode;
    title: string;
    hint: string | null;
    late?: boolean;
    end: string;
    onPress?: () => void;
}

function Row({ first, leading, title, hint, late, end, onPress }: RowProps) {
    const { tokens } = useLook();
    return (
        <Pressable
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={[title, hint, end].filter(Boolean).join(', ')}
            disabled={!onPress}
            onPress={onPress}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 14, backgroundColor: pressed ? tokens.chip : 'transparent', borderTopWidth: first ? 0 : 1, borderTopColor: tokens.border })}
        >
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>{leading}</View>
            <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label" align="left" numberOfLines={2}>
                    {title}
                </Text>
                {hint ? (
                    <Text variant="caption" tone={late ? 'danger' : 'secondary'} align="left" numberOfLines={1}>
                        {hint}
                    </Text>
                ) : null}
            </View>
            <Text variant="label" align="right" tabular>
                {end}
            </Text>
        </Pressable>
    );
}
