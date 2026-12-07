import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { RecurringEdit } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { deleteRecurring, editRecurring } from '@/lib/services/recurring';

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

// PATCH /api/recurring/:id — change, pause or resume a repeat you set up (or one in a group you own).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = RecurringEdit.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the amount' }, { status: 400 });
        const { id } = await params;
        const outcome = await editRecurring(user.id, id, parsed.data);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        return NextResponse.json(outcome.value);
    } catch (error) {
        logger.error('Recurring edit failed', { err: error });
        return NextResponse.json({ error: 'Could not save that change' }, { status: 500 });
    }
}

// DELETE /api/recurring/:id — stop it for good; the expenses it added stay.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const { id } = await params;
        const outcome = await deleteRecurring(user.id, id);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        return NextResponse.json(outcome.value);
    } catch (error) {
        logger.error('Recurring delete failed', { err: error });
        return NextResponse.json({ error: 'Could not delete it' }, { status: 500 });
    }
}
