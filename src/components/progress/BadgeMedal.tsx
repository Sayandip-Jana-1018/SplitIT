import { ArrowRightLeft, CalendarCheck, CalendarHeart, HeartHandshake, ListChecks, ReceiptText, Sprout, Trophy, Zap, type LucideIcon } from 'lucide-react';
import { LOGO_VIEWBOX } from '@/lib/brand';
import { MEDAL, RING, ringLeft } from '@/lib/medal';
import type { BadgeId } from '@/lib/progress';
import { FinishCoin } from './LevelCoin';
import styles from './progress.module.css';

const ICONS: Record<BadgeId, LucideIcon> = {
    first: Sprout,
    paid: ArrowRightLeft,
    quick: Zap,
    receipts: ReceiptText,
    days: CalendarCheck,
    friend: HeartHandshake,
    month: CalendarHeart,
    quarter: Trophy,
    quests: ListChecks,
};

/** A badge, struck like the logo's coin once it's earned; until then, a ring that fills as it comes closer. */
export function BadgeMedal({ id, size, have, need, earned }: Readonly<{ id: string; size: number; have: number; need: number; earned: boolean }>) {
    const Icon = ICONS[id as BadgeId] ?? Sprout;
    const icon = <Icon size={Math.round(size * 0.36)} strokeWidth={2.2} aria-hidden="true" />;
    if (earned) return <FinishCoin finish="classic" size={size} className={styles.badge}>{icon}</FinishCoin>;
    const { centre, face } = MEDAL;
    return (
        <span className={styles.locked} style={{ width: size, height: size }}>
            <svg viewBox={LOGO_VIEWBOX} aria-hidden="true">
                <circle cx={centre} cy={centre} r={face} className={styles.lockedFace} />
                <circle cx={centre} cy={centre} r={RING.radius} fill="none" strokeWidth={RING.width} className={styles.track} />
                {have > 0 && (
                    <circle
                        cx={centre}
                        cy={centre}
                        r={RING.radius}
                        fill="none"
                        strokeWidth={RING.width}
                        strokeLinecap="round"
                        strokeDasharray={RING.length}
                        strokeDashoffset={ringLeft(have, need)}
                        transform={`rotate(-90 ${centre} ${centre})`}
                        className={styles.ring}
                    />
                )}
            </svg>
            <span className={styles.mark}>{icon}</span>
        </span>
    );
}
