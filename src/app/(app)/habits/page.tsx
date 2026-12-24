'use client';

/**
 * Your progress (docs/mobile/ROADMAP.md, Phase 7 steps 3 and 4): your level on your coin, the weekly
 * streak, the month's quests, what's due and by when, badges and coin finishes; and, on the second
 * tab, how points work and what earned each one. Only ever your own: the one thing a group can see
 * is your badges, and only if you turn that on. The switch at the end turns it all off.
 */
import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { ArrowRightLeft, CalendarCheck, CalendarDays, Check, ListChecks, Plus, ReceiptText, ShieldCheck, Sprout, UserPlus, Zap, type LucideIcon } from 'lucide-react';
import { BadgeMedal } from '@/components/progress/BadgeMedal';
import { FinishCoin, LevelCoin, type CoinSide } from '@/components/progress/LevelCoin';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Skeleton from '@/components/ui/Skeleton';
import { IconTile, ListGroup, ListRow, Progress as Bar, Section, Segmented, Switch } from '@/components/ui/kit';
import { useToast } from '@/components/ui/Toast';
import { wearFinish } from '@/lib/coinFinish';
import type { Habits, HabitsChange, Progress } from '@/lib/contract/v1';
import { FINISHES, finishOf, type FinishId } from '@/lib/finishes';
import { awardLine, dueLine, HABIT_KINDS, HABIT_NOTES, HABIT_RULES, plusPoints, streakLine, streakTitle } from '@/lib/habits';
import { failureText, getNetworkErrorCopy, NetworkTaggedError } from '@/lib/networkErrors';
import { badgeLine, badgesEarned, finishOpen, levelLine, levelShare, newFinish, QUEST_NOTE, questLine, questsTitle } from '@/lib/progress';
import { fetcher } from '@/lib/swr';
import { cn, formatCurrency } from '@/lib/utils';
import styles from './habits.module.css';
import { webFetch } from '@/lib/webFetch';

const ICONS: Record<string, LucideIcon> = { quick: Zap, settled: ArrowRightLeft, friend: UserPlus, quest: ListChecks, receipt: ReceiptText, expense: Plus };
const QUEST_ICONS: Record<string, LucideIcon> = { expenses: Plus, days: CalendarDays, receipts: ReceiptText, receiptDays: ReceiptText, weeks: ShieldCheck };

function KindTile({ kind, icons = ICONS }: Readonly<{ kind: string; icons?: Record<string, LucideIcon> }>) {
    const Icon = icons[kind] ?? Sprout;
    return <IconTile size={38}><Icon size={17} /></IconTile>;
}

/** Saves a change and answers how it left things; null when it couldn't be saved. */
type Change = (change: HabitsChange) => Promise<Habits | null>;

export default function ProgressPage() {
    const { toast } = useToast();
    const { data, error, mutate } = useSWR<Habits>('/api/habits', fetcher, { revalidateOnFocus: true });
    const [saving, setSaving] = useState(false);

    const change: Change = async (body) => {
        try {
            const res = await webFetch('/api/habits', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                toast((await res.json().catch(() => null))?.error ?? 'Could not save that. Please try again', 'error');
                return null;
            }
            const next: Habits = await res.json();
            await mutate(next, { revalidate: false });
            wearFinish(next.progress?.finish);
            return next;
        } catch (error) {
            toast(failureText(error), 'error');
            return null;
        }
    };

    const turn = async (on: boolean) => {
        setSaving(true);
        if (await change({ on })) toast(on ? 'Your progress is on' : 'Off. Nothing is counted', on ? 'success' : 'info');
        setSaving(false);
    };

    if (error && !data) {
        const variant = error instanceof NetworkTaggedError ? error.variant : 'default';
        const copy = getNetworkErrorCopy(variant);
        return <ErrorState variant={variant} title={copy.title} message={copy.message} onRetry={() => mutate()} />;
    }
    if (!data) {
        return (
            <div className={styles.page}>
                <Skeleton variant="rectangular" height={380} radius={28} />
                <Skeleton variant="rectangular" height={220} radius={22} />
            </div>
        );
    }
    if (!data.progress) {
        return (
            <div className={styles.page}>
                <EmptyState
                    icon={<Sprout size={26} />}
                    title="Your progress is off"
                    description="Nothing is counted while this is off, your coin is the classic one and nobody sees your badges. Turn it on and it’s all there again, worked out from your expenses and payments."
                />
                <Button className={styles.center} loading={saving} onClick={() => void turn(true)}>Turn it on</Button>
            </div>
        );
    }
    return <Standing habits={data} progress={data.progress} change={change} saving={saving} onOff={() => void turn(false)} />;
}

function Standing({ habits, progress, change, saving, onOff }: Readonly<{ habits: Habits; progress: Progress; change: Change; saving: boolean; onOff: () => void }>) {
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
        setChoosing(finish);
        const saved = await change({ finish });
        setChoosing(null);
        // The coin already shows a finish that has just opened: nothing to turn.
        if (saved && coin.finish !== finish) setCoin({ before: { level: progress.level, finish: coin.finish }, finish });
    };

    return (
        <div className={styles.page}>
            <section className={styles.hero} aria-label="Your level">
                <span className={styles.chip}><Sprout size={13} aria-hidden="true" /> Only you see this</span>
                <span className={styles.coin}>
                    <LevelCoin now={{ level: progress.level, finish: coin.finish }} before={coin.before} celebrate={Boolean(arrival && coin.before?.level === arrival.from)} />
                </span>
                <h2 className={styles.level}>Level {progress.level}</h2>
                <span className={styles.muted}>
                    {habits.points.toLocaleString('en-IN')} {habits.points === 1 ? 'point' : 'points'}
                    {habits.monthPoints > 0 && ` · ${plusPoints(habits.monthPoints)} this month`}
                </span>
                <span className={styles.track} role="progressbar" aria-label="Points to the next level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(levelShare(habits.points, progress) * 100)}>
                    <span style={{ width: `${levelShare(habits.points, progress) * 100}%` }} />
                </span>
                <span className={styles.muted}>{levelLine(habits.points, progress)}</span>

                {arrival?.opened && worn !== arrival.opened.id && (
                    <span className={styles.opened}>
                        <span>{arrival.opened.name} is yours</span>
                        <button type="button" className={styles.use} disabled={choosing !== null} onClick={() => void choose(arrival.opened!.id)}>Use it</button>
                    </span>
                )}

                <span className={styles.streak}>
                    <span className={styles.streakTitle}><CalendarCheck size={16} aria-hidden="true" /> {streakTitle(habits.streak)}</span>
                    <span className={styles.muted}>{streakLine(habits.streak)}</span>
                </span>
            </section>

            <Segmented
                ariaLabel="Your progress"
                value={tab}
                onChange={setTab}
                options={[{ value: 'progress', label: 'Progress' }, { value: 'points', label: 'Points' }]}
            />

            {tab === 'progress' ? (
                <>
                    <Section centered title={questsTitle()}>
                        <ListGroup>
                            {progress.quests.map((quest) => (
                                <ListRow
                                    key={quest.id}
                                    wrap
                                    leading={<KindTile kind={quest.kind} icons={QUEST_ICONS} />}
                                    title={quest.title}
                                    meta={<Bar label={quest.title} value={(quest.have / quest.need) * 100} className={styles.questBar} />}
                                    trailing={quest.have >= quest.need
                                        ? <span className={cn(styles.count, styles.done)}><Check size={15} strokeWidth={2.6} aria-hidden="true" /> Done</span>
                                        : <span className={styles.count}>{questLine(quest)}</span>}
                                />
                            ))}
                        </ListGroup>
                        <p className={styles.note}>{QUEST_NOTE}</p>
                    </Section>
                    <Owing rows={habits.owing} />
                    <Badges progress={progress} change={change} />
                    <Finishes level={progress.level} worn={worn} choosing={choosing} onChoose={(finish) => void choose(finish)} />
                </>
            ) : (
                <Points habits={habits} />
            )}

            <Button variant="ghost" className={styles.center} loading={saving} onClick={onOff}>Turn your progress off</Button>
        </div>
    );
}

function Owing({ rows }: Readonly<{ rows: Habits['owing'] }>) {
    if (rows.length === 0) return null;
    return (
        <Section centered title="To pay back">
            <ListGroup>
                {rows.map((row) => (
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
    );
}

function Badges({ progress, change }: Readonly<{ progress: Progress; change: Change }>) {
    const [open, setOpen] = useState<string | null>(null);
    const [showing, setShowing] = useState<boolean | null>(null);
    const chosen = progress.badges.find((badge) => badge.id === open);
    const shown = showing ?? progress.showBadges;

    const show = async (next: boolean) => {
        // The switch moves at once, and back again if it couldn't be saved.
        setShowing(next);
        await change({ showBadges: next });
        setShowing(null);
    };

    return (
        <Section centered title="Badges" subtitle={badgesEarned(progress.badges)}>
            <div className={styles.card} data-glass="reg">
                <div className={styles.badges}>
                    {progress.badges.map((badge) => (
                        <button key={badge.id} type="button" className={styles.badge} aria-expanded={badge.id === open} onClick={() => setOpen(badge.id === open ? null : badge.id)}>
                            <BadgeMedal id={badge.id} size={64} have={badge.have} need={badge.need} earned={badge.earnedAt !== null} />
                            <span className={styles.badgeName}>{badge.name}</span>
                            <span className={styles.badgeLine}>{badge.earnedAt ? 'Earned' : badgeLine(badge)}</span>
                        </button>
                    ))}
                </div>
                <p className={styles.badgeHow} aria-live="polite">
                    {chosen ? <><strong>{chosen.how}.</strong> {badgeLine(chosen)}</> : 'Choose a badge to see what it takes.'}
                </p>
            </div>
            <ListGroup>
                <ListRow
                    wrap
                    title="Show my badges in my groups"
                    subtitle="Only the badges: never your points, level or streak"
                    trailing={<Switch checked={shown} disabled={showing !== null} label="Show my badges in my groups" onChange={(next) => void show(next)} />}
                />
            </ListGroup>
        </Section>
    );
}

function Finishes({ level, worn, choosing, onChoose }: Readonly<{ level: number; worn: FinishId; choosing: FinishId | null; onChoose: (finish: FinishId) => void }>) {
    return (
        <Section centered title="Your coin" subtitle="New levels open new finishes">
            <div className={styles.card} data-glass="reg">
                <div className={styles.finishes} role="radiogroup" aria-label="Your coin’s finish">
                    {FINISHES.map((finish) => {
                        const wearing = finish.id === (choosing ?? worn);
                        // One you already wear stays yours, even if your points go down.
                        const opened = finishOpen(finish.id, level) || finish.id === worn;
                        return (
                            <button key={finish.id} type="button" role="radio" aria-checked={wearing} disabled={!opened || choosing !== null} className={cn(styles.finish, wearing && styles.wearing, !opened && styles.shut)} onClick={() => onChoose(finish.id)}>
                                <FinishCoin finish={finish.id} size={60}><span className={styles.rupee}>₹</span></FinishCoin>
                                <span className={styles.badgeName}>{finish.name}</span>
                                <span className={styles.badgeLine}>{wearing ? 'Wearing' : opened ? 'Yours' : `Level ${finish.level}`}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <p className={styles.note}>All your coins wear it. The SplitIT logo stays as it is.</p>
        </Section>
    );
}

function Points({ habits }: Readonly<{ habits: Habits }>) {
    return (
        <>
            <Section centered title="How points work">
                <ListGroup>
                    {HABIT_KINDS.map((kind) => {
                        const earned = habits.kinds.find((row) => row.kind === kind);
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

            {habits.recent.length > 0 && (
                <Section centered title="What earned them">
                    <ListGroup>
                        {habits.recent.map((award) => (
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
        </>
    );
}
