import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const takeAiQuota = vi.fn();
vi.mock('@/lib/aiQuota', () => ({ takeAiQuota: (...args: unknown[]) => takeAiQuota(...args) }));

const { modelJson, scanFromModel, scanReceipt } = await import('@/lib/services/receiptScan');

const fetchMock = vi.fn();
const PHOTO = 'data:image/jpeg;base64,' + 'A'.repeat(400);

/** A bill as the models read the sample on 2026-11-21: six items, GST and a service charge, ₹2,233 printed. */
const BILL = {
    merchant: 'SPICE ROUTE KITCHEN',
    date: '2026-11-14',
    items: [
        { name: 'Paneer Tikka', quantity: 1, price: 320 },
        { name: 'Butter Naan', quantity: 4, price: 240 },
        { name: 'Dal Makhani', quantity: 1, price: 280 },
        { name: 'Chicken Biryani', quantity: 2, price: 700 },
        { name: 'Fresh Lime Soda', quantity: 3, price: 270 },
        { name: 'Gulab Jamun', quantity: 2, price: 220 },
    ],
    subtotal: 2030,
    taxes: { 'Service Charge 5%': 101.5, 'CGST 2.5%': 50.75, 'SGST 2.5%': 50.75, 'Round Off': 0 },
    total: 2233,
    currency: 'INR',
    category: 'food',
    confidence: 0.99,
    notes: null,
};

const gemini = (body: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof body === 'string' ? body : JSON.stringify(body) }] } }] }), { status: 200 });
const modelOf = (call: unknown[]) => /models\/([^:]+):/.exec(String(call[0]))?.[1];

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    takeAiQuota.mockResolvedValue({ ok: true });
});

afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe('scanFromModel', () => {
    it('turns rupees into paise, keeps the printed total, and drops a charge of nothing', () => {
        const scan = scanFromModel(BILL);
        expect(scan.total).toBe(223_300);
        expect(scan.subtotal).toBe(203_000);
        expect(scan.items).toHaveLength(6);
        expect(scan.items[1]).toEqual({ name: 'Butter Naan', quantity: 4, price: 24_000 });
        expect(scan.taxes).toEqual({ 'Service Charge 5%': 10_150, 'CGST 2.5%': 5_075, 'SGST 2.5%': 5_075 });
        expect(scan.notes).toBeNull();
    });

    it('says so when the items and taxes are far from the printed total, and keeps the printed one', () => {
        const scan = scanFromModel({ ...BILL, total: 3000 });
        expect(scan.total).toBe(300_000);
        expect(scan.notes).toMatch(/come to ₹2,233.*total is ₹3,000/);
    });

    it('adds up the items when no total could be read', () => {
        const scan = scanFromModel({ ...BILL, total: 0, taxes: {} });
        expect(scan.total).toBe(203_000);
    });

    it('trusts nothing it is handed: odd items, dates, currencies and confidences', () => {
        const scan = scanFromModel({ items: [null, 'x', { name: '', price: '45.5' }], date: '14/11/2026', currency: 'rupees', confidence: 7, merchant: '  ' });
        expect(scan.items).toEqual([{ name: 'Unknown item', quantity: 1, price: 4_550 }]);
        expect(scan.date).toBeNull();
        expect(scan.currency).toBe('INR');
        expect(scan.confidence).toBe(1);
        expect(scan.merchant).toBeNull();
    });
});

describe('scanFromModel, on what bills really print', () => {
    it('reads amounts written as a bill prints them, with signs, commas and /-', () => {
        const scan = scanFromModel({ items: [{ name: 'Thali', quantity: 2, price: '₹1,250.00' }], charges: [{ name: 'GST', amount: 'Rs. 62.50' }], total: 'Rs.1,312.50/-' });
        expect(scan.items[0].price).toBe(125_000);
        expect(scan.taxes).toEqual({ GST: 6_250 });
        expect(scan.total).toBe(131_250);
        expect(scan.notes).toBeNull();
    });

    it('takes a discount off, whether it is listed as a charge or among the items', () => {
        const asCharge = scanFromModel({ items: [{ name: 'Thali', quantity: 1, price: 300 }], charges: [{ name: 'Disc 10%', amount: -30 }], total: 270 });
        expect(asCharge).toMatchObject({ total: 27_000, taxes: { 'Disc 10%': -3_000 }, notes: null });
        const asItem = scanFromModel({ items: [{ name: 'Thali', quantity: 1, price: 300 }, { name: 'Discount', quantity: 1, price: -30 }], charges: [], total: 270 });
        expect(asItem).toMatchObject({ items: [{ name: 'Thali' }], taxes: { Discount: -3_000 }, notes: null });
    });

    it('adds up two charges of one name, and skips what is no charge at all', () => {
        const scan = scanFromModel({ items: [], charges: [{ name: 'GST', amount: 10 }, null, { amount: 5 }, { name: 'GST', amount: 2.5 }, { name: 'Round Off', amount: 0 }], total: 100 });
        expect(scan.taxes).toEqual({ GST: 1_250, 'Other charges': 500 });
    });

    it('keeps an Indian bill in rupees, whatever sign the model thought it saw', () => {
        expect(scanFromModel({ ...BILL, currency: 'JPY', country: 'in' }).currency).toBe('INR');
        expect(scanFromModel({ ...BILL, currency: null, country: null }).currency).toBe('INR');
        expect(scanFromModel({ ...BILL, currency: 'AED', country: 'AE' }).currency).toBe('AED');
    });
});

describe('modelJson', () => {
    it('reads JSON in code fences, and refuses anything that is not an object', () => {
        expect(modelJson('```json\n{"total": 5}\n```')).toEqual({ total: 5 });
        expect(modelJson('[1, 2]')).toBeNull();
        expect(modelJson('the total is 5')).toBeNull();
    });
});

describe('scanReceipt', () => {
    it('reads the bill with the quick model first, sending the photo inline', async () => {
        fetchMock.mockResolvedValue(gemini(BILL));

        const outcome = await scanReceipt('user-1', PHOTO);

        expect(outcome).toMatchObject({ ok: true, scan: { total: 223_300 } });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(modelOf(fetchMock.mock.calls[0])).toBe('gemini-3.5-flash-lite');
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(sent.contents[0].parts[0]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'A'.repeat(400) } });
        expect(sent.generationConfig.responseMimeType).toBe('application/json');
        expect(takeAiQuota).toHaveBeenCalledWith('receipt', 'user-1');
    });

    const busy = () => new Response('{}', { status: 503 });
    const asked = () => fetchMock.mock.calls.map(modelOf);

    it('asks the next model when one finds no total, or is busy, or is gone', async () => {
        fetchMock
            .mockResolvedValueOnce(gemini({ ...BILL, total: 0, items: [] }))
            .mockResolvedValueOnce(busy())
            .mockResolvedValueOnce(new Response('{}', { status: 404 }))
            .mockResolvedValueOnce(gemini(BILL));

        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: true, scan: { total: 223_300 } });
        expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash-preview']);
    });

    it('starts with GEMINI_RECEIPT_MODEL when it is set', async () => {
        vi.stubEnv('GEMINI_RECEIPT_MODEL', 'gemini-next');
        fetchMock.mockResolvedValueOnce(busy()).mockResolvedValueOnce(gemini(BILL));
        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: true });
        expect(asked()).toEqual(['gemini-next', 'gemini-3.5-flash-lite']);
    });

    it('asks for a second look when a reading does not add up, and takes the one that does', async () => {
        const misread = { ...BILL, items: BILL.items.slice(0, 2) };
        fetchMock.mockResolvedValueOnce(gemini(misread)).mockResolvedValueOnce(gemini(BILL));
        const outcome = await scanReceipt('user-1', PHOTO);
        expect(outcome).toMatchObject({ ok: true, scan: { notes: null } });
        expect(outcome.ok && outcome.scan.items).toHaveLength(6);
    });

    it('settles on a total two models agree on, and says the items are to be checked', async () => {
        const misread = { ...BILL, items: BILL.items.slice(0, 2) };
        fetchMock.mockImplementation(async () => gemini(misread));
        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: true, scan: { total: 223_300, notes: expect.stringMatching(/check the items/) } });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('says the bill could not be read once two models have found no total', async () => {
        fetchMock.mockImplementation(async () => gemini('not json'));
        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: false, status: 422, code: 'unreadable' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    describe('against the clock', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        /** A model that never answers, until it is let go. */
        const silent = (_url: unknown, init: RequestInit) => new Promise<Response>((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });

        it('asks another model beside a slow one, and lets the slow one go', async () => {
            fetchMock.mockImplementationOnce(silent).mockImplementationOnce(async () => gemini(BILL));
            const outcome = scanReceipt('user-1', PHOTO);
            await vi.advanceTimersByTimeAsync(5_900);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(200);
            expect(await outcome).toMatchObject({ ok: true, scan: { total: 223_300 } });
            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
        });

        it('gives up at 25 seconds when nobody answers', async () => {
            fetchMock.mockImplementation(silent);
            const outcome = scanReceipt('user-1', PHOTO);
            await vi.advanceTimersByTimeAsync(25_000);
            expect(await outcome).toMatchObject({ ok: false, status: 504, code: 'timeout' });
        });

        it('waits 8 seconds at most for a better reading than the one it has', async () => {
            fetchMock.mockImplementationOnce(async () => gemini({ ...BILL, items: BILL.items.slice(0, 2) })).mockImplementation(silent);
            const outcome = scanReceipt('user-1', PHOTO);
            await vi.advanceTimersByTimeAsync(8_100);
            expect(await outcome).toMatchObject({ ok: true, scan: { total: 223_300 } });
        });

        it('with every model busy, pauses, asks once more, and only then says busy', async () => {
            fetchMock.mockImplementation(async () => busy());
            const outcome = scanReceipt('user-1', PHOTO);
            await vi.advanceTimersByTimeAsync(1_900);
            expect(fetchMock).toHaveBeenCalledTimes(4);
            await vi.advanceTimersByTimeAsync(200);
            expect(await outcome).toMatchObject({ ok: false, status: 503, code: 'busy', retryAfterSeconds: 5 });
            expect(fetchMock).toHaveBeenCalledTimes(6);
        });

        it('reads the bill when the busy moment has passed', async () => {
            for (let i = 0; i < 4; i += 1) fetchMock.mockImplementationOnce(async () => busy());
            fetchMock.mockImplementation(async () => gemini(BILL));
            const outcome = scanReceipt('user-1', PHOTO);
            await vi.advanceTimersByTimeAsync(2_100);
            expect(await outcome).toMatchObject({ ok: true, scan: { total: 223_300 } });
        });
    });

    it('refuses what is not a photo, or too large, before spending the allowance', async () => {
        expect(await scanReceipt('user-1', 'data:image/gif;base64,AAAA')).toMatchObject({ ok: false, status: 400, code: 'invalid_image' });
        expect(await scanReceipt('user-1', 'data:image/jpeg;base64,' + 'A'.repeat(4_000_000))).toMatchObject({ ok: false, status: 413 });
        expect(takeAiQuota).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('stops at the allowance, pointing to on-device scanning', async () => {
        takeAiQuota.mockResolvedValue({ ok: false, status: 429, error: 'You’ve used today’s AI scans.', retryAfterSeconds: 3600 });
        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: false, status: 429, code: 'ai_limit', retryAfterSeconds: 3600, error: expect.stringMatching(/On-device/) });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not call an OpenAI account out of credit busy (the scan that failed on 11-13)', async () => {
        vi.stubEnv('GEMINI_API_KEY', '');
        vi.stubEnv('OPENAI_API_KEY', 'sk-test');
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 'insufficient_quota' } }), { status: 429 }));

        const outcome = await scanReceipt('user-1', PHOTO);

        expect(outcome).toMatchObject({ ok: false, status: 502, code: 'ai_unavailable', error: expect.stringMatching(/On-device scanning still works/) });
        expect(String(fetchMock.mock.calls[0][0])).toContain('api.openai.com');
    });

    it('says AI scanning is not set up when there is no key at all', async () => {
        vi.stubEnv('GEMINI_API_KEY', '');
        expect(await scanReceipt('user-1', PHOTO)).toMatchObject({ ok: false, status: 503, code: 'ai_unavailable' });
    });
});
