import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { NewPersonalExpense } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { addPersonal, listPersonal } from '@/lib/services/personal';
import { repeatPersonal } from '@/lib/services/recurring';

/** The signed-in person's id, or null. */
async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

// GET /api/personal — your personal expenses (Phase 6 step 3), newest first.
export async function GET() {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        return NextResponse.json({ expenses: await listPersonal(user.id) });
    } catch (error) {
        logger.error('Personal list failed', { err: error });
        return NextResponse.json({ error: 'Could not load your personal expenses' }, { status: 500 });
    }
}

// POST /api/personal — saves one; the same clientId sent again finds the one saved (200, replayed).
export async function POST(request: Request) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = NewPersonalExpense.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the amount and what it was for' }, { status: 400 });
        const outcome = await addPersonal(user.id, parsed.data);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        await repeatPersonal(user.id, parsed.data, outcome.value.expense);
        return NextResponse.json(outcome.value, { status: outcome.value.replayed ? 200 : 201 });
    } catch (error) {
        logger.error('Personal save failed', { err: error });
        return NextResponse.json({ error: 'Could not save it' }, { status: 500 });
    }
}
