import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { recapPicture } from '@/lib/recapPicture';
import { groupRecap } from '@/lib/services/recap';
import { formatCurrency } from '@/lib/utils';

// GET /api/groups/[groupId]/recap/picture?trip=&amounts=hidden&palette= — a trip's recap as one
// portrait PNG, for someone in its group to share.
export async function GET(req: Request, { params }: { params: Promise<{ groupId: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const { groupId } = await params;
        const query = new URL(req.url).searchParams;
        const found = await groupRecap(user.id, groupId, query.get('trip'));
        if (!found?.recap) return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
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
        return new NextResponse(await picture.arrayBuffer(), { headers: picture.headers });
    } catch (error) {
        logger.error('Trip recap picture failed', { err: error });
        return NextResponse.json({ error: 'Could not draw the picture' }, { status: 500 });
    }
}
