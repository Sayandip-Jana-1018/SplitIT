'use client';

/**
 * Recurring (docs/mobile/ROADMAP.md, Phase 6 step 4): rent, Wi-Fi and
 * subscriptions, added on their day by themselves. Yours and those in your
 * groups, with when each is next due; a click opens one to change its amount,
 * pause it or delete it. New ones come from Add expense ("Repeat"), or from
 * the suggestions: payments that already look like they come round.
 */
import { useMemo, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { Pause, Play, Plus, Repeat as RepeatIcon, Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { CategoryTile, getCategoryConfig } from '@/components/ui/Icons';
import type { Recurring, RecurringList, RepeatSuggestion } from '@/lib/contract/v1';
import { attemptFor, type SaveAttempt } from '@/lib/idempotency';
import { failureText, getNetworkErrorCopy, NetworkTaggedError } from '@/lib/networkErrors';
import { REPEAT_LABEL, repeatPhrase } from '@/lib/recurring';
import { fetcher, refreshMoneyData } from '@/lib/swr';
import { formatCurrency } from '@/lib/utils';
import styles from './recurring.module.css';
import { webFetch } from '@/lib/webFetch';

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "7 Dec" for an India date ("2026-12-07"). */
const dayOf = (key: string) => DAY.format(new Date(`${key}T00:00:00Z`));
/** Today in India, as the server counts days. */
const todayInIndia = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** Roughly what a repeat costs a month, for the total at the top. */
const perMonth = (rule: Recurring) => (rule.every === 'week' ? (rule.amount * 52) / 12 : rule.every === 'year' ? rule.amount / 12 : rule.amount);

export default function RecurringPage() {
    const router = useRouter();
    const { toast } = useToast();
    const { data, error, isLoading, mutate } = useSWR<RecurringList>('/api/recurring', fetcher, { revalidateOnFocus: true });
    const [editing, setEditing] = useState<Recurring | null>(null);
    const [adding, setAdding] = useState<string | null>(null);
    const rules = useMemo(() => data?.rules ?? [], [data]);
    const suggestions = data?.suggestions ?? [];
    const running = rules.filter((rule) => !rule.paused);
    const monthly = Math.round(running.reduce((sum, rule) => sum + perMonth(rule), 0));
    const today = todayInIndia();

    // The key the last try was sent with (lib/idempotency.ts).
    const takeUpAttempt = useRef<SaveAttempt | null>(null);
    const takeUp = async (suggestion: RepeatSuggestion) => {
        const key = `${suggestion.groupId ?? ''}:${suggestion.title}`;
        setAdding(key);
        const asked = {
            groupId: suggestion.groupId,
            title: suggestion.title,
            amount: suggestion.amount,
            category: suggestion.category,
            every: suggestion.every,
            startsOn: suggestion.nextOn,
        };
        takeUpAttempt.current = attemptFor(takeUpAttempt.current, asked);
        try {
            const res = await webFetch('/api/recurring', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...asked, clientId: takeUpAttempt.current.key }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast(err.error || 'Could not set that up', 'error');
                return;
            }
            toast(`${suggestion.title} repeats ${REPEAT_LABEL[suggestion.every].toLowerCase()} from ${dayOf(suggestion.nextOn)}`, 'success');
            void refreshMoneyData();
        } catch (error) {
            toast(failureText(error), 'error');
        } finally {
            setAdding(null);
        }
    };

    if (isLoading && !data) {
        return (
            <div className={styles.page}>
                <Skeleton variant="rectangular" height={190} radius={28} />
                <Skeleton variant="rectangular" height={220} radius={22} />
            </div>
        );
    }
    if (error && !data) {
        const variant = error instanceof NetworkTaggedError ? error.variant : 'default';
        const copy = getNetworkErrorCopy(variant);
        return <ErrorState variant={variant} title={copy.title} message={copy.message} onRetry={() => mutate()} />;
    }

    const next = running[0];

    return (
        <div className={styles.page}>
            <section className={styles.hero} aria-label="Recurring">
                <span className={styles.heroChip}>
                    <RepeatIcon size={13} aria-hidden="true" /> Recurring · added on their day
                </span>
                <span className={styles.heroLabel}>About a month, all together</span>
                <span className={styles.heroAmount}>{formatCurrency(monthly)}</span>
                <span className={styles.heroNote}>
                    {running.length === 0
                        ? 'Nothing repeating yet'
                        : next
                          ? `Next: ${next.title}, ${next.nextOn <= today ? 'today' : dayOf(next.nextOn)}`
                          : ''}
                </span>
            </section>

            <Button className={styles.add} leftIcon={<Plus size={17} />} onClick={() => router.push('/transactions/new?repeat=month')}>
                Add a repeating expense
            </Button>

            {suggestions.length > 0 && (
                <section className={styles.block} aria-label="Looks like it repeats">
                    <span className={styles.blockHead}>
                        <Sparkles size={13} aria-hidden="true" /> Looks like it repeats
                    </span>
                    <div className={styles.card} data-glass="reg">
                        {suggestions.map((suggestion) => {
                            const key = `${suggestion.groupId ?? ''}:${suggestion.title}`;
                            return (
                                <div key={key} className={styles.row}>
                                    <CategoryTile category={suggestion.category} />
                                    <span className={styles.rowBody}>
                                        <span className={styles.rowTitle}>{suggestion.title}</span>
                                        <span className={styles.rowMeta}>
                                            {REPEAT_LABEL[suggestion.every]} · {suggestion.groupName ?? 'Personal'} · seen {suggestion.seen} times
                                        </span>
                                    </span>
                                    <span className={styles.rowEnd}>
                                        <span className={styles.rowAmount}>{formatCurrency(suggestion.amount)}</span>
                                        <Button size="sm" variant="secondary" loading={adding === key} onClick={() => void takeUp(suggestion)}>
                                            Repeat it
                                        </Button>
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {rules.length === 0 ? (
                <EmptyState
                    icon={<RepeatIcon size={26} />}
                    title="Nothing repeating yet"
                    description="Rent, Wi-Fi, a subscription: add it once with Repeat set to Monthly, and SplitIT adds it again on its day, shared the same way."
                />
            ) : (
                <section className={styles.block} aria-label="Your repeats">
                    <span className={styles.blockHead}>Repeating</span>
                    <div className={styles.card} data-glass="reg">
                        {rules.map((rule) => (
                            <button
                                key={rule.id}
                                type="button"
                                className={styles.row}
                                onClick={() => setEditing(rule)}
                                aria-label={`${rule.title}, ${formatCurrency(rule.amount)} ${REPEAT_LABEL[rule.every].toLowerCase()}. ${rule.canChange ? 'Change, pause or delete' : 'Details'}`}
                            >
                                <CategoryTile category={rule.category} />
                                <span className={styles.rowBody}>
                                    <span className={styles.rowTitle}>{rule.title}</span>
                                    <span className={styles.rowMeta}>
                                        {rule.groupName ?? 'Personal'} · {rule.paused ? 'Paused' : `next ${rule.nextOn <= today ? 'today' : dayOf(rule.nextOn)}`}
                                    </span>
                                    {rule.pausedReason && <span className={styles.rowWarn}>{rule.pausedReason}</span>}
                                </span>
                                <span className={styles.rowEnd}>
                                    <span className={styles.rowAmount}>{formatCurrency(rule.amount)}</span>
                                    <span className={styles.rowEvery}>{REPEAT_LABEL[rule.every]}</span>
                                </span>
                            </button>
                        ))}
                    </div>
                </section>
            )}

            {editing && (
                <RuleSheet
                    key={editing.id}
                    rule={editing}
                    onClose={() => setEditing(null)}
                    onDone={() => {
                        setEditing(null);
                        void refreshMoneyData();
                    }}
                />
            )}
        </div>
    );
}

/** One repeat: when it comes round and who set it up; its amount and name to change, pause, or delete. */
function RuleSheet({ rule, onClose, onDone }: { rule: Recurring; onClose: () => void; onDone: () => void }) {
    const { toast } = useToast();
    const [title, setTitle] = useState(rule.title);
    const [rupees, setRupees] = useState(String(rule.amount / 100));
    const [busy, setBusy] = useState(false);
    const [confirming, setConfirming] = useState(false);

    const send = async (body: object, done: string) => {
        setBusy(true);
        try {
            const res = await webFetch(`/api/recurring/${rule.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast(err.error || 'Could not save that change', 'error');
                return;
            }
            toast(done, 'success');
            onDone();
        } catch (error) {
            toast(failureText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const save = () => {
        const amount = Math.round(Number.parseFloat(rupees) * 100);
        if (!title.trim() || !Number.isFinite(amount) || amount <= 0) {
            toast('Give it a name and an amount above zero', 'error');
            return;
        }
        void send({ title: title.trim(), amount }, 'Saved. The next one uses it');
    };

    const remove = async () => {
        if (!confirming) {
            setConfirming(true);
            return;
        }
        setBusy(true);
        try {
            const res = await webFetch(`/api/recurring/${rule.id}`, { method: 'DELETE' });
            if (!res.ok && res.status !== 404) {
                toast('Could not delete it', 'error');
                return;
            }
            toast('It won’t repeat any more. What it added stays', 'info');
            onDone();
        } catch (error) {
            toast(failureText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const where = rule.groupName ? `In ${rule.groupName}, added by ${rule.createdBy.name ?? 'its creator'}` : 'Personal, only you see it';
    const description = `${REPEAT_LABEL[rule.every]}, ${repeatPhrase(rule.startsOn, rule.every)}. ${where}.`;

    return (
        <Modal isOpen onClose={onClose} title={rule.title} description={description} size="small">
            <div className={styles.form}>
                <div className={styles.facts}>
                    <span>{getCategoryConfig(rule.category).label}</span>
                    <span>{rule.count === 0 ? 'Not added yet' : `Added ${rule.count} ${rule.count === 1 ? 'time' : 'times'}`}</span>
                    <span>{rule.paused ? 'Paused' : `Next: ${dayOf(rule.nextOn)}`}</span>
                </div>
                {rule.pausedReason && <p className={styles.warn}>{rule.pausedReason}</p>}
                {rule.canChange ? (
                    <>
                        <label className={styles.field}>
                            What it is
                            <input className={styles.input} value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} />
                        </label>
                        <label className={styles.field}>
                            Amount each time (₹)
                            <input className={styles.input} type="number" inputMode="decimal" min="0" step="0.01" value={rupees} onChange={(event) => setRupees(event.target.value)} />
                        </label>
                        {rule.groupId && <p className={styles.hint}>A new amount keeps everyone’s share in proportion.</p>}
                        <Button
                            variant="secondary"
                            leftIcon={rule.paused ? <Play size={16} /> : <Pause size={16} />}
                            disabled={busy}
                            onClick={() => void send({ paused: !rule.paused }, rule.paused ? 'Resumed' : 'Paused. Nothing is added until you resume it')}
                        >
                            {rule.paused ? (rule.pausedReason && rule.groupId ? 'Resume, shared equally' : 'Resume') : 'Pause'}
                        </Button>
                        <div className={styles.actions}>
                            <Button variant="danger" onClick={() => void remove()} disabled={busy}>
                                {confirming ? 'Delete it' : 'Delete'}
                            </Button>
                            <Button onClick={save} loading={busy}>
                                Save
                            </Button>
                        </div>
                    </>
                ) : (
                    <p className={styles.hint}>Only {rule.createdBy.name ?? 'whoever set it up'} or the group’s owner can change it.</p>
                )}
            </div>
        </Modal>
    );
}
