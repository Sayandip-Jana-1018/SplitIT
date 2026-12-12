import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { HabitsChange } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { habitsOf, setHabits } from '@/lib/services/habits';

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

const signedOut = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

// GET /api/habits — your points, weekly streak and what earned them (Phase 7 step 3). Only yours.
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

// PATCH /api/habits — { on }: turns the counting on or off for yourself.
export async function PATCH(request: Request) {
    try {
        const user = await me();
        if (!user) return signedOut();
        const parsed = HabitsChange.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: 'Say whether to turn it on or off' }, { status: 400 });
        const habits = await setHabits(user.id, parsed.data.on);
        return habits ? NextResponse.json(habits) : signedOut();
    } catch (error) {
        logger.error('Habits change failed', { err: error });
        return NextResponse.json({ error: 'Could not save that' }, { status: 500 });
    }
}
