'use client';

/**
 * Personal (docs/mobile/ROADMAP.md, Phase 6 step 3): money that's only yours, apart from every group
 * and balance, seen by no one else, the same list the phone shows. This month's total, then each
 * month, newest first; a click opens one to change or delete it. New ones come from Add expense,
 * with Personal chosen as the group.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { Plus, Repeat, User } from 'lucide-react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { CategoryTile, getCategoryConfig } from '@/components/ui/Icons';
import type { PersonalExpense } from '@/lib/contract/v1';
import { failureText, getNetworkErrorCopy, NetworkTaggedError } from '@/lib/networkErrors';
import { fetcher, refreshMoneyData } from '@/lib/swr';
import { CATEGORIES, formatCurrency } from '@/lib/utils';
import styles from './personal.module.css';
import { webFetch } from '@/lib/webFetch';

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
/** "2026-12-01" for a date field, in your own time zone. */
const dateField = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function PersonalPage() {
    const router = useRouter();
    const { data, error, isLoading, mutate } = useSWR<{ expenses: PersonalExpense[] }>('/api/personal', fetcher, { revalidateOnFocus: true });
    const [editing, setEditing] = useState<PersonalExpense | null>(null);
    const expenses = useMemo(() => data?.expenses ?? [], [data]);

    const months = useMemo(() => {
        const byMonth = new Map<string, { label: string; total: number; items: PersonalExpense[] }>();
        for (const item of expenses) {
            const date = new Date(item.date);
            const key = monthKey(date);
            const month = byMonth.get(key) ?? { label: MONTH.format(date), total: 0, items: [] };
            month.total += item.amount;
            month.items.push(item);
            byMonth.set(key, month);
        }
        return [...byMonth.entries()].map(([key, month]) => ({ key, ...month }));
    }, [expenses]);

    const thisMonth = months.find((month) => month.key === monthKey(new Date()));

    if (isLoading && !data) {
        return (
            <div className={styles.page}>
                <Skeleton variant="rectangular" height={190} radius={28} />
                <Skeleton variant="rectangular" height={260} radius={22} />
            </div>
        );
    }
    if (error && !data) {
        const variant = error instanceof NetworkTaggedError ? error.variant : 'default';
        const copy = getNetworkErrorCopy(variant);
        return <ErrorState variant={variant} title={copy.title} message={copy.message} onRetry={() => mutate()} />;
    }

    return (
        <div className={styles.page}>
            <section className={styles.hero} aria-label="This month">
                <span className={styles.heroChip}>
                    <span aria-hidden="true">👤</span> Personal · only you see these
                </span>
                <span className={styles.heroLabel}>Spent just on you in {MONTH.format(new Date())}</span>
                <span className={styles.heroAmount}>{formatCurrency(thisMonth?.total ?? 0)}</span>
                <span className={styles.heroNote}>
                    {thisMonth?.items.length ?? 0} {thisMonth?.items.length === 1 ? 'expense' : 'expenses'} · apart from your groups and their balances
                </span>
            </section>

            <Button className={styles.add} leftIcon={<Plus size={17} />} onClick={() => router.push('/transactions/new?personal=1')}>
                Add one
            </Button>
            <Link href="/recurring" className={styles.recurringLink}>
                <Repeat size={14} aria-hidden />
                Rent or a subscription? Recurring adds it on its day
            </Link>

            {months.length === 0 ? (
                <EmptyState
                    icon={<User size={26} />}
                    title="Nothing here yet"
                    description="What only you pay for: your coffee, books, the gym. Add one, or choose Personal as the group when you add an expense. On the phone, Payment capture can add them in one tap."
                />
            ) : (
                months.map((month) => (
                    <section key={month.key} className={styles.month} aria-label={month.label}>
                        <span className={styles.monthHead}>
                            {month.label} · {formatCurrency(month.total)}
                        </span>
                        <div className={styles.card} data-glass="reg">
                            {month.items.map((item) => (
                                <button key={item.id} type="button" className={styles.row} onClick={() => setEditing(item)} aria-label={`${item.title}, ${formatCurrency(item.amount)}. Change or delete`}>
                                    <CategoryTile category={item.category} />
                                    <span className={styles.rowBody}>
                                        <span className={styles.rowTitle}>{item.title}</span>
                                        <span className={styles.rowMeta}>
                                            {getCategoryConfig(item.category).label} · {DAY.format(new Date(item.date))}
                                        </span>
                                    </span>
                                    <span className={styles.rowAmount}>{formatCurrency(item.amount)}</span>
                                </button>
                            ))}
                        </div>
                    </section>
                ))
            )}

            {editing && <EditSheet key={editing.id} expense={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void refreshMoneyData(); }} />}
        </div>
    );
}

/** Change one: what it was for, how much, the category and the day; or delete it. */
function EditSheet({ expense, onClose, onDone }: { expense: PersonalExpense; onClose: () => void; onDone: () => void }) {
    const { toast } = useToast();
    const [title, setTitle] = useState(expense.title);
    const [rupees, setRupees] = useState(String(expense.amount / 100));
    const [category, setCategory] = useState(expense.category);
    const [day, setDay] = useState(dateField(new Date(expense.date)));
    const [busy, setBusy] = useState(false);
    const [confirming, setConfirming] = useState(false);

    const save = async () => {
        const amount = Math.round(Number.parseFloat(rupees) * 100);
        if (!title.trim() || !Number.isFinite(amount) || amount <= 0) {
            toast('Give it a name and an amount above zero', 'error');
            return;
        }
        // The day you picked, at the time of day it had, so the order within a day stays.
        const before = new Date(expense.date);
        const [year, month, date] = day.split('-').map(Number);
        const when = new Date(year, month - 1, date, before.getHours(), before.getMinutes(), before.getSeconds());
        setBusy(true);
        try {
            const res = await webFetch(`/api/personal/${expense.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: title.trim(), amount, category, date: when.toISOString() }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast(err.error || 'Could not save that change', 'error');
                return;
            }
            toast('Saved', 'success');
            onDone();
        } catch (error) {
            toast(failureText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!confirming) {
            setConfirming(true);
            return;
        }
        setBusy(true);
        try {
            const res = await webFetch(`/api/personal/${expense.id}`, { method: 'DELETE' });
            if (!res.ok && res.status !== 404) {
                toast('Could not delete it', 'error');
                return;
            }
            toast('Deleted', 'info');
            onDone();
        } catch (error) {
            toast(failureText(error), 'error');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal isOpen onClose={onClose} title="Personal expense" description="Only you see this." size="small">
            <div className={styles.form}>
                <label className={styles.field}>
                    What was it for
                    <input className={styles.input} value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label className={styles.field}>
                    Amount (₹)
                    <input className={styles.input} type="number" inputMode="decimal" min="0" step="0.01" value={rupees} onChange={(event) => setRupees(event.target.value)} />
                </label>
                <label className={styles.field}>
                    Category
                    <select className={styles.input} value={category} onChange={(event) => setCategory(event.target.value)}>
                        {Object.entries(CATEGORIES).map(([id, config]) => (
                            <option key={id} value={id}>
                                {config.label}
                            </option>
                        ))}
                    </select>
                </label>
                <label className={styles.field}>
                    Day
                    <input className={styles.input} type="date" value={day} max={dateField(new Date())} onChange={(event) => setDay(event.target.value)} />
                </label>
                <div className={styles.actions}>
                    <Button variant="danger" onClick={() => void remove()} disabled={busy}>
                        {confirming ? 'Delete it' : 'Delete'}
                    </Button>
                    <Button onClick={() => void save()} loading={busy}>
                        Save
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
