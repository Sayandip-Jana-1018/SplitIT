import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalList, PersonalSaved } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { balanceOf, loadGroupLedger } from '@/lib/ledger';
import { startSession } from '@/lib/mobileAuth';
import { exportAccount } from '@/lib/services/account';
import { emptyDatabase, expense, groupOf, person, sessionOf } from './fixtures';

// Personal expenses (Phase 6 step 3), on a real Postgres: only ever yours, never in a balance, and
// safe to save twice, from the phone and the website alike.

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth }));

const phoneList = await import('@/app/api/v1/personal/route');
const phoneOne = await import('@/app/api/v1/personal/[id]/route');
const webList = await import('@/app/api/personal/route');
const webOne = await import('@/app/api/personal/[id]/route');

beforeAll(() => {
    process.env.MOBILE_TOKEN_SECRET = 'a-database-test-secret-of-32-characters-or-more';
});
beforeEach(async () => {
    await emptyDatabase();
    auth.mockReset();
});
afterAll(() => prisma.$disconnect());

async function bearerFor(user: { id: string }) {
    const { accessToken } = await startSession(user.id, { platform: 'android' });
    return { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' };
}

const url = (path: string) => `https://splitit.test${path}`;
const json = { 'content-type': 'application/json' };

const phone = {
    add: (headers: Record<string, string>, body: object) => phoneList.POST(new Request(url('/api/v1/personal'), { method: 'POST', headers, body: JSON.stringify(body) })),
    list: async (headers: Record<string, string>) => PersonalList.parse(await (await phoneList.GET(new Request(url('/api/v1/personal'), { headers }))).json()).expenses,
    edit: (headers: Record<string, string>, id: string, body: object) => phoneOne.PATCH(new Request(url(`/api/v1/personal/${id}`), { method: 'PATCH', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }),
    remove: (headers: Record<string, string>, id: string) => phoneOne.DELETE(new Request(url(`/api/v1/personal/${id}`), { method: 'DELETE', headers }), { params: Promise.resolve({ id }) }),
};

const dinner = (extra: object = {}) => ({ clientId: randomUUID(), title: 'Dinner alone', amount: 45_000, category: 'food', ...extra });

describe('personal expenses from the phone', () => {
    it('save once however many times the phone retries', async () => {
        const alice = await person('Alice');
        const headers = await bearerFor(alice);
        const body = dinner();

        const first = await phone.add(headers, body);
        expect(first.status).toBe(201);
        const saved = PersonalSaved.parse(await first.json());
        expect(saved).toMatchObject({ replayed: false, expense: { title: 'Dinner alone', amount: 45_000, category: 'food', note: null, reference: null } });

        const again = await phone.add(headers, body);
        expect(again.status).toBe(200);
        expect(PersonalSaved.parse(await again.json())).toMatchObject({ replayed: true, expense: { id: saved.expense.id } });
        expect(await prisma.personalExpense.count()).toBe(1);
    });

    it('never add the same captured payment twice, whatever key it comes with', async () => {
        const alice = await person('Alice');
        const headers = await bearerFor(alice);
        const first = PersonalSaved.parse(await (await phone.add(headers, dinner({ reference: '433311112222' }))).json());
        const second = await phone.add(headers, dinner({ reference: '433311112222', title: 'Swiggy' }));
        expect(second.status).toBe(200);
        expect(PersonalSaved.parse(await second.json()).expense.id).toBe(first.expense.id);
        expect(await prisma.personalExpense.count()).toBe(1);

        // Someone else's payment with the same reference is theirs to add.
        const bob = await person('Bob');
        expect((await phone.add(await bearerFor(bob), dinner({ reference: '433311112222' }))).status).toBe(201);
    });

    it('list newest first by when the money went, change and delete', async () => {
        const alice = await person('Alice');
        const headers = await bearerFor(alice);
        await phone.add(headers, dinner({ title: 'Older', date: '2026-11-20T10:00:00.000Z' }));
        const newer = PersonalSaved.parse(await (await phone.add(headers, dinner({ title: 'Newer', date: '2026-11-28T10:00:00.000Z' }))).json());
        expect((await phone.list(headers)).map((item) => item.title)).toEqual(['Newer', 'Older']);

        const edited = await phone.edit(headers, newer.expense.id, { amount: 50_000, note: 'with tip' });
        expect(edited.status).toBe(200);
        expect(await prisma.personalExpense.findUniqueOrThrow({ where: { id: newer.expense.id } })).toMatchObject({ amount: 50_000, note: 'with tip', title: 'Newer' });

        expect((await phone.remove(headers, newer.expense.id)).status).toBe(204);
        expect((await phone.remove(headers, newer.expense.id)).status).toBe(404);
        expect((await phone.list(headers)).map((item) => item.title)).toEqual(['Older']);
    });

    it('refuse a date in the future, an empty title and a zero amount', async () => {
        const alice = await person('Alice');
        const headers = await bearerFor(alice);
        const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
        expect((await phone.add(headers, dinner({ date: future }))).status).toBe(400);
        expect((await phone.add(headers, dinner({ title: '  ' }))).status).toBe(400);
        expect((await phone.add(headers, dinner({ amount: 0 }))).status).toBe(400);
        expect(await prisma.personalExpense.count()).toBe(0);
    });

    it('are no one else’s to see, change or delete', async () => {
        const [alice, bob] = [await person('Alice'), await person('Bob')];
        const mine = PersonalSaved.parse(await (await phone.add(await bearerFor(alice), dinner())).json());
        const bobs = await bearerFor(bob);
        expect(await phone.list(bobs)).toEqual([]);
        expect((await phone.edit(bobs, mine.expense.id, { amount: 1 })).status).toBe(404);
        expect((await phone.remove(bobs, mine.expense.id)).status).toBe(404);
        expect(await prisma.personalExpense.findUniqueOrThrow({ where: { id: mine.expense.id } })).toMatchObject({ amount: 45_000 });
        // Signed out: nothing at all.
        expect((await phoneList.GET(new Request(url('/api/v1/personal')))).status).toBe(401);
    });
});

describe('personal expenses on the website', () => {
    it('are the same ones the phone saves, through the same rules', async () => {
        const alice = await person('Alice');
        auth.mockResolvedValue(sessionOf(alice));
        const body = dinner({ title: 'Books' });

        const first = await webList.POST(new Request(url('/api/personal'), { method: 'POST', headers: json, body: JSON.stringify(body) }));
        expect(first.status).toBe(201);
        const saved = PersonalSaved.parse(await first.json());
        expect((await webList.POST(new Request(url('/api/personal'), { method: 'POST', headers: json, body: JSON.stringify(body) }))).status).toBe(200);

        expect((await phone.list(await bearerFor(alice))).map((item) => item.id)).toEqual([saved.expense.id]);
        const listed = PersonalList.parse(await (await webList.GET()).json()).expenses;
        expect(listed.map((item) => item.title)).toEqual(['Books']);

        const params = { params: Promise.resolve({ id: saved.expense.id }) };
        expect((await webOne.PATCH(new Request(url(`/api/personal/${saved.expense.id}`), { method: 'PATCH', headers: json, body: JSON.stringify({ title: 'Textbooks' }) }), params)).status).toBe(200);
        expect((await webOne.DELETE(new Request(url(`/api/personal/${saved.expense.id}`), { method: 'DELETE' }), { params: Promise.resolve({ id: saved.expense.id }) })).status).toBe(204);
        expect(await prisma.personalExpense.count()).toBe(0);
    });

    it('answer nothing to someone signed out, and nothing of anyone else’s', async () => {
        const [alice, bob] = [await person('Alice'), await person('Bob')];
        auth.mockResolvedValue(null);
        expect((await webList.GET()).status).toBe(401);

        auth.mockResolvedValue(sessionOf(alice));
        const saved = PersonalSaved.parse(await (await webList.POST(new Request(url('/api/personal'), { method: 'POST', headers: json, body: JSON.stringify(dinner()) }))).json());
        auth.mockResolvedValue(sessionOf(bob));
        expect(PersonalList.parse(await (await webList.GET()).json()).expenses).toEqual([]);
        expect((await webOne.DELETE(new Request(url(`/api/personal/${saved.expense.id}`), { method: 'DELETE' }), { params: Promise.resolve({ id: saved.expense.id }) })).status).toBe(404);
    });
});

describe('personal expenses and the rest of the account', () => {
    it('never move a group balance', async () => {
        const [alice, bob] = [await person('Alice'), await person('Bob')];
        const { group, trip } = await groupOf(alice, [bob]);
        await expense(trip.id, alice, 60_000, [alice, bob]);
        const before = await loadGroupLedger(group.id);
        await phone.add(await bearerFor(alice), dinner({ amount: 99_000 }));
        const after = await loadGroupLedger(group.id);
        if (!before || !after) throw new Error('no ledger');
        expect([balanceOf(after, alice.id), balanceOf(after, bob.id)]).toEqual([balanceOf(before, alice.id), balanceOf(before, bob.id)]);
        expect(balanceOf(after, alice.id)).toBe(30_000);
    });

    it('are in your data export (closing the account deletes them: accountDeletion.test.ts)', async () => {
        const alice = await person('Alice');
        await phone.add(await bearerFor(alice), dinner({ title: 'Gym' }));
        const exported = await exportAccount(alice.id);
        expect(exported?.finances.personalExpenses.map((item) => item.title)).toEqual(['Gym']);
    });
});
