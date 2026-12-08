'use client';

/**
 * The Balance Journey's line on the website, as on the phone (docs/mobile/ROADMAP.md, Phase 6 step
 * 12): your balance from where the chosen time began to now, one point per change. It is the
 * money-in colour while you are owed and the money-out colour while you owe, the zero line marked
 * "All square". Tap or click a point, or use the arrow keys, to see the change, the sum behind it
 * and where it left you; the newest is shown to begin with.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { balanceWords, nearestPoint, plotJourney } from '@/lib/journey';
import { cn, formatCurrency, formatDate } from '@/lib/utils';
import styles from './balanceJourneyChart.module.css';

export interface JourneyPoint {
    id: string;
    at: string;
    label: string;
    sum: string;
    delta: number;
    balance: number;
}

const HEIGHT = 200;
const PAD_X = 14;
const PAD_Y = 18;

const signed = (paise: number) => `${paise > 0 ? '+' : paise < 0 ? '−' : ''}${formatCurrency(Math.abs(paise))}`;

export default function BalanceJourneyChart({
    start,
    points,
    began,
    onPick,
}: {
    /** Your balance just before the first point. */
    start: number;
    points: JourneyPoint[];
    /** What the starting point is called: "Last square", "Where it started". */
    began: string;
    /** A change was picked on the line. */
    onPick?: (id: string) => void;
}) {
    const box = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const [picked, setPicked] = useState<number | null>(null);
    const clip = useId().replace(/[^a-zA-Z0-9_-]/g, '');

    useEffect(() => {
        const element = box.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const plot = useMemo(() => {
        const { points: dots, zeroY } = plotJourney([start, ...points.map((point) => point.balance)], { width, height: HEIGHT, padX: PAD_X, padY: PAD_Y });
        const line = dots
            .map((dot, index) => {
                if (index === 0) return `M${dot.x},${dot.y}`;
                const before = dots[index - 1];
                const middle = (before.x + dot.x) / 2;
                return `C${middle},${before.y} ${middle},${dot.y} ${dot.x},${dot.y}`;
            })
            .join(' ');
        const area = `${line} L${dots.at(-1)!.x},${zeroY} L${dots[0].x},${zeroY} Z`;
        return { dots, zeroY, line, area };
    }, [start, points, width]);

    const chosen = picked === null ? points.length : Math.min(picked, points.length);
    const step = chosen > 0 ? points[chosen - 1] : null;
    const balance = step ? step.balance : start;
    const dot = plot.dots[chosen];

    const choose = (index: number) => {
        const next = Math.max(0, Math.min(points.length, index));
        setPicked(next);
        if (next > 0) onPick?.(points[next - 1].id);
    };
    const pointerPick = (event: PointerEvent<HTMLDivElement>) => {
        const index = nearestPoint(plot.dots, event.clientX - event.currentTarget.getBoundingClientRect().left);
        if (index >= 0) choose(index);
    };
    const keyPick = (event: KeyboardEvent<HTMLDivElement>) => {
        const moves: Record<string, number> = { ArrowLeft: chosen - 1, ArrowRight: chosen + 1, Home: 0, End: points.length };
        if (!(event.key in moves)) return;
        event.preventDefault();
        choose(moves[event.key]);
    };

    const words = (paise: number) => balanceWords(paise, formatCurrency);

    return (
        <section className={styles.chart} data-glass="reg" aria-label="Your balance over time">
            <div className={styles.caption} aria-live="polite">
                <span className={styles.captionTitle}>{step ? step.label : began}</span>
                <span className={styles.captionSum}>{step ? step.sum : `Before ${formatDate(points[0].at)}`}</span>
                <span className={cn(styles.captionBalance, balance < 0 ? styles.out : styles.in)}>
                    {step ? `${signed(step.delta)} → ${words(step.balance)}` : words(start)}
                </span>
            </div>

            <div
                ref={box}
                className={styles.plot}
                role="slider"
                tabIndex={0}
                aria-label="Pick a change on the line"
                aria-valuemin={0}
                aria-valuemax={points.length}
                aria-valuenow={chosen}
                aria-valuetext={step ? `${step.label}, ${words(step.balance)}` : `${began}, ${words(start)}`}
                onPointerDown={pointerPick}
                onKeyDown={keyPick}
            >
                {width > 0 && (
                    <svg width={width} height={HEIGHT} aria-hidden="true" className={styles.svg}>
                        <defs>
                            <clipPath id={`${clip}-above`}>
                                <rect x={0} y={0} width={width} height={plot.zeroY} />
                            </clipPath>
                            <clipPath id={`${clip}-below`}>
                                <rect x={0} y={plot.zeroY} width={width} height={HEIGHT - plot.zeroY} />
                            </clipPath>
                        </defs>
                        <line className={styles.zero} x1={PAD_X} x2={width - PAD_X} y1={plot.zeroY} y2={plot.zeroY} />
                        <g className={styles.fade}>
                            <path d={plot.area} clipPath={`url(#${clip}-above)`} className={styles.areaIn} />
                            <path d={plot.area} clipPath={`url(#${clip}-below)`} className={styles.areaOut} />
                        </g>
                        <path d={plot.line} pathLength={1} clipPath={`url(#${clip}-above)`} className={cn(styles.line, styles.lineIn)} />
                        <path d={plot.line} pathLength={1} clipPath={`url(#${clip}-below)`} className={cn(styles.line, styles.lineOut)} />
                        <g className={styles.fade}>
                            {plot.dots.map((point, index) => (
                                <circle key={index} cx={point.x} cy={point.y} r={3} className={styles.dot} />
                            ))}
                            {dot && (
                                <g className={balance < 0 ? styles.pickedOut : styles.pickedIn}>
                                    <circle cx={dot.x} cy={dot.y} r={13} className={styles.halo} />
                                    <circle cx={dot.x} cy={dot.y} r={6.5} />
                                    <circle cx={dot.x} cy={dot.y} r={2.5} className={styles.core} />
                                </g>
                            )}
                        </g>
                    </svg>
                )}
                {width > 0 && (
                    <span className={styles.square} style={{ top: Math.max(0, Math.min(HEIGHT - 16, plot.zeroY - 19)) }} aria-hidden="true">
                        All square
                    </span>
                )}
            </div>

            <div className={styles.dates} aria-hidden="true">
                <span>{formatDate(points[0].at)}</span>
                <span>{formatDate(points.at(-1)!.at)}</span>
            </div>
        </section>
    );
}
