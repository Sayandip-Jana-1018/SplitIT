import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recognize = vi.fn();
const terminate = vi.fn();
const createWorker = vi.fn();
vi.mock('tesseract.js', () => ({ createWorker }));

const { readOnDevice, readWithAi } = await import('@/lib/billScan');

const fetchMock = vi.fn();
const SCAN = { merchant: 'Sagar Ratna', total: 24_000, items: [], taxes: {}, currency: 'INR' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    createWorker.mockImplementation(async (_lang: string, _mode: unknown, options: { logger: (m: { status: string; progress: number }) => void }) => {
        options.logger({ status: 'loading tesseract core', progress: 1 });
        options.logger({ status: 'recognizing text', progress: 0.42 });
        return { recognize, terminate };
    });
});

afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('readWithAi', () => {
    it('sends the photo and hands back the bill', async () => {
        fetchMock.mockResolvedValue(reply(SCAN));
        expect(await readWithAi('data:image/jpeg;base64,AAAA')).toEqual({ ok: true, scan: SCAN });
        expect(fetchMock.mock.calls[0][0]).toBe('/api/receipt-scan');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ image: 'data:image/jpeg;base64,AAAA' });
    });

    it.each([
        ['busy', 'The AI is busy right now'],
        ['timeout', 'The AI is slow right now'],
        ['ai_limit', 'Today’s AI scans are used up'],
        ['ai_unavailable', 'The AI isn’t available right now'],
        ['unreadable', 'The AI found no total'],
        ['something_new', 'The AI scan didn’t work this time'],
    ])('says why the phone has to read it: %s', async (code, because) => {
        fetchMock.mockResolvedValue(reply({ error: 'As the server said.', code }, 503));
        expect(await readWithAi('x')).toEqual({ ok: false, because, error: 'As the server said.' });
    });

    it('copes with an answer that is no bill, and one that is no JSON', async () => {
        fetchMock.mockResolvedValueOnce(reply({}));
        expect(await readWithAi('x')).toMatchObject({ ok: false, error: expect.stringMatching(/didn’t work/) });
        fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
        expect(await readWithAi('x')).toMatchObject({ ok: false });
    });

    it('says the connection failed when it did', async () => {
        fetchMock.mockRejectedValue(new TypeError('Load failed'));
        expect(await readWithAi('x')).toMatchObject({ ok: false, because: 'Couldn’t reach the AI' });
    });

    const silent = (_url: unknown, init: RequestInit) => new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });

    it('stops waiting after 40 seconds', async () => {
        vi.useFakeTimers();
        fetchMock.mockImplementation(silent);
        const reading = readWithAi('x');
        await vi.advanceTimersByTimeAsync(40_000);
        expect(await reading).toMatchObject({ ok: false, because: 'The AI is slow right now' });
    });

    it('lets go when the person starts another scan', async () => {
        fetchMock.mockImplementation(silent);
        const stop = new AbortController();
        const reading = readWithAi('x', stop.signal);
        stop.abort();
        expect(await reading).toMatchObject({ ok: false });
        expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    });
});

describe('readOnDevice', () => {
    const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

    it('puts the label and its amount back on one row, and reads a misread ₹ as rupees', async () => {
        recognize.mockResolvedValue({ data: { text: '', blocks: [
            { paragraphs: [{ lines: [{ text: 'Olive Bistro', bbox: box(10, 10, 200, 40) }, { text: 'Grand total', bbox: box(10, 100, 200, 130) }] }] },
            { paragraphs: [{ lines: [{ text: '¥1,254.50', bbox: box(400, 101, 560, 131) }] }] },
        ] } });
        const progress = vi.fn();

        expect(await readOnDevice(new Blob(['photo']), progress)).toMatchObject({ amount: 125_450, currency: 'INR', merchant: 'Olive Bistro' });
        expect(progress.mock.calls).toEqual([[42]]);
        expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('uses the plain text when there are no boxes, and is null when there is no text', async () => {
        recognize.mockResolvedValueOnce({ data: { text: 'TOTAL 300.00', blocks: null } });
        expect(await readOnDevice(new Blob(['x']), vi.fn())).toMatchObject({ amount: 30_000 });
        recognize.mockResolvedValueOnce({ data: { text: ' \n', blocks: [] } });
        expect(await readOnDevice(new Blob(['x']), vi.fn())).toBeNull();
    });

    it('closes the reader when it fails', async () => {
        recognize.mockRejectedValue(new Error('out of memory'));
        await expect(readOnDevice(new Blob(['x']), vi.fn())).rejects.toThrow('out of memory');
        expect(terminate).toHaveBeenCalledTimes(1);
    });
});
