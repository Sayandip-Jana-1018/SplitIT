import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { NewRecurring } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { createRecurring, listRecurring } from '@/lib/services/recurring';

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

// GET /api/recurring — your repeats and those in your groups (Phase 6 step 4), anything due
// added first, and expenses that look like they repeat.
export async function GET() {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json(await listRecurring(user.id));
    } catch (error) {
        logger.error('Recurring list failed', { err: error });
        return NextResponse.json({ error: 'Could not load your repeats' }, { status: 500 });
    }
}

// POST /api/recurring — a new repeat (a suggestion taken up); the same clientId again finds it (200).
export async function POST(request: Request) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = NewRecurring.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the amount, the day and how often' }, { status: 400 });
        const outcome = await createRecurring(user.id, parsed.data);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        return NextResponse.json(outcome.value, { status: outcome.value.replayed ? 200 : 201 });
    } catch (error) {
        logger.error('Recurring save failed', { err: error });
        return NextResponse.json({ error: 'Could not set that up' }, { status: 500 });
    }
}
