/**
 * Your progress (docs/mobile/ROADMAP.md, Phase 7 steps 3 and 4), as the website shows it: your level
 * on your coin, the weekly streak, the month's quests, what's due and by when, badges and coin
 * finishes; and, on the second tab, how points work and what earned each one. Only ever your own:
 * the one thing a group can see is your badges, and only if you turn that on. The server counts it
 * all (src/lib/habitCount.ts); the switch at the end turns it off.
 *
 * Online only, like Recurring. A pull counts it again.
 */
import { router } from 'expo-router';
import { ArrowRightLeft, CalendarCheck, CalendarDays, Check, ListChecks, Plus, ReceiptText, ShieldCheck, Sprout, UserPlus, Zap, type LucideIcon } from '~/ui/icons';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { Habits, HabitsChange, Progress } from '@/lib/contract/v1';
import { FINISHES, finishOf, type FinishId } from '@/lib/finishes';
import { awardLine, dueLine, HABIT_KINDS, HABIT_NOTES, HABIT_RULES, plusPoints, streakLine, streakTitle } from '@/lib/habits';
import { badgeLine, badgesEarned, finishOpen, levelLine, levelShare, newFinish, QUEST_NOTE, questLine, questsTitle } from '@/lib/progress';
import { api } from '~/api';
import { authErrorMessage, useAuth } from '~/auth/AuthProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { rowWords, rowWraps } from '~/theme/type';
import { Appear } from '~/ui/Appear';
import { BadgeMedal } from '~/ui/BadgeMedal';
import { EmptyState } from '~/ui/EmptyState';
import { GlassButton, tap } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { FinishCoin, LevelCoin, type CoinSide } from '~/ui/LevelCoin';
import { rupees } from '~/ui/money';
import { PressRow } from '~/ui/PressRow';
import { Screen } from '~/ui/Screen';
import { Segmented } from '~/ui/Segmented';
import { Skeleton } from '~/ui/Skeleton';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';

const ICONS: Record<string, LucideIcon> = { quick: Zap, settled: ArrowRightLeft, friend: UserPlus, quest: ListChecks, receipt: ReceiptText, expense: Plus };
const QUEST_ICONS: Record<string, LucideIcon> = { expenses: Plus, days: CalendarDays, receipts: ReceiptText, receiptDays: ReceiptText, weeks: ShieldCheck };

/** Saves a change and answers whether it was saved. */
type Change = (change: HabitsChange) => Promise<boolean>;

export default function ProgressScreen() {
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

    const change: Change = async (body) => {
        try {
            const next = await api.changeHabits(body);
            setData(next);
            void auth.wear(next.progress?.finish ?? 'classic');
            return true;
        } catch (error) {
            toast(authErrorMessage(error), 'info');
            return false;
        }
    };

    const turn = async (on: boolean) => {
        setSaving(true);
        if (await change({ on })) toast(on ? 'Your progress is on' : 'Off. Nothing is counted');
        setSaving(false);
    };

    if (auth.status !== 'signed_in') {
        return (
            <Screen tabBar={false}>
                <Header title="Your progress" />
                <EmptyState emoji="🌱" title="Sign in to see it" hint="Levels, quests and badges for paying back, adding expenses on their day and bringing friends, with a weekly streak. Only you see them." />
            </Screen>
        );
    }

    return (
        <Screen tabBar={false} onRefresh={load}>
            <Header title="Your progress" eyebrow="Only you see this" />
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
                    <Skeleton height={360} radius={28} />
                    <Skeleton height={72} radius={22} />
                    <Skeleton height={72} radius={22} />
                </View>
            ) : data.progress ? (
                <Standing habits={data} progress={data.progress} change={change} saving={saving} onOff={() => void turn(false)} />
            ) : (
                <EmptyState
                    emoji="🌱"
                    title="Your progress is off"
                    hint="Nothing is counted while this is off, your coin is the classic one and nobody sees your badges. Turn it on and it’s all there again, worked out from your expenses and payments."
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

function Standing({ habits, progress, change, saving, onOff }: { habits: Habits; progress: Progress; change: Change; saving: boolean; onOff: () => void }) {
    const { tokens } = useLook();
    const [tab, setTab] = useState<'progress' | 'points'>('progress');
    const worn = finishOf(progress.finish).id;
    /** A level reached since you last looked: the coin turns from that one to this. */
    const [arrival] = useState(() => (progress.level > progress.seen ? { from: progress.seen, opened: newFinish(progress.seen, progress.level) } : null));
    const [coin, setCoin] = useState<{ before: CoinSide | null; finish: FinishId }>(() =>
        arrival ? { before: { level: arrival.from, finish: worn }, finish: arrival.opened?.id ?? worn } : { before: null, finish: worn },
    );
    const [choosing, setChoosing] = useState<FinishId | null>(null);

    useEffect(() => {
        if (arrival) void change({ seen: progress.level });
        // Once, for the level it opened with.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const choose = async (finish: FinishId) => {
        if (choosing || finish === worn) return;
        tap();
        setChoosing(finish);
        const saved = await change({ finish });
        setChoosing(null);
        // The coin already shows a finish that has just opened: nothing to turn.
        if (saved && coin.finish !== finish) setCoin({ before: { level: progress.level, finish: coin.finish }, finish });
    };

    const opened = arrival?.opened && arrival.opened.id !== worn ? arrival.opened : null;
    return (
        <>
            <GlassSurface kind="thick" style={{ paddingVertical: 22, paddingHorizontal: 18, gap: 6, alignItems: 'center' }}>
                <LevelCoin
                    key={coin.before ? `${coin.before.level}${coin.before.finish}-${coin.finish}` : 'still'}
                    now={{ level: progress.level, finish: coin.finish }}
                    before={coin.before}
                    celebrate={arrival !== null && coin.before?.level === arrival.from}
                />
                <Text variant="title" accessibilityRole="header" style={{ marginTop: 8 }}>
                    Level {progress.level}
                </Text>
                <Text variant="caption" tone="secondary" tabular>
                    {habits.points.toLocaleString('en-IN')} {habits.points === 1 ? 'point' : 'points'}
                    {habits.monthPoints > 0 ? ` · ${plusPoints(habits.monthPoints)} this month` : ''}
                </Text>
                <Bar share={levelShare(habits.points, progress)} width={240} height={8} />
                <Text variant="caption" tone="secondary" tabular>
                    {levelLine(habits.points, progress)}
                </Text>
                {opened ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingVertical: 6, paddingLeft: 18, paddingRight: 6, borderRadius: 999, backgroundColor: tokens.chip }}>
                        <Text variant="label" weight="bold">
                            {opened.name} is yours
                        </Text>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Use the ${opened.name} coin`}
                            disabled={choosing !== null}
                            onPress={() => void choose(opened.id)}
                            hitSlop={6}
                            style={({ pressed }) => ({ minHeight: 36, paddingVertical: 4, paddingHorizontal: 18, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.accent, opacity: pressed || choosing ? 0.7 : 1 })}
                        >
                            <Text variant="label" weight="bold" tone="onAccent">
                                Use it
                            </Text>
                        </Pressable>
                    </View>
                ) : null}
                <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: tokens.border, marginVertical: 10 }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <CalendarCheck size={18} color={tokens.accentText} strokeWidth={2.4} />
                    <Text variant="heading">{streakTitle(habits.streak)}</Text>
                </View>
                <Text variant="caption" tone="secondary" style={{ maxWidth: 290 }}>
                    {streakLine(habits.streak)}
                </Text>
            </GlassSurface>

            <Segmented
                options={[
                    { id: 'progress', label: 'Progress' },
                    { id: 'points', label: 'Points' },
                ]}
                value={tab}
                onChange={setTab}
            />

            {tab === 'progress' ? (
                <>
                    <Block title={questsTitle()} delay={60}>
                        {progress.quests.map((quest, index) => {
                            const done = quest.have >= quest.need;
                            return <Row key={quest.id} first={index === 0} leading={<KindIcon kind={quest.kind} icons={QUEST_ICONS} />} title={quest.title} share={quest.have / quest.need} end={done ? 'Done' : questLine(quest)} done={done} />;
                        })}
                    </Block>
                    <Note>{QUEST_NOTE}</Note>
                    <Owing rows={habits.owing} />
                    <Badges progress={progress} change={change} />
                    <Finishes level={progress.level} worn={worn} choosing={choosing} onChoose={(finish) => void choose(finish)} />
                </>
            ) : (
                <Points habits={habits} />
            )}

            <GlassButton kind="thin" disabled={saving} style={{ alignSelf: 'center' }} contentStyle={{ height: 46, paddingHorizontal: 24 }} onPress={onOff}>
                <Text variant="label" tone="secondary">
                    {saving ? 'Turning off…' : 'Turn your progress off'}
                </Text>
            </GlassButton>
        </>
    );
}

function Owing({ rows }: { rows: Habits['owing'] }) {
    if (rows.length === 0) return null;
    return (
        <Block title="To pay back" delay={60}>
            {rows.map((row, index) => (
                <Row
                    key={row.group.id}
                    first={index === 0}
                    leading={<Text maxFontSizeMultiplier={1} style={{ fontSize: 22, lineHeight: 28 }}>{row.group.emoji}</Text>}
                    title={row.group.name}
                    hint={dueLine(row)}
                    late={row.overdue}
                    end={rupees(row.amount)}
                    onPress={() => router.push(`/group/${row.group.id}`)}
                />
            ))}
        </Block>
    );
}

function Badges({ progress, change }: { progress: Progress; change: Change }) {
    const { tokens } = useLook();
    const [open, setOpen] = useState<string | null>(null);
    const [showing, setShowing] = useState<boolean | null>(null);
    const chosen = progress.badges.find((badge) => badge.id === open);
    const shown = showing ?? progress.showBadges;

    const show = async () => {
        tap();
        // The switch moves at once, and back again if it couldn't be saved.
        setShowing(!shown);
        await change({ showBadges: !shown });
        setShowing(null);
    };

    return (
        <Block title={`Badges · ${badgesEarned(progress.badges)}`} delay={120}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: 14, rowGap: 6 }}>
                {progress.badges.map((badge) => {
                    const line = badgeLine(badge);
                    return (
                        <Pressable
                            key={badge.id}
                            accessibilityRole="button"
                            accessibilityLabel={`${badge.name}. ${badge.how}. ${line}`}
                            onPress={() => {
                                tap();
                                setOpen(badge.id === open ? null : badge.id);
                            }}
                            style={{ width: '33.333%', alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 2, borderRadius: 18, backgroundColor: badge.id === open ? tokens.chip : 'transparent' }}
                        >
                            <BadgeMedal id={badge.id} size={62} have={badge.have} need={badge.need} earned={badge.earnedAt !== null} />
                            <Text variant="caption" weight="bold" style={{ marginTop: 6, alignSelf: 'stretch' }} numberOfLines={2}>
                                {badge.name}
                            </Text>
                            <Text variant="caption" tone="secondary" tabular style={{ alignSelf: 'stretch' }}>
                                {badge.earnedAt ? 'Earned' : line}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
            <View accessibilityLiveRegion="polite" style={{ minHeight: 52, justifyContent: 'center', paddingVertical: 10 }}>
                <Text variant="caption" tone="secondary">
                    {chosen ? `${chosen.how}. ${badgeLine(chosen)}` : 'Choose a badge to see what it takes.'}
                </Text>
            </View>
            <Pressable
                accessibilityRole="switch"
                aria-checked={shown}
                aria-busy={showing !== null}
                accessibilityLabel="Show my badges in my groups"
                disabled={showing !== null}
                onPress={() => void show()}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: tokens.border, paddingVertical: 14, opacity: pressed ? 0.7 : 1 })}
            >
                <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="label" align="left">
                        Show my badges in my groups
                    </Text>
                    <Text variant="caption" tone="secondary" align="left">
                        Only the badges: never your points, level or streak
                    </Text>
                </View>
                <View style={{ minWidth: 52, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: shown ? tokens.accent : tokens.chip }}>
                    <Text variant="caption" weight="bold" tone={shown ? 'onAccent' : 'secondary'}>
                        {shown ? 'On' : 'Off'}
                    </Text>
                </View>
            </Pressable>
        </Block>
    );
}

function Finishes({ level, worn, choosing, onChoose }: { level: number; worn: FinishId; choosing: FinishId | null; onChoose: (finish: FinishId) => void }) {
    const { tokens } = useLook();
    return (
        <>
            <Block title="Your coin" delay={180}>
                <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingVertical: 12, rowGap: 4 }}>
                    {FINISHES.map((finish) => {
                        const wearing = finish.id === (choosing ?? worn);
                        // One you already wear stays yours, even if your points go down.
                        const opened = finishOpen(finish.id, level) || finish.id === worn;
                        const line = wearing ? 'Wearing' : opened ? 'Yours' : `Level ${finish.level}`;
                        return (
                            <Pressable
                                key={finish.id}
                                accessibilityRole="radio"
                                aria-checked={wearing}
                                accessibilityState={{ disabled: !opened }}
                                accessibilityLabel={opened ? `${finish.name}. ${line}` : `${finish.name}. Opens at level ${finish.level}`}
                                disabled={!opened || choosing !== null}
                                onPress={() => onChoose(finish.id)}
                                style={{ width: '33.333%', alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 2 }}
                            >
                                <View style={{ padding: 3, borderRadius: 999, borderWidth: 2, borderColor: wearing ? tokens.accentText : 'transparent', opacity: opened ? 1 : 0.5 }}>
                                    <FinishCoin finish={finish.id} size={58}>
                                        {(ink) => (
                                            <Text variant="title" style={{ color: ink }} maxFontSizeMultiplier={1}>
                                                ₹
                                            </Text>
                                        )}
                                    </FinishCoin>
                                </View>
                                <Text variant="caption" weight="bold" style={{ marginTop: 4, alignSelf: 'stretch' }}>
                                    {finish.name}
                                </Text>
                                <Text variant="caption" tone={wearing ? 'accent' : 'secondary'} tabular style={{ alignSelf: 'stretch' }}>
                                    {line}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
            </Block>
            <Note>New levels open new finishes. All your coins wear the one you choose; the SplitIT logo stays as it is.</Note>
        </>
    );
}

function Points({ habits }: { habits: Habits }) {
    return (
        <>
            <Block title="How points work" delay={0}>
                {HABIT_KINDS.map((kind, index) => {
                    const earned = habits.kinds.find((row) => row.kind === kind);
                    return <Row key={kind} first={index === 0} leading={<KindIcon kind={kind} />} title={HABIT_RULES[kind].label} hint={earned ? `${earned.times} so far` : null} end={plusPoints(HABIT_RULES[kind].points)} />;
                })}
            </Block>
            <View style={{ gap: 8 }}>
                {HABIT_NOTES.map((note) => (
                    <Note key={note}>{note}</Note>
                ))}
            </View>

            {habits.recent.length > 0 ? (
                <Block title="What earned them" delay={60}>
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
        </>
    );
}

function Note({ children }: { children: string }) {
    return (
        <Text variant="caption" tone="secondary" onLiquid style={{ paddingHorizontal: 10 }}>
            {children}
        </Text>
    );
}

function KindIcon({ kind, icons = ICONS }: { kind: string; icons?: Record<string, LucideIcon> }) {
    const { tokens } = useLook();
    const Icon = icons[kind] ?? Sprout;
    return <Icon size={18} color={tokens.accentText} strokeWidth={2.4} />;
}

/** How far along, as a filled track. The words beside it say the same to a screen reader. */
function Bar({ share, width, height }: { share: number; width?: number; height: number }) {
    const { tokens } = useLook();
    const part = Math.min(1, Math.max(0, share));
    return (
        <View importantForAccessibility="no-hide-descendants" style={{ width: width ?? '100%', maxWidth: '100%', height, marginVertical: 5, borderRadius: height, backgroundColor: tokens.chip, overflow: 'hidden' }}>
            <View style={{ width: `${part * 100}%`, minWidth: part > 0 ? height : 0, height, borderRadius: height, backgroundColor: tokens.accentText }} />
        </View>
    );
}

function Block({ title, delay, children }: { title: string; delay: number; children: ReactNode }) {
    return (
        <Appear delay={delay} style={{ gap: 10 }}>
            <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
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
    hint?: string | null;
    late?: boolean;
    /** How far along, as a bar under the title. */
    share?: number;
    end: string;
    done?: boolean;
    onPress?: () => void;
}

function Row({ first, leading, title, hint, late, share, end, done, onPress }: RowProps) {
    const { tokens } = useLook();
    return (
        <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: tokens.border }}>
            <PressRow
                accessibilityLabel={[title, hint, end].filter(Boolean).join(', ')}
                onPress={onPress}
                style={(pressed) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 14, backgroundColor: pressed ? tokens.chip : 'transparent', ...rowWraps() })}
            >
                <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>{leading}</View>
                <View style={{ ...rowWords(), gap: 2 }}>
                    <Text variant="label" align="left" numberOfLines={2}>
                        {title}
                    </Text>
                    {share === undefined ? null : <Bar share={share} height={5} />}
                    {hint ? (
                        <Text variant="caption" tone={late ? 'danger' : 'secondary'} align="left" numberOfLines={1}>
                            {hint}
                        </Text>
                    ) : null}
                </View>
                {done ? <Check size={15} color={tokens.accentText} strokeWidth={3} style={{ marginRight: -6 }} /> : null}
                <Text variant="label" align="right" tabular tone={done ? 'accent' : 'primary'}>
                    {end}
                </Text>
            </PressRow>
        </View>
    );
}
