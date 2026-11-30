import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { PersonalEdit } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { editPersonal, removePersonal } from '@/lib/services/personal';

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

// PATCH /api/personal/:id — changes one of yours; only what's sent changes.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = PersonalEdit.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the amount and what it was for' }, { status: 400 });
        const { id } = await params;
        const outcome = await editPersonal(user.id, id, parsed.data);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        return NextResponse.json(outcome.value);
    } catch (error) {
        logger.error('Personal edit failed', { err: error });
        return NextResponse.json({ error: 'Could not save that change' }, { status: 500 });
    }
}

// DELETE /api/personal/:id — deletes one of yours.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const { id } = await params;
        const outcome = await removePersonal(user.id, id);
        if (!outcome.ok) return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
        return new NextResponse(null, { status: 204 });
    } catch (error) {
        logger.error('Personal delete failed', { err: error });
        return NextResponse.json({ error: 'Could not delete it' }, { status: 500 });
    }
}
