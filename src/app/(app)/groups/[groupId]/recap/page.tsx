'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useParams } from 'next/navigation';
import useSWR from 'swr';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { ChevronLeft, ChevronRight, Download, HandCoins, PieChart, Scale, Share2, Sparkles, Wallet } from 'lucide-react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import { CategoryTile } from '@/components/ui/Icons';
import Skeleton from '@/components/ui/Skeleton';
import { Chip, ChipRow, IconTile, Segmented } from '@/components/ui/kit';
import { useToast } from '@/components/ui/Toast';
import { useAnimatedNumber } from '@/hooks/useAnimatedNumber';
import { useHaptics } from '@/hooks/useHaptics';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useTheme } from '@/hooks/useTheme';
import { LOGO_RUPEE, LOGO_TICK, LOGO_VIEWBOX } from '@/lib/brand';
import { getNetworkErrorCopy, NetworkTaggedError } from '@/lib/networkErrors';
import { percentWords, recapCategoryName, recapStory, type RecapCategory, type RecapPage, type TripRecap } from '@/lib/recap';
import { groupSymbol } from '@/lib/recapIcons';
import type { GroupRecap } from '@/lib/services/recap';
import { sessionEnded } from '@/lib/signOut';
import { fetcher } from '@/lib/swr';
import { formatCurrency } from '@/lib/utils';
import styles from './recap.module.css';

type RecapAnswer = GroupRecap & { currentUserId: string };
type Amounts = 'shown' | 'hidden';

/** The picture's own shape (src/lib/recapPicture.tsx), so its place is kept before it arrives. */
const PICTURE = { width: 1080, height: 1440 };
/** How far, or how fast, a swipe goes before it turns the page. */
const SWIPE = { distance: 60, speed: 380 };

const TURN = {
    enter: (way: number) => ({ opacity: 0, x: way * 48 }),
    here: { opacity: 1, x: 0 },
    leave: (way: number) => ({ opacity: 0, x: way * -48 }),
};

interface Picture {
    src: string;
    file: File;
}

/**
 * The picture at `url`, drawn by the server and kept while the page is open, so switching amounts
 * back and forth is instant. It is fetched before it is wanted: a phone opens its Share sheet only
 * straight after a tap, which leaves no time to fetch it then.
 */
function usePicture(url: string | null, name: string) {
    const [pictures, setPictures] = useState<Record<string, Picture>>({});
    const [failed, setFailed] = useState<string | null>(null);
    const made = useRef<string[]>([]);
    const picture = url ? pictures[url] : undefined;
    const wanted = url && !picture && failed !== url ? url : null;

    useEffect(() => {
        if (!wanted) return;
        const controller = new AbortController();
        void (async () => {
            try {
                const response = await fetch(wanted, { signal: controller.signal, credentials: 'same-origin' });
                if (response.status === 401) return sessionEnded();
                if (!response.ok) throw new Error(`The picture answered ${response.status}`);
                const blob = await response.blob();
                if (controller.signal.aborted) return;
                const src = URL.createObjectURL(blob);
                made.current.push(src);
                setPictures((current) => ({ ...current, [wanted]: { src, file: new File([blob], name, { type: 'image/png' }) } }));
            } catch {
                if (!controller.signal.aborted) setFailed(wanted);
            }
        })();
        return () => controller.abort();
    }, [wanted, name]);

    useEffect(() => {
        const links = made.current;
        return () => links.splice(0).forEach((link) => URL.revokeObjectURL(link));
    }, []);

    return { picture, failed: url !== null && failed === url, retry: () => setFailed(null) };
}

/** The logo's coin with the group's symbol, the rupee, or the tick on it. */
function Coin({ mark, size = 92 }: { mark: string | 'rupee' | 'tick'; size?: number }) {
    const line = mark === 'rupee' ? LOGO_RUPEE : mark === 'tick' ? LOGO_TICK : null;
    return (
        <span className={styles.coin} style={{ width: size, height: size }} aria-hidden="true">
            {line
                ? <svg viewBox={LOGO_VIEWBOX}><path d={line} fill="none" stroke="currentColor" strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" /></svg>
                : <svg viewBox="-12 -12 48 48"><path d={mark} fill="currentColor" /></svg>}
        </span>
    );
}

/** The mark above each page's words. */
function Mark({ page, recap, emoji }: { page: RecapPage; recap: TripRecap; emoji: string }) {
    switch (page.id) {
        case 'open':
            return <Coin mark={groupSymbol(emoji) ?? 'rupee'} size={112} />;
        case 'total':
            return <IconTile size={64}><Wallet size={30} /></IconTile>;
        case 'yours':
            return <IconTile size={64}><PieChart size={30} /></IconTile>;
        case 'categories':
            return <CategoryTile category={recap.categories[0].id} size={64} />;
        case 'biggest':
            return <CategoryTile category={recap.biggest.category} size={64} />;
        case 'often':
            return <IconTile size={64}><HandCoins size={30} /></IconTile>;
        case 'settled':
            return recap.settledIn === null ? <IconTile size={64}><Scale size={30} /></IconTile> : <Coin mark="tick" />;
    }
}

/** The trip's total, counted up in whole rupees; a screen reader hears only where it ends. */
function CountUp({ value }: { value: number }) {
    const shown = useAnimatedNumber(value, 1100, (now) => formatCurrency(now === value ? now : Math.round(now / 100) * 100));
    return (
        <>
            <span aria-hidden="true">{shown}</span>
            <span className="sr-only">{formatCurrency(value)}</span>
        </>
    );
}

/** Where the money went: one bar each in one colour, every one named and counted. */
function Categories({ categories }: { categories: RecapCategory[] }) {
    return (
        <ul className={styles.bars}>
            {categories.map((category, index) => (
                <li key={category.id}>
                    <span className={styles.barWords}>
                        <span>{recapCategoryName(category.id)}</span>
                        <span className={styles.barAmount}>{formatCurrency(category.amount)} · {percentWords(category.percent)}</span>
                    </span>
                    <span className={styles.bar} aria-hidden="true">
                        <span style={{ width: `${Math.max(2, category.percent)}%`, '--turn': index } as CSSProperties} />
                    </span>
                </li>
            ))}
        </ul>
    );
}

/** Longer words take a smaller size, so a figure stays on a line or two. */
const sizeOf = (figure: string) => (figure.length > 26 ? 'small' : figure.length > 13 ? 'medium' : 'large');

/** The trip as a story, page by page at your own pace, with a picture of it to share at its end. */
export default function TripRecapPage() {
    const { groupId } = useParams<{ groupId: string }>();
    const [tripId, setTripId] = useState<string | null>(null);
    const { data, error, isLoading, mutate } = useSWR<RecapAnswer>(`/api/groups/${groupId}/recap${tripId ? `?trip=${tripId}` : ''}`, fetcher, { keepPreviousData: true });

    if (isLoading && !data) {
        return (
            <div className={styles.page}>
                <Skeleton variant="rectangular" height={480} radius={32} />
                <Skeleton variant="rectangular" height={48} radius="var(--radius-full)" />
            </div>
        );
    }
    if (!data) {
        const variant = error instanceof NetworkTaggedError ? error.variant : 'default';
        const copy = getNetworkErrorCopy(variant);
        return <ErrorState variant={variant} title={copy.title} message={copy.message} onRetry={() => mutate()} />;
    }
    if (!data.recap) {
        return (
            <EmptyState
                icon={<Sparkles size={26} />}
                title="Nothing to tell yet"
                description="Add the trip’s first expense, and its story starts here."
                actionLabel="Add an expense"
                actionHref={`/transactions/new?groupId=${groupId}`}
            />
        );
    }
    return (
        <div className={styles.page}>
            {data.trips.length > 1 && (
                <ChipRow center>
                    {data.trips.map((trip) => (
                        <Chip key={trip.id} active={trip.id === data.trip.id} onClick={() => setTripId(trip.id)}>{trip.title}</Chip>
                    ))}
                </ChipRow>
            )}
            <Story key={data.trip.id} told={data} recap={data.recap} />
        </div>
    );
}

function Story({ told, recap }: { told: RecapAnswer; recap: TripRecap }) {
    const haptics = useHaptics();
    const { toast } = useToast();
    const { palette } = useTheme();
    const mouse = useMediaQuery('(pointer: fine)');
    const [[index, way], setPlace] = useState<[number, number]>([0, 1]);
    const [amounts, setAmounts] = useState<Amounts>('shown');

    const nameOf = (userId: string) => (userId === told.currentUserId ? 'You' : (told.names[userId] ?? 'Someone').trim().split(/\s+/)[0]);
    const story = recapStory(recap, { title: told.trip.title, nameOf, money: formatCurrency });
    const last = story.length;
    const page: RecapPage | undefined = story[index];

    const goTo = useCallback((next: number) => {
        if (next < 0 || next > last) return;
        haptics.light();
        setPlace(([current]) => [next, next < current ? -1 : 1]);
    }, [haptics, last]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.target instanceof Element && event.target.closest('input, textarea, select, [role="dialog"]')) return;
            if (event.key === 'ArrowRight') goTo(index + 1);
            if (event.key === 'ArrowLeft') goTo(index - 1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [goTo, index]);

    const turn = (_: unknown, { offset, velocity }: PanInfo) => {
        if (offset.x < -SWIPE.distance || velocity.x < -SWIPE.speed) goTo(index + 1);
        else if (offset.x > SWIPE.distance || velocity.x > SWIPE.speed) goTo(index - 1);
    };

    // Asked for two pages before its own, so it is there by then. What was told is part of its
    // address: a bill added meanwhile draws a new one.
    const address = new URLSearchParams({ trip: told.trip.id, amounts, palette, of: [recap.bills, recap.total, recap.left].join('-') });
    const fileName = `${told.trip.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'trip'}-recap.png`;
    const { picture, failed, retry } = usePicture(index >= last - 2 ? `/api/groups/${told.group.id}/recap/picture?${address}` : null, fileName);
    const shareable = picture !== undefined && typeof navigator.canShare === 'function' && navigator.canShare({ files: [picture.file] });

    const save = () => {
        if (!picture) return;
        const link = document.createElement('a');
        link.href = picture.src;
        link.download = picture.file.name;
        link.click();
    };
    const share = async () => {
        if (!picture) return;
        haptics.medium();
        try {
            await navigator.share({ files: [picture.file] });
        } catch (reason) {
            // Closing the Share sheet isn't a failure.
            if (!(reason instanceof DOMException && reason.name === 'AbortError')) toast('Could not open the Share sheet', 'error');
        }
    };

    return (
        <section className={styles.story} aria-label={`${told.trip.title}, the recap`}>
            <div className={styles.stage} data-glass="reg">
                <div className={styles.places}>
                    {[...story.map((each) => each.eyebrow), 'A picture to share'].map((name, place) => (
                        <button
                            key={name}
                            type="button"
                            className={styles.place}
                            data-told={place <= index || undefined}
                            aria-label={`${place + 1} of ${last + 1}: ${name}`}
                            aria-current={place === index ? 'step' : undefined}
                            onClick={() => goTo(place)}
                        />
                    ))}
                </div>

                <div className={styles.window} aria-live="polite">
                    <AnimatePresence mode="wait" initial={false} custom={way}>
                        <motion.div
                            key={page?.id ?? 'picture'}
                            className={styles.told}
                            custom={way}
                            variants={TURN}
                            initial="enter"
                            animate="here"
                            exit="leave"
                            transition={{ duration: 0.2, ease: 'easeOut' }}
                            drag="x"
                            dragConstraints={{ left: 0, right: 0 }}
                            dragElastic={0.35}
                            dragSnapToOrigin
                            onDragEnd={turn}
                        >
                            {page ? (
                                <>
                                    <Mark page={page} recap={recap} emoji={told.group.emoji} />
                                    <p className={styles.eyebrow}>{page.eyebrow}</p>
                                    <h2 className={styles.figure} data-size={sizeOf(page.figure)}>
                                        {page.id === 'total' ? <CountUp value={recap.total} /> : page.figure}
                                    </h2>
                                    {page.id === 'categories'
                                        ? <Categories categories={recap.categories} />
                                        : page.lines.map((line) => <p key={line} className={styles.line}>{line}</p>)}
                                </>
                            ) : failed ? (
                                <>
                                    <p className={styles.line}>The picture couldn’t be drawn.</p>
                                    <Button variant="soft" onClick={retry}>Try again</Button>
                                </>
                            ) : picture ? (
                                // eslint-disable-next-line @next/next/no-img-element -- drawn for this page and held in memory; there is nothing to optimise
                                <img
                                    className={styles.picture}
                                    src={picture.src}
                                    {...PICTURE}
                                    draggable={false}
                                    alt={`${told.trip.title} as a picture${amounts === 'hidden' ? ', with amounts hidden' : ''}`}
                                />
                            ) : (
                                <svg className={styles.picture} data-drawing {...PICTURE} role="img" aria-label="Drawing the picture" />
                            )}
                        </motion.div>
                    </AnimatePresence>
                </div>
            </div>

            {!page && (
                <Segmented
                    ariaLabel="Amounts in the picture"
                    options={[{ value: 'shown', label: 'Show amounts' }, { value: 'hidden', label: 'Hide amounts' }]}
                    value={amounts}
                    onChange={setAmounts}
                />
            )}

            <div className={styles.steps}>
                {index > 0 && <Button variant="secondary" size="lg" iconOnly className={styles.round} aria-label="Back" leftIcon={<ChevronLeft size={20} />} onClick={() => goTo(index - 1)} />}
                {page && <Button size="lg" fullWidth rightIcon={<ChevronRight size={18} />} onClick={() => goTo(index + 1)}>{index === last - 1 ? 'See the picture' : 'Next'}</Button>}
                {!page && shareable && <Button size="lg" fullWidth leftIcon={<Share2 size={18} />} onClick={share}>Share picture</Button>}
                {!page && shareable && mouse && <Button variant="secondary" size="lg" iconOnly className={styles.round} aria-label="Save picture" leftIcon={<Download size={18} />} onClick={save} />}
                {!page && !shareable && <Button size="lg" fullWidth leftIcon={<Download size={18} />} disabled={!picture} onClick={save}>Save picture</Button>}
            </div>
        </section>
    );
}
