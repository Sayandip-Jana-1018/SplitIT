import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { BodyTooLargeError, readJsonBody } from '@/lib/readJsonBody';
import { isPushEndpoint, removeWebPushSubscription, saveWebPushSubscription, validKeys, webPushPublicKey } from '@/lib/webPush';

/**
 * The website's own notifications (src/lib/webPush.ts): a browser, or SplitIT
 * on an iPhone's Home Screen, turns them on or off here.
 *
 * GET    — whether they are set up on this site, and the key to subscribe with.
 * POST   — keep this browser's subscription for the signed-in person.
 * DELETE — stop sending to this browser.
 */

const BODY_LIMIT = 4 * 1024;

const Endpoint = z.string().trim().min(1).max(2048).refine(isPushEndpoint, 'That is not a browser push service');

const Subscribe = z.object({
    endpoint: Endpoint,
    keys: z.object({
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
    }),
});

const Unsubscribe = z.object({ endpoint: Endpoint });

async function me() {
    const session = await auth();
    if (!session?.user?.email) return null;
    return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
}

async function body(request: Request): Promise<unknown> {
    try {
        return await readJsonBody(request, BODY_LIMIT);
    } catch (error) {
        if (error instanceof BodyTooLargeError) throw error;
        return null;
    }
}

export async function GET() {
    const user = await me();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const publicKey = await webPushPublicKey();
    return NextResponse.json({ enabled: publicKey !== null, publicKey });
}

export async function POST(request: Request) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!(await webPushPublicKey())) return NextResponse.json({ error: 'Notifications are not set up on this site yet' }, { status: 503 });
        const parsed = Subscribe.safeParse(await body(request));
        if (!parsed.success || !validKeys(parsed.data.keys)) {
            return NextResponse.json({ error: 'This browser sent a subscription that cannot be used' }, { status: 400 });
        }
        await saveWebPushSubscription(user.id, { ...parsed.data, userAgent: request.headers.get('user-agent') });
        return NextResponse.json({ on: true });
    } catch (error) {
        if (error instanceof BodyTooLargeError) return NextResponse.json({ error: 'Too large' }, { status: 413 });
        logger.error('Turning on web notifications failed', { err: error });
        return NextResponse.json({ error: 'Could not turn on notifications' }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    try {
        const user = await me();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = Unsubscribe.safeParse(await body(request));
        if (!parsed.success) return NextResponse.json({ error: 'Which browser?' }, { status: 400 });
        await removeWebPushSubscription(user.id, parsed.data.endpoint);
        return NextResponse.json({ on: false });
    } catch (error) {
        if (error instanceof BodyTooLargeError) return NextResponse.json({ error: 'Too large' }, { status: 413 });
        logger.error('Turning off web notifications failed', { err: error });
        return NextResponse.json({ error: 'Could not turn off notifications' }, { status: 500 });
    }
}
