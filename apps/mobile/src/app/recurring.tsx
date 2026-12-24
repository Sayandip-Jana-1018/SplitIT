/**
 * Recurring (docs/mobile/ROADMAP.md, Phase 6 step 4): rent, Wi-Fi and subscriptions, added on their
 * day by the server, as the one who set them up paid and split them. What they come to a month at
 * the top, then ones your spending suggests (the same amount, a week, a month or a year apart),
 * then every repeat: yours, personal ones, and those in your groups.
 *
 * A tap opens one: its facts, and, if you set it up or own its group, a new name or amount, pause or
 * resume, and delete. One the server paused by itself (someone in it left the group) says why, and
 * resumes shared equally among who's in the group now.
 *
 * Online only, like Contacts: a repeat lives on the server, which adds them even with the phone off.
 * New ones start from Add expense's Repeat, or here from a suggestion.
 */
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { Plus, Repeat as RepeatIcon } from '~/ui/icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import type { Recurring as Rule, RecurringList, RepeatSuggestion } from '@/lib/contract/v1';
import { attemptFor, type SaveAttempt } from '@/lib/idempotency';
import { REPEAT_LABEL, repeatPhrase } from '@/lib/recurring';
import { api } from '~/api';
import { authErrorMessage, useAuth } from '~/auth/AuthProvider';
import { useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { rowWords, rowWraps } from '~/theme/type';
import { Appear } from '~/ui/Appear';
import { categoryLabel } from '~/ui/category';
import { EmptyState } from '~/ui/EmptyState';
import { Field } from '~/ui/Field';
import { GlassButton } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { rupees } from '~/ui/money';
import { RollingAmount } from '~/ui/RollingAmount';
import { Screen } from '~/ui/Screen';
import { Sheet } from '~/ui/Sheet';
import { Skeleton } from '~/ui/Skeleton';
import { Text } from '~/ui/Text';
import { CategoryTile } from '~/ui/Tile';
import { useToast } from '~/ui/Toast';

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "7 Dec" for an India date ("2026-12-07"). */
const dayOf = (key: string) => DAY.format(new Date(`${key}T00:00:00Z`));
/** Today in India, as the server counts days. */
const todayInIndia = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
/** Roughly what a repeat costs a month, for the total at the top (the website counts the same). */
const perMonth = (rule: Rule) => (rule.every === 'week' ? (rule.amount * 52) / 12 : rule.every === 'year' ? rule.amount / 12 : rule.amount);
const where = (groupName: string | null) => groupName ?? 'Personal';
const SHORT: Record<Rule['every'], string> = { week: 'Weekly', month: 'Monthly', year: 'Yearly' };

/** Typed rupees ("1,299.50") as paise; 0 when it isn't an amount. */
function paiseOf(text: string): number {
    const clean = text.replace(/[,\s₹]/g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(clean)) return 0;
    return Math.round(Number(clean) * 100);
}

export default function RecurringScreen() {
    const { tokens } = useLook();
    const auth = useAuth();
    const toast = useToast();
    const { refresh } = useLedger();
    const [data, setData] = useState<RecurringList | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [open, setOpen] = useState<Rule | null>(null);
    const [taking, setTaking] = useState<string | null>(null);

    const load = useCallback(async () => {
        setFailed(null);
        try {
            setData(await api.recurring());
        } catch (error) {
            setFailed(authErrorMessage(error));
        }
    }, []);

    useEffect(() => {
        if (auth.status !== 'signed_in') return;
        let live = true;
        api.recurring()
            .then((list) => live && setData(list))
            .catch((error: unknown) => live && setFailed(authErrorMessage(error)));
        return () => {
            live = false;
        };
    }, [auth.status]);

    /** One changed on the server: shown at once, and your groups brought up to date for what it added. */
    const changed = (rule: Rule) => {
        setData((current) => (current ? { ...current, rules: current.rules.some((other) => other.id === rule.id) ? current.rules.map((other) => (other.id === rule.id ? rule : other)) : [...current.rules, rule] } : current));
        void refresh();
    };

    // The key the last try was sent with: pressed again after a lost answer, no second repeat.
    const attempt = useRef<SaveAttempt | null>(null);
    const takeUp = async (suggestion: RepeatSuggestion) => {
        const key = `${suggestion.groupId ?? ''}:${suggestion.title}`;
        setTaking(key);
        try {
            const asked = {
                groupId: suggestion.groupId,
                title: suggestion.title,
                amount: suggestion.amount,
                category: suggestion.category,
                every: suggestion.every,
                startsOn: suggestion.nextOn,
            };
            attempt.current = attemptFor(attempt.current, asked, Crypto.randomUUID);
            const { rule } = await api.startRecurring({ ...asked, clientId: attempt.current.key });
            setData((current) => (current ? { rules: [...current.rules, rule], suggestions: current.suggestions.filter((other) => other !== suggestion) } : current));
            void refresh();
            toast(`${rule.title} repeats ${REPEAT_LABEL[rule.every].toLowerCase()}`);
        } catch (error) {
            toast(authErrorMessage(error), 'info');
        } finally {
            setTaking(null);
        }
    };

    if (auth.status !== 'signed_in') {
        return (
            <Screen tabBar={false}>
                <Header title="Recurring" />
                <EmptyState emoji="🔁" title="Sign in to repeat expenses" hint="Rent, Wi-Fi and subscriptions are added for you on their day, even with the phone off. Sign in to set one up." />
            </Screen>
        );
    }

    const today = todayInIndia();
    const rules = data?.rules ?? [];
    const running = rules.filter((rule) => !rule.paused);
    const monthly = Math.round(running.reduce((sum, rule) => sum + perMonth(rule), 0));
    const next = [...running].sort((a, b) => a.nextOn.localeCompare(b.nextOn))[0];

    return (
        <Screen tabBar={false} onRefresh={load}>
            <Header title="Recurring" eyebrow="Added on their day" />

            {failed ? (
                <View style={{ gap: 12 }}>
                    <EmptyState emoji="📡" title="Couldn’t load your repeats" hint={failed} />
                    <GlassButton kind="thin" style={{ alignSelf: 'center' }} contentStyle={{ height: 46, paddingHorizontal: 26 }} onPress={() => void load()}>
                        <Text variant="label">Try again</Text>
                    </GlassButton>
                </View>
            ) : data === null ? (
                <View style={{ gap: 10 }}>
                    <Skeleton height={120} radius={28} />
                    <Skeleton height={72} radius={22} />
                    <Skeleton height={72} radius={22} />
                </View>
            ) : (
                <>
                    <GlassSurface kind="thick" style={{ paddingVertical: 20, gap: 6 }}>
                        <Text variant="eyebrow" tone="secondary">
                            About a month
                        </Text>
                        <RollingAmount paise={monthly} variant="display" weight="semibold" />
                        <Text variant="caption" tone="secondary">
                            {next ? `Next: ${next.title}, ${next.nextOn <= today ? 'today' : dayOf(next.nextOn)}` : running.length === 0 && rules.length > 0 ? 'All paused' : 'Nothing repeating yet'}
                        </Text>
                    </GlassSurface>

                    <GlassButton kind="accent" contentStyle={{ height: 52, flexDirection: 'row', gap: 8 }} accessibilityLabel="Add a repeating expense" onPress={() => router.push('/add?repeat=month')}>
                        <Plus size={18} color={tokens.onAccent} strokeWidth={2.6} />
                        <Text variant="label" weight="bold" tone="onAccent">
                            Add a repeating expense
                        </Text>
                    </GlassButton>

                    {data.suggestions.length > 0 ? (
                        <Appear style={{ gap: 10 }}>
                            <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                                Looks like it repeats
                            </Text>
                            <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 2 }}>
                                {data.suggestions.map((suggestion, index) => {
                                    const key = `${suggestion.groupId ?? ''}:${suggestion.title}`;
                                    return (
                                        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border, ...rowWraps() }}>
                                            <CategoryTile category={suggestion.category} />
                                            <View style={{ ...rowWords(), gap: 2 }}>
                                                <Text variant="label" align="left" numberOfLines={1}>
                                                    {suggestion.title} · {rupees(suggestion.amount)}
                                                </Text>
                                                <Text variant="caption" tone="secondary" align="left" numberOfLines={2}>
                                                    {where(suggestion.groupName)} · seen {suggestion.seen} times · next {dayOf(suggestion.nextOn)}
                                                </Text>
                                            </View>
                                            <GlassButton kind="thin" disabled={taking !== null} contentStyle={{ height: 34, paddingHorizontal: 14 }} accessibilityLabel={`Repeat ${suggestion.title} ${REPEAT_LABEL[suggestion.every].toLowerCase()}`} onPress={() => void takeUp(suggestion)}>
                                                <Text variant="caption" weight="bold" tone="accent">
                                                    {taking === key ? 'Adding…' : SHORT[suggestion.every]}
                                                </Text>
                                            </GlassButton>
                                        </View>
                                    );
                                })}
                            </GlassSurface>
                        </Appear>
                    ) : null}

                    {rules.length === 0 ? (
                        <EmptyState emoji="🔁" title="Nothing repeating yet" hint="Rent, Wi-Fi, a subscription: on a new expense, choose Repeat, and it's added again on its day, paid and split the same way." />
                    ) : (
                        <Appear delay={60} style={{ gap: 10 }}>
                            <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                                {rules.length === 1 ? '1 repeat' : `${rules.length} repeats`}
                            </Text>
                            <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 2 }}>
                                {rules.map((rule, index) => (
                                    <Pressable
                                        key={rule.id}
                                        accessibilityRole="button"
                                        accessibilityLabel={`${rule.title}, ${rupees(rule.amount)} ${REPEAT_LABEL[rule.every].toLowerCase()}. ${rule.paused ? 'Paused' : `Next ${dayOf(rule.nextOn)}`}`}
                                        onPress={() => setOpen(rule)}
                                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 14, backgroundColor: pressed ? tokens.chip : 'transparent', borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border, ...rowWraps(), opacity: rule.paused ? 0.72 : 1 })}
                                    >
                                        <CategoryTile category={rule.category} />
                                        <View style={{ ...rowWords(), gap: 2 }}>
                                            <Text variant="label" align="left" numberOfLines={1}>
                                                {rule.title}
                                            </Text>
                                            <Text variant="caption" tone={rule.pausedReason ? 'danger' : 'secondary'} align="left" numberOfLines={1}>
                                                {where(rule.groupName)} · {rule.pausedReason ? 'Paused: needs you' : rule.paused ? 'Paused' : `Next ${rule.nextOn <= today ? 'today' : dayOf(rule.nextOn)}`}
                                            </Text>
                                        </View>
                                        <View style={{ alignItems: 'flex-end' }}>
                                            <Text variant="label" align="right" tabular>
                                                {rupees(rule.amount)}
                                            </Text>
                                            <Text variant="caption" tone="muted" align="right">
                                                {SHORT[rule.every]}
                                            </Text>
                                        </View>
                                    </Pressable>
                                ))}
                            </GlassSurface>
                        </Appear>
                    )}
                </>
            )}

            <RuleSheet
                rule={open}
                onClose={() => setOpen(null)}
                onChanged={(rule) => {
                    changed(rule);
                    setOpen(rule);
                }}
                onDeleted={(id) => {
                    setData((current) => (current ? { ...current, rules: current.rules.filter((rule) => rule.id !== id) } : current));
                    setOpen(null);
                }}
            />
        </Screen>
    );
}

/** One repeat: its facts, and changing, pausing or deleting it for whoever may. */
function RuleSheet({ rule, onClose, onChanged, onDeleted }: { rule: Rule | null; onClose: () => void; onChanged: (rule: Rule) => void; onDeleted: (id: string) => void }) {
    const { tokens } = useLook();
    const toast = useToast();
    const [title, setTitle] = useState('');
    const [amount, setAmount] = useState('');
    const [busy, setBusy] = useState(false);
    const [shown, setShown] = useState<string | null>(null);
    // A different one opened: its own name and amount in the fields.
    if (rule && rule.id !== shown) {
        setShown(rule.id);
        setTitle(rule.title);
        setAmount(String(rule.amount / 100));
    }
    // The last one stays drawn while the sheet slides away.
    const [last, setLast] = useState<Rule | null>(rule);
    if (rule && rule !== last) setLast(rule);
    const showing = rule ?? last;

    const edit = async (change: Parameters<typeof api.editRecurring>[1], said: string) => {
        if (!showing) return;
        setBusy(true);
        try {
            const { rule: after } = await api.editRecurring(showing.id, change);
            onChanged(after);
            toast(said);
        } catch (error) {
            toast(authErrorMessage(error), 'info');
        } finally {
            setBusy(false);
        }
    };

    const remove = () => {
        if (!showing) return;
        Alert.alert(`Stop ${showing.title}?`, 'It won’t be added again. What it already added stays.', [
            { text: 'Keep it', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    setBusy(true);
                    api.deleteRecurring(showing.id)
                        .then(() => {
                            onDeleted(showing.id);
                            toast('Deleted. It won’t be added again');
                        })
                        .catch((error: unknown) => toast(authErrorMessage(error), 'info'))
                        .finally(() => setBusy(false));
                },
            },
        ]);
    };

    if (!showing) return null;
    const paise = paiseOf(amount);
    const newTitle = title.trim();
    const edited = (newTitle && newTitle !== showing.title) || (paise > 0 && paise !== showing.amount);
    const facts = [
        `${rupees(showing.amount)} ${REPEAT_LABEL[showing.every].toLowerCase()}, ${repeatPhrase(showing.startsOn, showing.every)}`,
        `${where(showing.groupName)} · ${categoryLabel(showing.category)}`,
        showing.groupId ? `Added as paid by ${showing.createdBy.name ?? 'whoever set it up'}` : 'Only you see it',
        showing.count === 0 ? `First on ${dayOf(showing.startsOn)}` : `Added ${showing.count === 1 ? 'once' : `${showing.count} times`} since ${dayOf(showing.startsOn)}`,
        showing.paused ? 'Paused' : `Next on ${dayOf(showing.nextOn)}`,
    ];

    return (
        <Sheet open={rule !== null} onClose={onClose} title={showing.title} hint={facts.join('\n')}>
            {showing.pausedReason ? (
                <GlassSurface kind="thin" radius={20} style={{ paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    <RepeatIcon size={18} color={tokens.danger} strokeWidth={2.4} />
                    <Text variant="caption" tone="danger" align="left" style={{ flex: 1 }}>
                        {showing.pausedReason}
                    </Text>
                </GlassSurface>
            ) : null}

            {showing.canChange ? (
                <>
                    <Field label="Name" value={title} onChangeText={setTitle} maxLength={100} returnKeyType="done" />
                    <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" returnKeyType="done" />
                    {showing.groupId ? (
                        <Text variant="caption" tone="secondary" style={{ maxWidth: 300, alignSelf: 'center' }}>
                            A new amount keeps everyone’s share in proportion.
                        </Text>
                    ) : null}
                    {edited ? (
                        <GlassButton kind="accent" disabled={busy} contentStyle={{ height: 54 }} onPress={() => void edit({ ...(newTitle && newTitle !== showing.title ? { title: newTitle } : {}), ...(paise > 0 && paise !== showing.amount ? { amount: paise } : {}) }, 'Saved')}>
                            <Text variant="heading" tone="onAccent">
                                Save changes
                            </Text>
                        </GlassButton>
                    ) : null}
                    <GlassButton
                        kind={edited ? 'thin' : 'accent'}
                        disabled={busy}
                        contentStyle={{ height: 54 }}
                        onPress={() => void edit({ paused: !showing.paused }, showing.paused ? (showing.pausedReason ? 'Resumed, shared equally' : 'Resumed') : 'Paused')}
                    >
                        <Text variant="heading" tone={edited ? 'primary' : 'onAccent'}>
                            {showing.paused ? (showing.pausedReason && showing.groupId ? 'Resume, shared equally' : 'Resume') : 'Pause'}
                        </Text>
                    </GlassButton>
                    <GlassButton kind="thin" disabled={busy} contentStyle={{ height: 50 }} onPress={remove} accessibilityLabel="Delete this repeat">
                        <Text variant="label" weight="bold" tone="danger">
                            Delete
                        </Text>
                    </GlassButton>
                </>
            ) : (
                <Text variant="caption" tone="secondary" style={{ maxWidth: 300, alignSelf: 'center' }}>
                    {showing.createdBy.name ?? 'Whoever set it up'} or the group’s owner can change, pause or stop it.
                </Text>
            )}
        </Sheet>
    );
}
