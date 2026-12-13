import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { HabitsChange } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { changeHabits, habitsOf } from '@/lib/services/habits';

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

const signedOut = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

// GET /api/habits — your points, streak, level, quests and badges (Phase 7 steps 3 and 4). Only yours.
export async function GET() {
    try {
        const user = await me();
        const habits = user && (await habitsOf(user.id));
        return habits ? NextResponse.json(habits) : signedOut();
    } catch (error) {
        logger.error('Habits read failed', { err: error });
        return NextResponse.json({ error: 'Could not count your points' }, { status: 500 });
    }
}

// PATCH /api/habits — { on, finish, showBadges, seen }, any of them: turns it all on or off, chooses
// your coin's finish, shows your badges in your groups, or notes the last level you saw.
export async function PATCH(request: Request) {
    try {
        const user = await me();
        if (!user) return signedOut();
        const parsed = HabitsChange.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: 'Say what to change' }, { status: 400 });
        const habits = await changeHabits(user.id, parsed.data);
        if (habits === 'locked') return NextResponse.json({ error: 'That finish opens at a higher level' }, { status: 409 });
        return habits ? NextResponse.json(habits) : signedOut();
    } catch (error) {
        logger.error('Habits change failed', { err: error });
        return NextResponse.json({ error: 'Could not save that' }, { status: 500 });
    }
}
