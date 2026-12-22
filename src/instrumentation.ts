import type { Instrumentation } from 'next';

/**
 * Runs once when a Next.js server process starts.
 * https://nextjs.org/docs/app/guides/instrumentation
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return;

    const { onLoggedError } = await import('./lib/logger');
    const { isReported, reportFailure } = await import('./lib/errorReports/server');
    // Routes catch their own errors, log them and answer 500, so the log is where errors are found.
    onLoggedError((doing, fields, requestId) => {
        // The access log's own line for a request that failed; the reason is a line of its own.
        if (doing === 'request') return;
        reportFailure({ doing, error: fields.err, requestId });
    });

    const { startRequestLog } = await import('./lib/observability/requestLog');
    // A route that answered 500 without logging why.
    startRequestLog(({ requestId, route }) => {
        if (!isReported(requestId)) reportFailure({ doing: `${route} answered 500 without saying why`, route, requestId });
    });

    const { warmRateLimiter } = await import('./lib/rateLimit');
    warmRateLimiter();
}

/** What nothing caught: Next.js calls this for an error in a page, a route or the proxy. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return;
    const { trace } = await import('@opentelemetry/api');
    const { reportUncaught } = await import('./lib/errorReports/server');
    // "/app/(app)/groups/[groupId]/page" → "/groups/[groupId]"
    const path = context.routePath.replace(/^\/app(?=\/)/, '').replace(/\/(route|page)$/, '').replace(/\/\([^/]+\)/g, '') || '/';
    const route = `${request.method} ${path}`;
    await reportUncaught({
        doing: `${route} failed`,
        error,
        route,
        requestId: trace.getActiveSpan()?.spanContext().traceId,
    });
};
