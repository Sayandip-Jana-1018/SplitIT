import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { readJsonBody } from '@/lib/readJsonBody';
import { isPushEndpoint, sendWebPush } from '@/lib/webPush';

const Test = z.object({ endpoint: z.string().max(2048).refine(isPushEndpoint) });

// POST /api/push/web/test — one notification to this browser only, so the person sees it work.
export async function POST(request: Request) {
    try {
        const session = await auth();
        if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        const parsed = Test.safeParse(await readJsonBody(request, 4 * 1024).catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: 'Which browser?' }, { status: 400 });
        const sent = await sendWebPush(
            [user.id],
            { title: 'Notifications are on', body: 'You will hear about new expenses, payments and reminders here.', link: '/dashboard', type: 'test' },
            new Date(),
            parsed.data.endpoint,
        );
        if (sent === 0) return NextResponse.json({ error: 'The notification could not be delivered. Turn notifications off and on again.' }, { status: 502 });
        return NextResponse.json({ sent });
    } catch (error) {
        logger.error('Test web notification failed', { err: error });
        return NextResponse.json({ error: 'Could not send a test notification' }, { status: 500 });
    }
}
