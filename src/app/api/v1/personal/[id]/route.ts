import { NextResponse } from 'next/server';
import { readV1Body, requireCaller, v1Error, v1Json } from '@/lib/apiV1';
import { PersonalEdit } from '@/lib/contract/v1';
import { logger } from '@/lib/logger';
import { editPersonal, removePersonal } from '@/lib/services/personal';

/** PATCH /api/v1/personal/:id: changes one of yours; only what's sent changes. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const body = await readV1Body(request, PersonalEdit);
    if (!body.ok) return body.response;
    const { id } = await params;
    try {
        const outcome = await editPersonal(auth.caller.userId, id, body.data);
        return outcome.ok ? v1Json(outcome.value) : v1Error(outcome.error, outcome.status, outcome.code);
    } catch (error) {
        logger.error('Phone personal edit failed', { err: error });
        return v1Error('Couldn’t save that change. Try again.', 500, 'server_error');
    }
}

/** DELETE /api/v1/personal/:id: deletes one of yours. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const { id } = await params;
    try {
        const outcome = await removePersonal(auth.caller.userId, id);
        return outcome.ok ? new NextResponse(null, { status: 204 }) : v1Error(outcome.error, outcome.status, outcome.code);
    } catch (error) {
        logger.error('Phone personal delete failed', { err: error });
        return v1Error('Couldn’t delete that. Try again.', 500, 'server_error');
    }
}
