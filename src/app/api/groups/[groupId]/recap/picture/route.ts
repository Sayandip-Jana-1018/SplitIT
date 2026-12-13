import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { drawRecap } from '@/lib/services/recapPicture';

// GET /api/groups/[groupId]/recap/picture?trip=&amounts=hidden&palette= — a trip's recap as one
// portrait PNG, for someone in its group to share.
export async function GET(req: Request, { params }: { params: Promise<{ groupId: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const { groupId } = await params;
        return (await drawRecap(user.id, groupId, new URL(req.url).searchParams)) ?? NextResponse.json({ error: 'Trip not found' }, { status: 404 });
    } catch (error) {
        logger.error('Trip recap picture failed', { err: error });
        return NextResponse.json({ error: 'Could not draw the picture' }, { status: 500 });
    }
}
