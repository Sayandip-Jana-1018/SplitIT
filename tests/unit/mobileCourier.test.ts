import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApi, type StoredSession } from '../../apps/mobile/src/api/client';
import { createCourier, RETRY_MS, type Kept, type Standing } from '../../apps/mobile/src/data/flush';
import { ME } from '../../apps/mobile/src/data/ledger';
import type { Change } from '../../apps/mobile/src/data/outbox';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const far = new Date(Date.now() + 60 * 60_000).toISOString();
const say = (id: string): Change => ({ kind: 'message', id, groupId: 'g1', body: { content: id, type: 'text' }, local: { id, groupId: 'g1', fromId: ME, text: id, at: new Date() } });

/** A phone whose posts go to `post`; the server's news always comes, and is empty. */
function phoneWith(post: () => Response) {
    let session: StoredSession | null = { refreshToken: 'r'.repeat(40), deviceId: 'device-1' };
    let kept: Kept | null = { groups: [], changes: [say('one')], stuck: [], personal: [], receipts: {}, became: {}, syncedAt: null };
    const at: number[] = [];
    const said: Standing[] = [];
    const saves: string[] = [];
    const api = createApi({
        baseUrl: 'https://splitit.test',
        store: { load: async () => session, save: async (next) => void (session = next), clear: async () => void (session = null) },
        device: () => ({ platform: 'android', name: 'Test', appVersion: '0.1.0' }),
        fetch: (async (url: string) => {
            if (url.endsWith('/refresh')) return json(200, { tokens: { accessToken: 'a'.repeat(40), accessExpiresAt: far, refreshToken: 'n'.repeat(40), refreshExpiresAt: far, deviceId: 'device-1' } });
            if (url.endsWith('/sync')) return json(200, { groupIds: [], changed: [] });
            if (url.endsWith('/personal')) return json(200, { expenses: [] });
            at.push(Date.now());
            saves.push(kept?.changes[0]?.tried ? 'tried' : 'not yet');
            return post();
        }) as typeof fetch,
    });
    const courier = createCourier(api, { read: () => kept, write: (change) => void (kept = kept && change(kept)), standing: (next) => void said.push(next) });
    return { courier, at, said, saves, kept: () => kept, forget: () => void (kept = null), queue: (change: Change) => void (kept = kept && { ...kept, changes: [...kept.changes, change] }) };
}

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') }));
afterEach(() => void vi.useRealTimers());

const offline = () => {
    throw new TypeError('Network request failed');
};
const posted = () => json(201, { message: { id: 'm1', senderId: 'u1', senderName: 'Asha', type: 'text', content: 'one', settlementId: null, transactionId: null, createdAt: '2026-12-24T10:00:00.000Z' } });

describe('when a change that had to wait goes again', () => {
    it('within seconds, then at longer gaps, until it gets through', async () => {
        let up = false;
        const phone = phoneWith(() => (up ? posted() : offline()));
        await phone.courier.catchUp();
        await vi.advanceTimersByTimeAsync(RETRY_MS[0] + RETRY_MS[1] + RETRY_MS[2]);
        const gaps = phone.at.slice(1).map((time, index) => time - phone.at[index]);
        expect(gaps).toEqual(RETRY_MS.slice(0, 3));
        up = true;
        await vi.advanceTimersByTimeAsync(RETRY_MS[3]);
        expect(phone.kept()?.changes).toEqual([]);
        expect(phone.said.at(-1)).toBe('idle');
        const tries = phone.at.length;
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(phone.at).toHaveLength(tries);
    });

    it('as soon as the server says, when there were too many requests', async () => {
        let busy = true;
        const phone = phoneWith(() => (busy ? json(429, { success: false, error: 'Too many requests.', code: 'RATE_LIMITED' }, { 'Retry-After': '7' }) : posted()));
        await phone.courier.catchUp();
        busy = false;
        await vi.advanceTimersByTimeAsync(6_900);
        expect(phone.kept()?.changes).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(200);
        expect(phone.kept()?.changes).toEqual([]);
    });

    it('never once you have signed out or the app has stopped it', async () => {
        const phone = phoneWith(offline);
        await phone.courier.catchUp();
        phone.courier.stop();
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(phone.at).toHaveLength(1);

        const left = phoneWith(posted);
        left.forget();
        await left.courier.catchUp();
        expect(left.at).toEqual([]);
    });
});

describe('sending', () => {
    it('notes on the phone that a change has set off before it does', async () => {
        const phone = phoneWith(posted);
        await phone.courier.catchUp();
        expect(phone.saves).toEqual(['tried']);
    });

    it('takes along a change made while another is on its way', async () => {
        const phone = phoneWith(() => {
            if (phone.at.length === 1) phone.queue(say('two'));
            return posted();
        });
        await phone.courier.catchUp();
        expect(phone.at).toHaveLength(2);
        expect(phone.kept()?.changes).toEqual([]);
    });

    it('says what is in the way, and stays quiet about its own tries', async () => {
        const phone = phoneWith(offline);
        await phone.courier.catchUp();
        expect(phone.said).toEqual(['syncing', 'offline']);
        await vi.advanceTimersByTimeAsync(RETRY_MS[0]);
        expect(phone.said).toEqual(['syncing', 'offline', 'offline']);
        phone.courier.stop();
    });
});
