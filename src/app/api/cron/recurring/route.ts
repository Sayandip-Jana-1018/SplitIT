import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { addDue } from '@/lib/services/recurring';

/**
 * GET /api/cron/recurring — adds every recurring expense due today (Phase 6
 * step 4). Vercel's cron calls it each morning (vercel.json: 00:30 UTC, 06:00
 * in India) with `Authorization: Bearer <CRON_SECRET>`; nothing else may.
 * Without CRON_SECRET it refuses everyone (repeats are still added when
 * people open their list or their phone syncs).
 */
export const maxDuration = 60;

function authorised(header: string | null): boolean {
    const secret = process.env.CRON_SECRET;
    if (!secret || !header) return false;
    const expected = Buffer.from(`Bearer ${secret}`);
    const given = Buffer.from(header);
    return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
    if (!process.env.CRON_SECRET) return NextResponse.json({ error: 'Not set up' }, { status: 503 });
    if (!authorised(request.headers.get('authorization'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const started = Date.now();
    const result = await addDue();
    logger.info('Recurring expenses added', { ...result, ms: Date.now() - started });
    return NextResponse.json(result);
}
