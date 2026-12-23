/**
 * Payment capture's inbox and its history: each payment it noticed (its alerts merged,
 * src/capture/payments.ts), once. Only payments: offers, loans, bills and reminders never show,
 * however many arrive (the screen counts them, that's all).
 *
 * To review: money you sent, to split as an expense or, when it is exactly what you owe someone,
 * to tell them it's paid, or to keep as Personal (only yours: Phase 6 step 3); money from someone
 * who owes you, to open Settle up; or ignore it. Only
 * your choice reaches the server; the alert's text never does (Add and Pay are opened with the
 * amount, a title and the UPI reference only). A few at a time, with the ones older than a week
 * put away in one tap, so a busy month stays short.
 *
 * Decided: what you have dealt with, by day, ten at a time. What you decided is remembered on this
 * phone (AsyncStorage), by the payment's first alert; the alerts themselves go after 14 days.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { ArrowDownLeft, ArrowUpRight } from '~/ui/icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import { inferCategory } from '@/lib/categoryInference';
import { payeeOf } from '@/lib/payments/alert';
import { groupTransfers } from '~/data/ledger';
import { ME, useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { notificationTime } from '~/notifications/text';
import { useLook } from '~/theme/ThemeProvider';
import { GlassButton } from '~/ui/GlassButton';
import { rupees } from '~/ui/money';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';
import { REVIEWED_KEY } from './forget';
import { matchTransfer, type CapturedPayment, type OpenTransfer, type SettleMatch } from './payments';
import { sourceName } from './sources';

const REMEMBERED = 500;
const DAY_MS = 86_400_000;
/** Cards to review shown at first, and how many more each "Show more" brings. */
const FIRST_CARDS = 5;
const MORE_CARDS = 10;
/** Decided payments shown at first, and how many more each "Show more" brings. */
const FIRST_ROWS = 10;
const MORE_ROWS = 20;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The payments you have decided on: null while they load. */
export function useReviewed() {
    const [reviewed, setReviewed] = useState<Set<string> | null>(null);
    useEffect(() => {
        AsyncStorage.getItem(REVIEWED_KEY)
            .then((value) => {
                try {
                    setReviewed(new Set(value ? (JSON.parse(value) as string[]) : []));
                } catch {
                    setReviewed(new Set());
                }
            })
            .catch(() => setReviewed(new Set()));
    }, []);
    const decide = useCallback(
        (ids: readonly string[]) =>
            setReviewed((current) => {
                const next = new Set(current ?? []);
                for (const id of ids) next.add(id);
                AsyncStorage.setItem(REVIEWED_KEY, JSON.stringify([...next].slice(-REMEMBERED))).catch(() => undefined);
                return next;
            }),
        [],
    );
    return { reviewed, decide };
}

/** "Today", "Yesterday", "27 Nov". */
function dayOf(at: number, now: Date): string {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (at >= start) return 'Today';
    if (at >= start - DAY_MS) return 'Yesterday';
    const date = new Date(at);
    return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function ReviewList({ payments, reviewed, decide, now }: { payments: CapturedPayment[]; reviewed: Set<string>; decide: (ids: readonly string[]) => void; now: Date }) {
    const { ledger } = useLedger();
    const [shown, setShown] = useState(FIRST_CARDS);
    const transfers = useMemo<OpenTransfer[]>(() => ledger.groups.flatMap((group) => groupTransfers(ledger, group.id).map((transfer) => ({ ...transfer, groupId: group.id, groupName: group.name }))), [ledger]);
    const waiting = payments.filter((payment) => !reviewed.has(payment.id));
    if (waiting.length === 0) return null;
    const old = waiting.filter((payment) => now.getTime() - payment.at > 7 * DAY_MS);
    const rest = waiting.length - shown;

    const ignoreOld = () =>
        Alert.alert(`Ignore ${old.length === 1 ? 'the payment' : `the ${old.length} payments`} older than a week?`, 'They move to Decided. Nothing is saved anywhere.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Ignore', onPress: () => decide(old.map((payment) => payment.id)) },
        ]);

    return (
        <View style={{ gap: 16, marginTop: 6 }}>
            <View style={{ alignItems: 'center', gap: 2 }}>
                <Text variant="heading" accessibilityRole="header" onLiquid>
                    To review
                </Text>
                <Text variant="caption" tone="secondary" onLiquid numberOfLines={1} style={{ alignSelf: 'stretch' }}>
                    {waiting.length === 1 ? '1 payment' : `${waiting.length} payments`} · only what you choose is saved
                </Text>
            </View>
            {waiting.slice(0, shown).map((payment) => (
                <Card key={payment.id} payment={payment} match={matchTransfer(payment, transfers, ME)} now={now} onDecide={() => decide([payment.id])} />
            ))}
            {rest > 0 || old.length > 1 ? (
                <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {rest > 0 ? (
                        <GlassButton kind="thin" contentStyle={{ height: 44, paddingHorizontal: 18 }} onPress={() => setShown((count) => count + MORE_CARDS)}>
                            <Text variant="caption" weight="bold">
                                Show {Math.min(rest, MORE_CARDS)} more
                            </Text>
                        </GlassButton>
                    ) : null}
                    {old.length > 1 ? (
                        <GlassButton kind="thin" contentStyle={{ height: 44, paddingHorizontal: 18 }} onPress={ignoreOld}>
                            <Text variant="caption" weight="bold">
                                Ignore {old.length} older than a week
                            </Text>
                        </GlassButton>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}

/** The payments you've dealt with, newest first, by day. */
export function DecidedList({ payments, reviewed, now }: { payments: CapturedPayment[]; reviewed: Set<string>; now: Date }) {
    const { tokens } = useLook();
    const [shown, setShown] = useState(FIRST_ROWS);
    const decided = payments.filter((payment) => reviewed.has(payment.id));
    if (decided.length === 0) return null;
    const days: { day: string; payments: CapturedPayment[] }[] = [];
    for (const payment of decided.slice(0, shown)) {
        const day = dayOf(payment.at, now);
        const last = days[days.length - 1];
        if (last?.day === day) last.payments.push(payment);
        else days.push({ day, payments: [payment] });
    }
    const rest = decided.length - shown;

    return (
        <View style={{ gap: 14, marginTop: 6 }}>
            <View style={{ alignItems: 'center', gap: 2 }}>
                <Text variant="heading" accessibilityRole="header" onLiquid>
                    Decided
                </Text>
                <Text variant="caption" tone="secondary" onLiquid numberOfLines={1} style={{ alignSelf: 'stretch' }}>
                    Split, paid or ignored · kept on this phone for 14 days
                </Text>
            </View>
            {days.map(({ day, payments: onDay }) => (
                <View key={day} style={{ gap: 8 }}>
                    <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                        {day}
                    </Text>
                    <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 2 }}>
                        {onDay.map((payment, index) => {
                            const credit = payment.direction === 'credit';
                            const Icon = credit ? ArrowDownLeft : ArrowUpRight;
                            return (
                                <View key={payment.id} style={{ alignItems: 'center', gap: 2, paddingVertical: 12, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' }}>
                                        <Icon size={14} color={credit ? tokens.moneyIn : tokens.moneyOut} strokeWidth={2.6} />
                                        <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
                                            {`${rupees(payment.amount)} ${credit ? 'from' : 'to'} ${payeeOf(payment) || payment.vpa || 'someone'}`}
                                        </Text>
                                    </View>
                                    <Text variant="caption" tone="muted" numberOfLines={1} style={{ alignSelf: 'stretch' }}>
                                        {payment.apps.map(sourceName).join(' + ')} · {notificationTime(new Date(payment.at), now)}
                                    </Text>
                                </View>
                            );
                        })}
                    </GlassSurface>
                </View>
            ))}
            {rest > 0 ? (
                <GlassButton kind="thin" contentStyle={{ height: 44, paddingHorizontal: 20 }} style={{ alignSelf: 'center' }} onPress={() => setShown((count) => count + MORE_ROWS)}>
                    <Text variant="caption" weight="bold">
                        Show {Math.min(rest, MORE_ROWS)} more
                    </Text>
                </GlassButton>
            ) : null}
        </View>
    );
}

function Card({ payment, match, now, onDecide }: { payment: CapturedPayment; match: SettleMatch | null; now: Date; onDecide: () => void }) {
    const { tokens } = useLook();
    const { addPersonal } = useLedger();
    const toast = useToast();
    const credit = payment.direction === 'credit';
    const Icon = credit ? ArrowDownLeft : ArrowUpRight;
    const who = payeeOf(payment) || payment.vpa || 'someone';
    const other = match ? (match.kind === 'paid' ? match.transfer.toName : match.transfer.fromName).split(' ')[0] : '';

    const primary = (): { label: string; run: () => void } => {
        if (match?.kind === 'paid') {
            const { transfer } = match;
            return {
                label: `Tell ${other} it’s paid`,
                run: () => router.push({ pathname: '/pay', params: { group: transfer.groupId, to: transfer.to, amount: String(transfer.amount), paid: '1', reference: payment.reference ?? '' } }),
            };
        }
        if (credit) return { label: 'Open Settle up', run: () => router.push('/settle') };
        return { label: 'Split it', run: () => router.push({ pathname: '/add', params: { amount: String(payment.amount), title: who } }) };
    };
    const action = primary();

    /** Only yours, in one tap: who was paid, the amount, when, and the UPI reference, so it's never added twice. */
    const keepPersonal = () => {
        const title = payeeOf(payment) || 'Payment';
        addPersonal({ title, amount: payment.amount, category: inferCategory(title) ?? 'general', date: new Date(payment.at), reference: payment.reference ?? null });
        onDecide();
        toast(`${rupees(payment.amount)} added to Personal`, 'money');
    };

    return (
        <GlassSurface style={{ alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={15} color={credit ? tokens.moneyIn : tokens.moneyOut} strokeWidth={2.6} />
                </View>
                <Text variant="heading" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {`${rupees(payment.amount)} ${credit ? 'from' : 'to'} ${who}`}
                </Text>
            </View>
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ alignSelf: 'stretch' }}>
                {payment.apps.map(sourceName).join(' + ')} · {notificationTime(new Date(payment.at), now)}
            </Text>
            {match ? (
                <Text variant="caption" tone="accent" style={{ maxWidth: 300 }}>
                    {match.kind === 'paid' ? `Looks like what you owed ${other} in ${match.transfer.groupName}` : `Looks like ${other} paying you back for ${match.transfer.groupName}`}
                </Text>
            ) : null}
            <GlassButton
                kind="accent"
                style={{ alignSelf: 'stretch', marginTop: 8 }}
                contentStyle={{ height: 46, paddingHorizontal: 10 }}
                onPress={() => {
                    onDecide();
                    action.run();
                }}
            >
                <Text variant="label" weight="bold" tone="onAccent" numberOfLines={1}>
                    {action.label}
                </Text>
            </GlassButton>
            <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch' }}>
                {/* Money you sent can be only yours; money that arrived isn't spending. */}
                {credit ? null : (
                    <GlassButton kind="thin" style={{ flex: 1 }} contentStyle={{ height: 46 }} accessibilityLabel="Keep it as a personal expense, only yours" onPress={keepPersonal}>
                        <Text variant="label">👤 Personal</Text>
                    </GlassButton>
                )}
                <GlassButton kind="thin" style={{ flex: 1 }} contentStyle={{ height: 46 }} onPress={onDecide}>
                    <Text variant="label">Ignore</Text>
                </GlassButton>
            </View>
        </GlassSurface>
    );
}
