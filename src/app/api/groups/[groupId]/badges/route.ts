import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { groupBadges } from '@/lib/services/habits';

// GET /api/groups/[groupId]/badges — the badges members chose to show in this group (Phase 7 step
// 4), for the Members tab: never anyone's points, level, streak or what they owe.
export async function GET(_req: Request, { params }: { params: Promise<{ groupId: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        const { groupId } = await params;
        const badges = user && (await groupBadges(user.id, groupId));
        return badges ? NextResponse.json(badges) : NextResponse.json({ error: 'Group not found' }, { status: 404 });
    } catch (error) {
        logger.error('Group badges failed', { err: error });
        return NextResponse.json({ error: 'Could not load the badges' }, { status: 500 });
    }
}
