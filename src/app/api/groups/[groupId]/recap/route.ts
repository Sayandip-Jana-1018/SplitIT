import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { groupRecap } from '@/lib/services/recap';

// GET /api/groups/[groupId]/recap?trip= — a trip's recap, for the website's story. The phone works
// the same thing out from its own copy of the group (src/lib/recap.ts, both).
export async function GET(req: Request, { params }: { params: Promise<{ groupId: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

        const { groupId } = await params;
        const found = await groupRecap(user.id, groupId, new URL(req.url).searchParams.get('trip'));
        if (!found) return NextResponse.json({ error: 'Trip not found' }, { status: 404 });
        return NextResponse.json({ ...found, currentUserId: user.id });
    } catch (error) {
        logger.error('Trip recap failed', { err: error });
        return NextResponse.json({ error: 'Could not load the recap' }, { status: 500 });
    }
}
