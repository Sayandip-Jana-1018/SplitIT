import { recapPicture } from '@/lib/recapPicture';
import { groupRecap } from '@/lib/services/recap';
import { formatCurrency } from '@/lib/utils';

/**
 * A trip's recap drawn as one portrait PNG, for someone in its group to share: the website's
 * (GET /api/groups/:groupId/recap/picture) and the phone's (the same under /api/v1). Both ask for it
 * the same way: `trip`, `amounts=hidden` and `palette`. Null when there's nothing to draw: no such
 * group or trip, not yours to see, or no bill yet.
 */
export async function drawRecap(userId: string, groupId: string, query: URLSearchParams): Promise<Response | null> {
    const found = await groupRecap(userId, groupId, query.get('trip'));
    if (!found?.recap) return null;
    const picture = await recapPicture({
        title: found.trip.title,
        emoji: found.group.emoji,
        recap: found.recap,
        names: found.names,
        hideAmounts: query.get('amounts') === 'hidden',
        palette: query.get('palette'),
        money: formatCurrency,
    });
    // Drawn here rather than while it streams, so a picture that can't be drawn is an answer and not half a file.
    return new Response(await picture.arrayBuffer(), { headers: picture.headers });
}
