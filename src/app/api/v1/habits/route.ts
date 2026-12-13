import { readV1Body, requireCaller, v1Error, v1Json } from '@/lib/apiV1';
import { HabitsChange } from '@/lib/contract/v1';
import { logger } from '@/lib/logger';
import { changeHabits, habitsOf } from '@/lib/services/habits';

const sessionOver = () => v1Error('Your session has ended. Sign in again.', 401, 'unauthenticated');

/** GET /api/v1/habits: your points, streak, level, quests and badges (Phase 7 steps 3 and 4). Only yours. */
export async function GET(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    try {
        const habits = await habitsOf(auth.caller.userId);
        return habits ? v1Json(habits) : sessionOver();
    } catch (error) {
        logger.error('Phone habits read failed', { err: error });
        return v1Error('Couldn’t count your points. Try again.', 500, 'server_error');
    }
}

/**
 * PATCH /api/v1/habits { on, finish, showBadges, seen }, any of them: turns it all on or off, chooses
 * your coin's finish, shows your badges in your groups, or notes the last level you saw.
 */
export async function PATCH(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const body = await readV1Body(request, HabitsChange);
    if (!body.ok) return body.response;
    try {
        const habits = await changeHabits(auth.caller.userId, body.data);
        if (habits === 'locked') return v1Error('That finish opens at a higher level.', 409, 'locked');
        return habits ? v1Json(habits) : sessionOver();
    } catch (error) {
        logger.error('Phone habits change failed', { err: error });
        return v1Error('Couldn’t save that. Try again.', 500, 'server_error');
    }
}
