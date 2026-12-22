import { trace } from '@opentelemetry/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRequestLog } from '@/lib/observability/requestLog';

const onFailed = vi.fn();
startRequestLog(onFailed);

/** What Next.js leaves on a request's span once it has answered. */
function answer(status: number, attributes: Record<string, string | boolean> = {}) {
    const span = trace.getTracer('next.js').startSpan('request', {
        attributes: { 'next.span_type': 'BaseServer.handleRequest', 'next.route': '/api/groups/[groupId]', 'http.method': 'GET', 'http.status_code': status, ...attributes },
    });
    span.end();
    return span.spanContext().traceId;
}

describe('the request log', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        onFailed.mockClear();
    });

    it('writes a line for each request, by its route and never its address', () => {
        const lines: string[] = [];
        vi.spyOn(process.stdout, 'write').mockImplementation((line) => { lines.push(String(line)); return true; });
        const requestId = answer(200, { 'http.target': '/api/groups/secret-id' });
        answer(200, { 'next.route': '/api/health/live' });
        answer(200, { 'next.bubble': true });
        expect(lines).toHaveLength(1);
        expect(JSON.parse(lines[0])).toMatchObject({ msg: 'request', level: 'info', requestId, method: 'GET', route: '/api/groups/[groupId]', status: 200 });
        expect(lines[0]).not.toContain('secret-id');
    });

    it('tells of a 500, and not of an answer the code chose', () => {
        vi.spyOn(process.stderr, 'write').mockReturnValue(true);
        vi.spyOn(process.stdout, 'write').mockReturnValue(true);
        const requestId = answer(500);
        for (const status of [200, 404, 502, 503]) answer(status);
        expect(onFailed.mock.calls).toEqual([[{ requestId, route: 'GET /api/groups/[groupId]' }]]);
    });
});
