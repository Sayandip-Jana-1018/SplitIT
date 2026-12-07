import { readV1Body, requireCaller, v1Error, v1Json } from '@/lib/apiV1';
import { NewPersonalExpense } from '@/lib/contract/v1';
import { logger } from '@/lib/logger';
import { addPersonal, listPersonal } from '@/lib/services/personal';
import { repeatPersonal } from '@/lib/services/recurring';

/** GET /api/v1/personal: your personal expenses (Phase 6 step 3), newest first. */
export async function GET(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    try {
        return v1Json({ expenses: await listPersonal(auth.caller.userId) });
    } catch (error) {
        logger.error('Phone personal list failed', { err: error });
        return v1Error('Couldn’t load your personal expenses. Try again.', 500, 'server_error');
    }
}

/**
 * POST /api/v1/personal: saves one. 201 the first time; 200 with `replayed: true` when the same
 * clientId (or the same captured payment) comes again, with nothing added.
 */
export async function POST(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const body = await readV1Body(request, NewPersonalExpense);
    if (!body.ok) return body.response;
    try {
        const outcome = await addPersonal(auth.caller.userId, body.data);
        if (!outcome.ok) return v1Error(outcome.error, outcome.status, outcome.code);
        await repeatPersonal(auth.caller.userId, body.data, outcome.value.expense);
        return v1Json(outcome.value, outcome.value.replayed ? 200 : 201);
    } catch (error) {
        logger.error('Phone personal save failed', { err: error });
        return v1Error('Couldn’t save that. It’s kept on your phone and will be sent again.', 500, 'server_error');
    }
}
