import { requireCaller, v1Error, v1Json } from '@/lib/apiV1';
import { logger } from '@/lib/logger';
import { groupBadges } from '@/lib/services/habits';

/**
 * GET /api/v1/groups/:groupId/badges: the badges members chose to show in this group (Phase 7 step
 * 4), never anyone's points, level, streak or what they owe. 404 for a group you aren't in.
 */
export async function GET(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const { groupId } = await params;
    try {
        const badges = await groupBadges(auth.caller.userId, groupId);
        return badges ? v1Json(badges) : v1Error('That group isn’t one of yours.', 404, 'not_found');
    } catch (error) {
        logger.error('Phone group badges failed', { err: error });
        return v1Error('Couldn’t load the badges. Try again.', 500, 'server_error');
    }
}
