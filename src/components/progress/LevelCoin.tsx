import { useId, type CSSProperties, type ReactNode } from 'react';
import { LOGO_VIEWBOX } from '@/lib/brand';
import type { FinishId } from '@/lib/finishes';
import { BEADS, LEVEL_TURN, MEDAL } from '@/lib/medal';
import { sparkRing } from '@/lib/moments';
import styles from './progress.module.css';

/** A coin seen face on, struck in a finish (themes/finishes.css), with what's put inside on its face. */
export function FinishCoin({ finish, size, children, className }: Readonly<{ finish: FinishId; size: number; children?: ReactNode; className?: string }>) {
    const id = useId();
    const { centre, rim, face, line } = MEDAL;
    return (
        <span className={`${styles.coin} ${className ?? ''}`} data-finish={finish} style={{ width: size, height: size }}>
            <svg viewBox={LOGO_VIEWBOX} aria-hidden="true">
                <defs>
                    <linearGradient id={`${id}rim`} x1="0.1" y1="0" x2="0.9" y2="1">
                        {[0, 0.4, 0.72, 1].map((offset, index) => <stop key={offset} offset={offset} style={{ stopColor: `var(--finish-${index + 1})` }} />)}
                    </linearGradient>
                    <radialGradient id={`${id}face`} cx="0.35" cy="0.3" r="0.8">
                        <stop offset="0" style={{ stopColor: 'var(--finish-face-1)' }} />
                        <stop offset="1" style={{ stopColor: 'var(--finish-face-2)' }} />
                    </radialGradient>
                </defs>
                <circle cx={centre} cy={centre} r={rim} fill={`url(#${id}rim)`} className={styles.rim} />
                {size >= 48 && <g className={styles.beads}>{BEADS.map((bead) => <circle key={`${bead.x},${bead.y}`} cx={bead.x} cy={bead.y} r={5} />)}</g>}
                <circle cx={centre} cy={centre} r={face} fill={`url(#${id}face)`} className={styles.faceDisc} />
                <circle cx={centre} cy={centre} r={line} fill="none" className={styles.line} />
            </svg>
            <span className={styles.mark}>{children}</span>
        </span>
    );
}

export interface CoinSide {
    level: number;
    finish: FinishId;
}

const COIN = 132;
const SPARKS = sparkRing(COIN / 2, 14);
const timing = (celebrate: boolean) => ({ '--delay-turn': `${celebrate ? LEVEL_TURN.delay : 0}ms`, '--turn': `${LEVEL_TURN.turn}ms`, '--burst': `${LEVEL_TURN.burst}ms` }) as CSSProperties;

/**
 * Your level on your coin. Given what it showed `before`, it turns over to what it shows now; a new
 * level adds a ring of sparks. Reduce Motion ends the turn at once, so it just shows the new side.
 */
export function LevelCoin({ now, before, celebrate }: Readonly<{ now: CoinSide; before: CoinSide | null; celebrate: boolean }>) {
    const side = ({ level, finish }: CoinSide) => (
        <FinishCoin finish={finish} size={COIN}>
            <span className={styles.level}>{level}</span>
        </FinishCoin>
    );
    return (
        // A new key starts the turn again.
        <span key={before ? `${before.level}${before.finish}-${now.level}${now.finish}` : 'still'} className={styles.stage} style={timing(celebrate)} data-turning={before ? '' : undefined} aria-hidden="true">
            {celebrate && <span className={styles.glow} />}
            <span className={styles.turner}>
                {before && <span className={styles.front}>{side(before)}</span>}
                <span className={before ? styles.back : styles.front}>{side(now)}</span>
            </span>
            {celebrate && SPARKS.map((spark) => (
                <i
                    key={`${spark.x},${spark.y}`}
                    className={styles.spark}
                    data-bright={spark.bright || undefined}
                    style={{ '--x': `${spark.x}px`, '--y': `${spark.y}px`, '--size': `${Math.min(9, spark.size)}px`, '--delay': `${spark.delay}ms` } as CSSProperties}
                />
            ))}
        </span>
    );
}
