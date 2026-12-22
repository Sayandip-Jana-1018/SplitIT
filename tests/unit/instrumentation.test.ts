import { trace } from '@opentelemetry/api';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestError, register } from '@/instrumentation';
import { forgetReports } from '@/lib/errorReports/server';
import { logger, onLoggedError } from '@/lib/logger';

vi.mock('@/lib/rateLimit', () => ({ warmRateLimiter: vi.fn() }));

const values: string[] = [];
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A request as Next.js runs it: everything inside happens in its span. */
async function request(status: number, handler: () => void) {
    trace.getTracer('next.js').startActiveSpan('request', (span) => {
        handler();
        span.setAttributes({ 'next.span_type': 'BaseServer.handleRequest', 'next.route': '/api/me', 'http.method': 'GET', 'http.status_code': status });
        span.end();
    });
    await settled();
}

/** What the browser tests can't show: that each way of failing is reported, and only once. */
describe('the server’s start', () => {
    beforeAll(async () => {
        vi.stubEnv('NEXT_RUNTIME', 'nodejs');
        vi.stubEnv('ERROR_REPORTS_DSN', 'https://publickey@sentry.test/42');
        vi.stubGlobal('fetch', vi.fn(async (_: string, init: RequestInit) => {
            values.push(JSON.parse(String(init.body).split('\n')[2]).exception.values[0].value);
            return new Response();
        }));
        vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        vi.spyOn(process.stdout, 'write').mockReturnValue(true);
        await register();
    });
    beforeEach(() => {
        values.length = 0;
        forgetReports();
    });
    afterAll(() => {
        onLoggedError(undefined);
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('reports an error a route caught, once, though the request then answers 500', async () => {
        await request(500, () => logger.error('Failed to fetch user', { err: new Error('down') }));
        expect(values).toEqual(['Failed to fetch user: down']);
    });

    it('reports a 500 that nothing explained', async () => {
        await request(500, () => undefined);
        expect(values).toEqual(['GET /api/me answered 500 without saying why']);
    });

    it('reports nothing for a request that went well', async () => {
        await request(200, () => logger.warn('Slow'));
        expect(values).toEqual([]);
    });

    it('reports what nothing caught, by the page’s own path', async () => {
        const context = { routerKind: 'App Router', routePath: '/app/(app)/groups/[groupId]/page', routeType: 'render', renderSource: 'react-server-components', revalidateReason: undefined, renderType: 'dynamic' } as const;
        await onRequestError(new Error('down'), { path: '/groups/secret-id?x=1', method: 'GET', headers: { cookie: 'secret' } }, context);
        expect(values).toEqual(['GET /groups/[groupId] failed: down']);
    });
});
