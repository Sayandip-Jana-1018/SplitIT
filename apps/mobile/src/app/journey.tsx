/**
 * Balance Journey: how your balance got to where it is, one expense or payment at a time. The
 * line draws itself in; tap anywhere on it to see which expense moved it, the sum behind it, and
 * where it left you. Across every group, or one group with ?group=.
 *
 * It opens on "Since square": the steps since your balance was last back to zero (square now, the
 * stretch that ended in squaring up), so the line starts at zero and every step on it adds up to
 * where you stand. All time and the last 30 or 7 days are a tap away, as on the website, and the
 * steps underneath can be only expenses or only payments. The line is the money-in colour while
 * you are owed and the money-out colour while you owe, with the zero line marked "All square".
 */
import { Canvas, Circle, DashPathEffect, Group, Path, Skia } from '@shopify/react-native-skia';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { balanceWords, expenseSum, nearestPoint, plotJourney, sinceSquareStart } from '@shared/journey';
import { activity, type ActivityItem } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { rowWords, rowWraps } from '~/theme/type';
import { categoryEmoji } from '~/ui/category';
import { EmptyState } from '~/ui/EmptyState';
import { tap } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { rupees } from '~/ui/money';
import { RollingAmount } from '~/ui/RollingAmount';
import { Screen } from '~/ui/Screen';
import { Segmented } from '~/ui/Segmented';
import { Text } from '~/ui/Text';
import { CategoryTile } from '~/ui/Tile';
import { dayHeading, when } from '~/ui/time';

interface Step extends ActivityItem {
    /** What it did to your balance: an expense you paid for raises it, a payment you received lowers it. */
    delta: number;
    /** Your balance just after it. */
    after: number;
}

type Period = 'square' | 'all' | '30d' | '7d';
type Kind = 'all' | 'expense' | 'settlement';
const DAYS: Record<Period, number> = { square: 0, all: 0, '30d': 30, '7d': 7 };
const BEGAN: Record<Period, string> = { square: 'Last square', all: 'Where it started', '30d': '30 days ago', '7d': '7 days ago' };

const CHART_H = 210;
const PAD_X = 14;
const PAD_Y = 18;

/** The arithmetic behind a step, as one line: "Ravi paid ₹1,200.00 · your share ₹300.00", "₹500.00 · Settled by UPI". */
const sumOf = (step: Step) =>
    step.kind === 'expense' ? expenseSum({ total: step.amount, paid: step.paid, share: step.share, payers: step.payers }, (paise) => rupees(paise)) : `${rupees(step.amount)} · ${step.note}`;

export default function Journey() {
    const params = useLocalSearchParams<{ group?: string }>();
    const { tokens, calm } = useLook();
    const { ledger } = useLedger();
    const group = ledger.groups.find((candidate) => candidate.id === params.group);
    const [width, setWidth] = useState(0);
    const [period, setPeriod] = useState<Period>('square');
    // When the chosen period began, worked out as it is chosen.
    const [since, setSince] = useState(0);
    const [kind, setKind] = useState<Kind>('all');

    const allSteps = useMemo(
        () =>
            activity(ledger, group?.id)
                .slice()
                .reverse()
                .reduce<Step[]>((list, item) => {
                    const delta = item.kind === 'expense' ? item.yours : -item.yours;
                    if (delta !== 0) list.push({ ...item, delta, after: (list.at(-1)?.after ?? 0) + delta });
                    return list;
                }, []),
        [ledger, group],
    );
    const now = allSteps.at(-1)?.after ?? 0;
    // The period's steps, and the balance just before the first of them.
    const { steps, start } = useMemo(() => {
        if (period === 'all') return { steps: allSteps, start: 0 };
        if (period === 'square') return { steps: allSteps.slice(sinceSquareStart(allSteps.map((step) => step.after))), start: 0 };
        const first = allSteps.findIndex((entry) => entry.at.getTime() >= since);
        if (first === -1) return { steps: [], start: now };
        return { steps: allSteps.slice(first), start: first === 0 ? 0 : allSteps[first - 1].after };
    }, [allSteps, period, since, now]);
    const listed = kind === 'all' ? steps : steps.filter((entry) => entry.kind === kind);
    const [selected, setSelected] = useState<number | null>(null);
    const chosen = selected === null ? steps.length : Math.min(selected, steps.length);

    // The points: where it started, then the balance after each step; the line, and the area between it and zero.
    const chart = useMemo(() => {
        const { points, zeroY } = plotJourney([start, ...steps.map((step) => step.after)], { width, height: CHART_H, padX: PAD_X, padY: PAD_Y });
        const curve = (builder: ReturnType<typeof Skia.PathBuilder.Make>) => {
            points.forEach((point, index) => {
                if (index === 0) {
                    builder.moveTo(point.x, point.y);
                    return;
                }
                const before = points[index - 1];
                const middle = (before.x + point.x) / 2;
                builder.cubicTo(middle, before.y, middle, point.y, point.x, point.y);
            });
            return builder;
        };
        const line = curve(Skia.PathBuilder.Make()).detach();
        const area = curve(Skia.PathBuilder.Make()).lineTo(points.at(-1)!.x, zeroY).lineTo(points[0].x, zeroY).close().detach();
        const zero = Skia.PathBuilder.Make().moveTo(PAD_X, zeroY).lineTo(width - PAD_X, zeroY).detach();
        // Above zero you are owed, below it you owe: each half keeps to its own colour.
        const above = Skia.XYWHRect(0, 0, width, zeroY);
        const below = Skia.XYWHRect(0, zeroY, width, CHART_H - zeroY);
        return { points, zeroY, line, area, zero, above, below };
    }, [steps, start, width]);

    const progress = useSharedValue(calm ? 1 : 0);
    useEffect(() => {
        if (width === 0) return;
        progress.set(0);
        progress.set(calm ? 1 : withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) }));
    }, [calm, progress, width, steps.length]);
    const fill = useDerivedValue(() => progress.value);

    const choose = (x: number) => {
        const index = nearestPoint(chart.points, x);
        if (chart.points.length < 2 || index < 0) return;
        tap();
        setSelected(index);
    };

    const step = chosen > 0 ? steps[chosen - 1] : null;
    const point = chart.points[chosen];
    const pointBalance = step ? step.after : start;
    const groupName = (id: string) => ledger.groups.find((candidate) => candidate.id === id)?.name ?? '';
    const money = (paise: number) => rupees(paise);

    return (
        <Screen tabBar={false}>
            <Header title="Balance Journey" eyebrow={group ? `${group.emoji} ${group.name}` : 'All your groups'} />

            <View style={{ alignItems: 'center', gap: 2 }}>
                <Text variant="eyebrow" tone="secondary" onLiquid>
                    {now === 0 ? 'All square now' : now > 0 ? 'You are owed now' : 'You owe now'}
                </Text>
                <RollingAmount paise={now} sign variant="display" weight="semibold" onLiquid />
            </View>

            {allSteps.length > 0 ? (
                <Segmented
                    compact
                    options={[
                        { id: 'square', label: 'Since square' },
                        { id: 'all', label: 'All time' },
                        { id: '30d', label: '30 days' },
                        { id: '7d', label: '7 days' },
                    ]}
                    value={period}
                    onChange={(next) => {
                        setPeriod(next);
                        setSince(Date.now() - DAYS[next] * 86_400_000);
                        setSelected(null);
                    }}
                />
            ) : null}

            {allSteps.length === 0 ? (
                <EmptyState emoji="🧭" title="Your journey starts here" hint="Add an expense or a payment, and every one of them moves this line." />
            ) : steps.length === 0 ? (
                <EmptyState emoji="🌙" title={`Nothing in the last ${DAYS[period]} days`} hint={`No expense or payment moved your balance in that time. ${balanceWords(start, money)}.`} />
            ) : (
                <>
                    <GlassSurface style={{ paddingTop: 14, paddingBottom: 10, paddingHorizontal: 6, gap: 6 }}>
                        <View style={{ minHeight: 58, paddingHorizontal: 10, gap: 2 }} accessibilityLiveRegion="polite">
                            <Text variant="label" numberOfLines={1}>
                                {step ? `${categoryEmoji(step.category)} ${step.title}` : BEGAN[period]}
                            </Text>
                            <Text variant="caption" tone="secondary" numberOfLines={1}>
                                {step ? sumOf(step) : steps[0] ? `Before ${dayHeading(steps[0].at)}` : ''}
                            </Text>
                            <Text variant="caption" tone={pointBalance < 0 ? 'out' : 'in'} weight="bold" tabular numberOfLines={1}>
                                {step ? `${rupees(step.delta, { sign: true })} → ${balanceWords(step.after, money)}` : balanceWords(start, money)}
                            </Text>
                        </View>
                        <View
                            style={{ height: CHART_H }}
                            onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
                            onTouchEnd={(event) => choose(event.nativeEvent.locationX)}
                            accessible
                            accessibilityRole="adjustable"
                            accessibilityLabel="Your balance over time"
                            accessibilityValue={{ text: step ? `${step.title}, ${balanceWords(step.after, money)}` : `${BEGAN[period]}, ${balanceWords(start, money)}` }}
                            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                            onAccessibilityAction={(event) => setSelected(Math.max(0, Math.min(steps.length, chosen + (event.nativeEvent.actionName === 'increment' ? 1 : -1))))}
                        >
                            {width > 0 ? (
                                <Canvas style={{ width, height: CHART_H }}>
                                    <Path path={chart.zero} style="stroke" strokeWidth={1} color={tokens.borderStrong}>
                                        <DashPathEffect intervals={[4, 6]} />
                                    </Path>
                                    <Group opacity={fill}>
                                        <Group clip={chart.above}>
                                            <Path path={chart.area} color={tokens.moneyIn} opacity={0.22} />
                                        </Group>
                                        <Group clip={chart.below}>
                                            <Path path={chart.area} color={tokens.moneyOut} opacity={0.16} />
                                        </Group>
                                    </Group>
                                    <Group clip={chart.above}>
                                        <Path path={chart.line} style="stroke" strokeWidth={3} strokeCap="round" strokeJoin="round" color={tokens.moneyIn} start={0} end={progress} />
                                    </Group>
                                    <Group clip={chart.below}>
                                        <Path path={chart.line} style="stroke" strokeWidth={3} strokeCap="round" strokeJoin="round" color={tokens.moneyOut} start={0} end={progress} />
                                    </Group>
                                    <Group opacity={fill}>
                                        {chart.points.map((dot, index) => (
                                            <Circle key={index} cx={dot.x} cy={dot.y} r={3} color={tokens.fg} opacity={0.7} />
                                        ))}
                                        {point ? (
                                            <>
                                                <Circle cx={point.x} cy={point.y} r={13} color={pointBalance < 0 ? tokens.moneyOut : tokens.moneyIn} opacity={0.25} />
                                                <Circle cx={point.x} cy={point.y} r={6.5} color={pointBalance < 0 ? tokens.moneyOut : tokens.moneyIn} />
                                                <Circle cx={point.x} cy={point.y} r={2.5} color={tokens.fg} />
                                            </>
                                        ) : null}
                                    </Group>
                                </Canvas>
                            ) : null}
                            {width > 0 ? (
                                <View pointerEvents="none" style={{ position: 'absolute', right: PAD_X, top: Math.max(0, Math.min(CHART_H - 16, chart.zeroY - 17)) }}>
                                    <Text variant="caption" tone="muted" weight="bold">
                                        All square
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: PAD_X - 4 }}>
                            <Text variant="caption" tone="muted" align="left">
                                {dayHeading(steps[0].at)}
                            </Text>
                            <Text variant="caption" tone="muted" align="right">
                                {dayHeading(steps.at(-1)!.at)}
                            </Text>
                        </View>
                    </GlassSurface>

                    <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                        Every step, newest first
                    </Text>
                    <Segmented
                        compact
                        options={[
                            { id: 'all', label: 'All' },
                            { id: 'expense', label: 'Expenses' },
                            { id: 'settlement', label: 'Payments' },
                        ]}
                        value={kind}
                        onChange={setKind}
                    />
                    {listed.length === 0 ? (
                        <EmptyState emoji="🧾" title={kind === 'expense' ? 'No expenses in this time' : 'No payments in this time'} hint="Try All, or a longer time." />
                    ) : null}
                    <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 4, display: listed.length === 0 ? 'none' : 'flex' }}>
                        {listed
                            .slice()
                            .reverse()
                            .map((entry, index) => (
                                <View key={entry.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border, ...rowWraps() }}>
                                    <CategoryTile category={entry.category} size={38} />
                                    <View style={{ ...rowWords(), gap: 2 }}>
                                        <Text variant="label" align="left" numberOfLines={1}>
                                            {entry.title}
                                        </Text>
                                        <Text variant="caption" tone="secondary" align="left" numberOfLines={2}>
                                            {sumOf(entry)}
                                        </Text>
                                        <Text variant="caption" tone="muted" align="left" numberOfLines={1}>
                                            {group ? when(entry.at) : `${groupName(entry.groupId)} · ${when(entry.at)}`}
                                        </Text>
                                    </View>
                                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                        <Text variant="label" tabular tone={entry.delta > 0 ? 'in' : 'out'}>
                                            {rupees(entry.delta, { sign: true })}
                                        </Text>
                                        <Text variant="caption" tone="muted" tabular align="right" numberOfLines={1} style={{ alignSelf: 'stretch', minWidth: 80 }}>
                                            then {rupees(entry.after, { sign: true })}
                                        </Text>
                                    </View>
                                </View>
                            ))}
                    </GlassSurface>
                </>
            )}
        </Screen>
    );
}
