import type { CSSProperties } from 'react';
import { LOGO_RUPEE, LOGO_TICK, LOGO_VIEWBOX } from '@/lib/brand';
import { MOMENT_TIMING, sparkRing, type MomentLevel } from '@/lib/moments';
import styles from './moment.module.css';

/** The ring and the timings are the same for every coin, so they are worked out once. */
const SPARKS = sparkRing(15);
const TIMING = {
    '--turn-delay': `${MOMENT_TIMING.turnDelay}ms`,
    '--turn': `${MOMENT_TIMING.turn}ms`,
    '--burst-delay': `${MOMENT_TIMING.burstDelay}ms`,
    '--burst': `${MOMENT_TIMING.burst}ms`,
} as CSSProperties;

/** The logo's rupee, or the tick in its place, over the whole coin as on the logo. */
function Mark({ path, width }: { path: string; width: number }) {
    return (
        <svg viewBox={LOGO_VIEWBOX} className={styles.mark}>
            <path d={path} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

/** A money moment's coin, in place of a toast's icon: it turns from ₹ to ✓, and a square one bursts. */
export function MomentCoin({ level }: { level: MomentLevel }) {
    return (
        <span className={styles.moment} data-level={level} style={TIMING} aria-hidden="true">
            <span className={styles.glow} />
            <span className={styles.coin}>
                <span className={`${styles.face} ${styles.front}`}><Mark path={LOGO_RUPEE} width={34} /></span>
                <span className={`${styles.face} ${styles.back}`}><Mark path={LOGO_TICK} width={44} /></span>
            </span>
            {level === 'square' && SPARKS.map((spark) => (
                <i
                    key={`${spark.x},${spark.y}`}
                    className={styles.spark}
                    data-bright={spark.bright || undefined}
                    style={{ '--x': `${spark.x}px`, '--y': `${spark.y}px`, '--size': `${spark.size}px`, '--delay': `${spark.delay}ms` } as CSSProperties}
                />
            ))}
        </span>
    );
}
