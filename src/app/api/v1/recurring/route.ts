import { readV1Body, requireCaller, v1Error, v1Json } from '@/lib/apiV1';
import { NewRecurring } from '@/lib/contract/v1';
import { logger } from '@/lib/logger';
import { createRecurring, listRecurring } from '@/lib/services/recurring';

/** GET /api/v1/recurring: your repeats and those in your groups (Phase 6 step 4), and suggestions. */
export async function GET(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    try {
        return v1Json(await listRecurring(auth.caller.userId));
    } catch (error) {
        logger.error('Phone recurring list failed', { err: error });
        return v1Error('Couldn’t load your repeats. Try again.', 500, 'server_error');
    }
}

/** POST /api/v1/recurring: a new repeat. 201 the first time; 200 with `replayed` for the same clientId. */
export async function POST(request: Request) {
    const auth = await requireCaller(request);
    if (!auth.ok) return auth.response;
    const body = await readV1Body(request, NewRecurring);
    if (!body.ok) return body.response;
    try {
        const outcome = await createRecurring(auth.caller.userId, body.data);
        if (!outcome.ok) return v1Error(outcome.error, outcome.status, outcome.code);
        return v1Json(outcome.value, outcome.value.replayed ? 200 : 201);
    } catch (error) {
        logger.error('Phone recurring save failed', { err: error });
        return v1Error('Couldn’t set that up. Try again.', 500, 'server_error');
    }
}
