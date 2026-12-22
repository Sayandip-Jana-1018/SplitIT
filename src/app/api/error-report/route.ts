import { NextResponse } from 'next/server';
import { z } from 'zod';
import { reportFromPage } from '@/lib/errorReports/server';

const MAX_BODY_BYTES = 16 * 1024;

const reportSchema = z.object({
    name: z.string().max(80),
    message: z.string().max(1_000),
    stack: z.string().max(8_000),
    page: z.string().max(300),
    build: z.string().max(40),
    installed: z.boolean(),
    handled: z.boolean(),
});

/** The site's own address, when the request came from one of its pages. */
function ownPage(req: Request): string | null {
    const origin = req.headers.get('origin');
    try {
        return origin && new URL(origin).host === req.headers.get('host') ? origin : null;
    } catch {
        return null;
    }
}

// POST /api/error-report — where a page that broke says so (lib/errorReports/browser.ts). It is
// cleaned here again, because anyone can post here, and passed on to Sentry a limited number of
// times an hour. The answer is the same whether or not it was.
export async function POST(req: Request) {
    const site = ownPage(req);
    if (!site) return new NextResponse(null, { status: 403 });

    const text = await req.text().catch(() => '');
    if (text.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 });

    let body: unknown;
    try {
        body = JSON.parse(text);
    } catch {
        return new NextResponse(null, { status: 400 });
    }
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) return new NextResponse(null, { status: 400 });

    reportFromPage(parsed.data, site, req.headers.get('user-agent'));
    return new NextResponse(null, { status: 204 });
}
