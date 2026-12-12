'use client';

/**
 * Good habits (docs/mobile/ROADMAP.md, Phase 7 step 3): your points and your weekly streak, what's
 * due and by when, and what earned each point. Only ever your own: nobody sees anyone else's. The
 * switch at the end turns the counting off.
 */
import { useState } from 'react';
import useSWR from 'swr';
import { ArrowRightLeft, CalendarCheck, Plus, ReceiptText, Sprout, UserPlus, Zap, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Skeleton from '@/components/ui/Skeleton';
import { IconTile, ListGroup, ListRow, Section } from '@/components/ui/kit';
import { useToast } from '@/components/ui/Toast';
import type { Habits } from '@/lib/contract/v1';
import { awardLine, dueLine, HABIT_KINDS, HABIT_NOTES, HABIT_RULES, plusPoints, streakLine, streakTitle } from '@/lib/habits';
import { getNetworkErrorCopy, NetworkTaggedError } from '@/lib/networkErrors';
import { fetcher } from '@/lib/swr';
import { formatCurrency } from '@/lib/utils';
import styles from './habits.module.css';

const ICONS: Record<string, LucideIcon> = { quick: Zap, settled: ArrowRightLeft, friend: UserPlus, receipt: ReceiptText, expense: Plus };

function KindTile({ kind }: Readonly<{ kind: string }>) {
    const Icon = ICONS[kind] ?? Sprout;
    return <IconTile size={38}><Icon size={17} /></IconTile>;
}

export default function HabitsPage() {
    const { toast } = useToast();
    const { data, error, mutate } = useSWR<Habits>('/api/habits', fetcher, { revalidateOnFocus: true });
    const [saving, setSaving] = useState(false);

    const turn = async (on: boolean) => {
        setSaving(true);
        try {
            const res = await fetch('/api/habits', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ on }),
            });
            if (!res.ok) {
                toast('Could not save that. Please try again', 'error');
                return;
            }
            await mutate(await res.json(), { revalidate: false });
            toast(on ? 'Good habits are on' : 'Off. Nothing is counted', on ? 'success' : 'info');
        } catch {
            toast('Network error — please check your connection', 'error');
        } finally {
            setSaving(false);
        }
    };

    if (error && !data) {
        const variant = error instanceof NetworkTaggedError ? error.variant : 'default';
        const copy = getNetworkErrorCopy(variant);
        return <ErrorState variant={variant} title={copy.title} message={copy.message} onRetry={() => mutate()} />;
    }
    if (!data) {
        return (
            <div className={styles.page}>
                <Skeleton variant="rectangular" height={230} radius={28} />
                <Skeleton variant="rectangular" height={220} radius={22} />
            </div>
        );
    }
    if (!data.on) {
        return (
            <div className={styles.page}>
                <EmptyState
                    icon={<Sprout size={26} />}
                    title="Good habits are off"
                    description="Nothing is counted while this is off. Turn it on and your points and streak are there again, worked out from your expenses and payments."
                />
                <Button className={styles.center} loading={saving} onClick={() => void turn(true)}>Turn it on</Button>
            </div>
        );
    }

    return (
        <div className={styles.page}>
            <section className={styles.hero} aria-label="Your points">
                <span className={styles.chip}><Sprout size={13} aria-hidden="true" /> Only you see this</span>
                <span className={styles.points}>{data.points.toLocaleString('en-IN')}</span>
                <span className={styles.muted}>{data.points === 1 ? 'point' : 'points'}{data.monthPoints > 0 && ` · ${plusPoints(data.monthPoints)} this month`}</span>
                <span className={styles.streak}>
                    <span className={styles.streakTitle}><CalendarCheck size={16} aria-hidden="true" /> {streakTitle(data.streak)}</span>
                    <span className={styles.muted}>{streakLine(data.streak)}</span>
                </span>
            </section>

            {data.owing.length > 0 && (
                <Section centered title="To pay back">
                    <ListGroup>
                        {data.owing.map((row) => (
                            <ListRow
                                key={row.group.id}
                                href={`/groups/${row.group.id}`}
                                leading={<span className={styles.emoji} aria-hidden="true">{row.group.emoji}</span>}
                                title={row.group.name}
                                subtitle={<span className={row.overdue ? styles.late : undefined}>{dueLine(row)}</span>}
                                trailing={formatCurrency(row.amount)}
                                chevron
                            />
                        ))}
                    </ListGroup>
                </Section>
            )}

            <Section centered title="How points work">
                <ListGroup>
                    {HABIT_KINDS.map((kind) => {
                        const earned = data.kinds.find((row) => row.kind === kind);
                        return (
                            <ListRow
                                key={kind}
                                wrap
                                leading={<KindTile kind={kind} />}
                                title={HABIT_RULES[kind].label}
                                subtitle={earned ? `${earned.times} so far` : undefined}
                                trailing={plusPoints(HABIT_RULES[kind].points)}
                            />
                        );
                    })}
                </ListGroup>
                <ul className={styles.notes}>
                    {HABIT_NOTES.map((note) => <li key={note}>{note}</li>)}
                </ul>
            </Section>

            {data.recent.length > 0 && (
                <Section centered title="What earned them">
                    <ListGroup>
                        {data.recent.map((award) => (
                            <ListRow
                                key={award.id}
                                href={award.group?.open ? `/groups/${award.group.id}` : undefined}
                                leading={<KindTile kind={award.kind} />}
                                title={award.title}
                                subtitle={awardLine(award)}
                                trailing={plusPoints(award.points)}
                            />
                        ))}
                    </ListGroup>
                </Section>
            )}

            <Button variant="ghost" className={styles.center} loading={saving} onClick={() => void turn(false)}>Turn good habits off</Button>
        </div>
    );
}
