import { describe, expect, it } from 'vitest';
import { createApi, type StoredSession } from '../../apps/mobile/src/api/client';
import { seedLedger, type PersonalItem } from '../../apps/mobile/src/data/ledger';
import { deletingPersonal, editingPersonal, groupOf, reviveChanges, send, withChanges, type Change } from '../../apps/mobile/src/data/outbox';
import { byMonth, personalItem, revivePersonal, thisMonth } from '../../apps/mobile/src/data/personal';
import type { PersonalExpense } from '@/lib/contract/v1';

/*
 * Personal expenses on the phone (Phase 6 step 3): shown at once while they wait, sent in order,
 * and kept straight when changed or deleted before they reach the server.
 */

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const far = new Date(Date.now() + 15 * 60_000).toISOString();

function apiWith(handler: (path: string, init: RequestInit) => Response | Promise<Response>) {
    let session: StoredSession | null = { refreshToken: 'r'.repeat(40), deviceId: 'device-1' };
    const calls: string[] = [];
    const api = createApi({
        baseUrl: 'https://splitit.test',
        store: { load: async () => session, save: async (next) => void (session = next), clear: async () => void (session = null) },
        device: () => ({ platform: 'android', name: 'Test', appVersion: '0.1.0' }),
        fetch: (async (url: string, init: RequestInit) => {
            const path = url.replace('https://splitit.test', '');
            if (path === '/api/v1/auth/refresh') return json(200, { tokens: { accessToken: 'a'.repeat(40), accessExpiresAt: far, refreshToken: 'n'.repeat(40), refreshExpiresAt: far, deviceId: 'device-1' } });
            calls.push(`${init.method ?? 'GET'} ${path}`);
            return handler(path, init);
        }) as typeof fetch,
    });
    return { api, calls };
}

const at = (iso: string) => new Date(iso);
const coffee: PersonalItem = { id: 'client-0000000000000001', title: 'Coffee', category: 'food', amount: 25_000, date: new Date(Date.now() + 24 * 60 * 60_000) };
// The seed ledger dates its personal expenses relative to today, so the one waiting is dated after them all.
const addCoffee: Change = { kind: 'personal', id: coffee.id, local: coffee, body: { clientId: coffee.id, title: 'Coffee', amount: 25_000, category: 'food', date: coffee.date.toISOString() } };
const row = (id: string, extra: Partial<PersonalExpense> = {}): PersonalExpense => ({ id, title: 'Books', amount: 50_000, category: 'shopping', date: '2026-11-28T10:00:00.000Z', note: null, reference: null, createdAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-28T10:00:00.000Z', ...extra });

describe('personal expenses while they wait', () => {
    it('show at once marked as sending, newest first, and hide one waiting to be deleted', () => {
        const ledger = seedLedger();
        const shown = withChanges(ledger, [addCoffee, { kind: 'delete_personal', id: 'delete-p3', personalId: 'p3' }]);
        expect(shown.personal[0]).toMatchObject({ id: coffee.id, pending: true });
        expect(shown.personal.find((item) => item.id === 'p3')).toBeUndefined();
        expect(shown.personal.map((item) => item.date.getTime())).toEqual([...shown.personal.map((item) => item.date.getTime())].sort((a, b) => b - a));
    });

    it('belong to no group', () => {
        expect(groupOf(addCoffee)).toBe('');
        expect(groupOf({ kind: 'delete_personal', id: 'd', personalId: 'p1' })).toBe('');
    });

    it('changed before they are sent: what will be sent changes, nothing more is sent', () => {
        const changed = editingPersonal([addCoffee], coffee.id, { amount: 30_000 }, { ...coffee, amount: 30_000 });
        expect(changed).toHaveLength(1);
        expect(changed[0]).toMatchObject({ kind: 'personal', body: { amount: 30_000, title: 'Coffee', clientId: coffee.id }, local: { amount: 30_000 } });
    });

    it('changed twice after being sent: one edit, the newer fields winning', () => {
        const once = editingPersonal([], 'p1', { title: 'Beans' }, { ...coffee, id: 'p1', title: 'Beans' });
        const twice = editingPersonal(once, 'p1', { amount: 70_000 }, { ...coffee, id: 'p1', title: 'Beans', amount: 70_000 });
        expect(twice).toEqual([expect.objectContaining({ kind: 'edit_personal', personalId: 'p1', body: { title: 'Beans', amount: 70_000 } })]);
    });

    it('deleted before they are sent: forgotten, edits and all; after: one delete, edits dropped', () => {
        expect(deletingPersonal([addCoffee], coffee.id)).toEqual([]);
        const edit = editingPersonal([], 'p1', { title: 'Beans' }, { ...coffee, id: 'p1' });
        expect(deletingPersonal(edit, 'p1')).toEqual([{ kind: 'delete_personal', id: 'delete-p1', personalId: 'p1' }]);
    });

    it('come back from the phone’s storage with their dates', () => {
        const [revived] = reviveChanges(JSON.stringify([addCoffee]));
        expect(revived.kind === 'personal' && revived.local.date instanceof Date).toBe(true);
    });
});

describe('sending them', () => {
    it('a saved one replaces the one waiting, by what the server answered', async () => {
        const saved = row('srv-1', { title: 'Coffee', amount: 25_000 });
        const { api, calls } = apiWith(() => json(201, { expense: saved, replayed: false }));
        const sent = await send(api, addCoffee);
        expect(calls).toEqual(['POST /api/v1/personal']);
        expect(sent.outcome === 'saved' && sent.personal?.([row('srv-0')]).map((item) => item.id)).toEqual(['srv-1', 'srv-0']);
    });

    it('a delete of one already gone is done', async () => {
        const { api } = apiWith(() => json(404, { error: 'That expense isn’t here.', code: 'not_found' }));
        const sent = await send(api, { kind: 'delete_personal', id: 'd', personalId: 'srv-1' });
        expect(sent.outcome === 'saved' && sent.personal?.([row('srv-1'), row('srv-2')]).map((item) => item.id)).toEqual(['srv-2']);
    });

    it('waits when the server can’t be reached', async () => {
        const { api } = apiWith(() => {
            throw new TypeError('Network request failed');
        });
        expect((await send(api, addCoffee)).outcome).toBe('wait');
    });
});

describe('the Personal screen’s figures', () => {
    it('groups by month, newest first, each with its total', () => {
        const items = [row('a', { date: '2026-11-03T10:00:00.000Z', amount: 1_000 }), row('b', { date: '2026-12-01T10:00:00.000Z', amount: 2_000 }), row('c', { date: '2026-11-20T10:00:00.000Z', amount: 3_000 })].map(personalItem);
        expect(byMonth(items).map((month) => [month.label, month.total, month.items.map((item) => item.id)])).toEqual([
            ['December 2026', 2_000, ['b']],
            ['November 2026', 4_000, ['c', 'a']],
        ]);
        expect(thisMonth(items, at('2026-11-15T12:00:00Z'))).toBe(4_000);
    });

    it('drops anything kept on the phone that isn’t one', () => {
        expect(revivePersonal(JSON.stringify([row('ok'), { id: 'bad' }, null])).map((item) => item.id)).toEqual(['ok']);
        expect(revivePersonal('not json')).toEqual([]);
        expect(revivePersonal(null)).toEqual([]);
    });
});
