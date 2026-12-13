/**
 * What someone chose about their progress, kept in User.progress: turned off or not, which coin
 * finish they wear, whether their groups may see their badges, and the last level whose turn of the
 * coin they've seen. What they earned is never kept here: it is counted (src/lib/habitCount.ts).
 */
import { isFinish, type FinishId } from '@/lib/finishes';

export interface ProgressChoices {
    off: boolean;
    finish: FinishId;
    showBadges: boolean;
    seen: number;
}

/** Reads them whatever shape an older version, or nobody yet, left there. */
export function choicesOf(value: unknown): ProgressChoices {
    const kept = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
    return {
        off: kept.off === true,
        finish: isFinish(kept.finish) ? kept.finish : 'classic',
        showBadges: kept.showBadges === true,
        seen: typeof kept.seen === 'number' && Number.isInteger(kept.seen) && kept.seen > 1 ? kept.seen : 1,
    };
}

/** The finish their coins wear: the classic one while it's all turned off. */
export function wornFinish(value: unknown): FinishId {
    const { off, finish } = choicesOf(value);
    return off ? 'classic' : finish;
}
