import { requireCaller, v1Error } from '@/lib/apiV1';
import { logger } from '@/lib/logger';
import { drawRecap } from '@/lib/services/recapPicture';

/**
 * GET /api/v1/groups/:groupId/recap/picture?trip=&amounts=hidden&palette=: a trip's recap as one
 * portrait PNG, for the phone to share. The phone tells the story from its own copy; only the
 * picture is drawn here.
 */
export async function GET(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const { groupId } = await params;
    try {
        return (await drawRecap(auth.caller.userId, groupId, new URL(request.url).searchParams)) ?? v1Error('That trip isn’t here.', 404, 'not_found');
    } catch (error) {
        logger.error('Phone recap picture failed', { err: error });
        return v1Error('Couldn’t draw the picture. Try again.', 500, 'server_error');
    }
}
