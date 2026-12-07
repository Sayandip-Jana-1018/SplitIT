import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecurringList, RecurringSaved } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { balanceOf, loadGroupLedger } from '@/lib/ledger';
import { startSession } from '@/lib/mobileAuth';
import { addDue, editRecurring, listRecurring } from '@/lib/services/recurring';
import { emptyDatabase, groupOf, person, sessionOf } from './fixtures';

// Recurring expenses (Phase 6 step 4), on a real Postgres: added on their day as ordinary
// expenses, never twice, shared as saved, and stopped (with a reason) when that can't be.

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth }));

const webTransactions = await import('@/app/api/transactions/route');
const webPersonal = await import('@/app/api/personal/route');
const webRecurring = await import('@/app/api/recurring/route');
const webOne = await import('@/app/api/recurring/[id]/route');
const phoneExpenses = await import('@/app/api/v1/expenses/route');
const phoneRecurring = await import('@/app/api/v1/recurring/route');
const cron = await import('@/app/api/cron/recurring/route');

beforeAll(() => {
    process.env.MOBILE_TOKEN_SECRET = 'a-database-test-secret-of-32-characters-or-more';
});
beforeEach(async () => {
    await emptyDatabase();
    auth.mockReset();
    delete process.env.CRON_SECRET;
});
afterAll(() => prisma.$disconnect());

const url = (path: string) => `https://splitit.test${path}`;
const json = { 'content-type': 'application/json' };
/** An instant in India: "2026-12-01" at 09:00 IST. */
const indiaMorning = (day: string) => new Date(`${day}T03:30:00.000Z`);

async function bearerFor(user: { id: string }) {
    const { accessToken } = await startSession(user.id, { platform: 'android' });
    return { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' };
}

const expensesIn = (tripId: string) => prisma.transaction.findMany({ where: { tripId, deletedAt: null }, include: { splits: true }, orderBy: { date: 'asc' } });

describe('repeating an expense saved on the website', () => {
    it('starts with the expense itself, then adds the next one on its day, shared the same way, once', async () => {
        const alice = await person('Alice');
        const ravi = await person('Ravi');
        const meera = await person('Meera');
        const { group, trip } = await groupOf(alice, [ravi, meera]);
        auth.mockResolvedValue(sessionOf(alice));

        const save = () => webTransactions.POST(new Request(url('/api/transactions'), {
            method: 'POST',
            headers: { ...json, 'idempotency-key': 'rent-dec-0000000001' },
            body: JSON.stringify({ tripId: trip.id, title: 'Rent', amount: 3_000_000, category: 'stay', splitType: 'custom', splits: [{ userId: alice.id, amount: 1_500_000 }, { userId: ravi.id, amount: 1_000_000 }, { userId: meera.id, amount: 500_000 }], repeat: 'month' }),
        }));
        expect((await save()).status).toBe(201);
        expect((await save()).status).toBe(200);

        const rules = await prisma.recurringExpense.findMany();
        expect(rules).toHaveLength(1);
        const [rule] = rules;
        expect(rule).toMatchObject({ groupId: group.id, every: 'month', count: 1 });
        // Saved today in India: the next one is a month on.
        const firstExpense = (await expensesIn(trip.id))[0];
        const first = new Date(firstExpense.date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
        expect(rule.startsOn).toBe(first);

        // The morning it's due, twice over (the cron and someone's phone at once): one rent.
        const due = indiaMorning(rule.nextOn);
        const [a, b] = await Promise.all([addDue(due), addDue(due)]);
        expect(a.added + b.added).toBe(1);
        const all = await expensesIn(trip.id);
        expect(all).toHaveLength(2);
        expect(all[1].splits.map((s) => [s.userId, s.amount]).sort()).toEqual([[alice.id, 1_500_000], [ravi.id, 1_000_000], [meera.id, 500_000]].sort());
        expect(all[1].payerId).toBe(alice.id);
        const after = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: rule.id } });
        expect(after.count).toBe(2);

        // Ravi owes his share of two rents; Alice is owed both.
        const ledger = await loadGroupLedger(group.id);
        expect(balanceOf(ledger!, ravi.id)).toBe(-2_000_000);

        // Alice and the others were told.
        expect(await prisma.notification.count({ where: { userId: alice.id, type: 'recurring_added' } })).toBe(1);
        expect(await prisma.notification.count({ where: { userId: ravi.id, type: 'new_expense' } })).toBe(2);
    });

    it('catches up the days missed, each dated its own day', async () => {
        const alice = await person('Alice');
        const { trip } = await groupOf(alice, []);
        const rule = await prisma.recurringExpense.create({
            data: { userId: alice.id, groupId: trip.groupId, title: 'Wi-Fi', amount: 99_900, category: 'general', every: 'week', startsOn: '2026-11-02', nextOn: '2026-11-02' },
        });
        const { added } = await addDue(indiaMorning('2026-11-20'));
        expect(added).toBe(3);
        const days = (await expensesIn(trip.id)).map((t) => new Date(t.date.getTime() + 330 * 60_000).toISOString().slice(0, 10));
        expect(days).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
        expect((await prisma.recurringExpense.findUniqueOrThrow({ where: { id: rule.id } })).nextOn).toBe('2026-11-23');
    });
});

describe('repeating from the phone', () => {
    it('keeps who paid and the shares when the phone saves an expense with repeat', async () => {
        const alice = await person('Alice');
        const ravi = await person('Ravi');
        const { group, trip } = await groupOf(alice, [ravi]);
        const headers = await bearerFor(alice);
        const response = await phoneExpenses.POST(new Request(url('/api/v1/expenses'), {
            method: 'POST',
            headers,
            body: JSON.stringify({ clientId: randomUUID(), groupId: group.id, title: 'Netflix', amount: 64_900, category: 'entertainment', payerId: ravi.id, splitType: 'equal', repeat: 'month' }),
        }));
        expect(response.status).toBe(201);
        const rule = await prisma.recurringExpense.findFirstOrThrow();
        expect(rule.plan).toMatchObject({ payerId: ravi.id, splitType: 'equal' });
        await addDue(indiaMorning(rule.nextOn));
        const all = await expensesIn(trip.id);
        expect(all.map((t) => t.payerId)).toEqual([ravi.id, ravi.id]);

        const list = RecurringList.parse(await (await phoneRecurring.GET(new Request(url('/api/v1/recurring'), { headers }))).json());
        expect(list.rules).toHaveLength(1);
        expect(list.rules[0]).toMatchObject({ title: 'Netflix', groupName: 'Goa', every: 'month', count: 2, canChange: true, paused: false });
    });
});

describe('personal repeats', () => {
    it('repeat a personal expense, only for its owner', async () => {
        const alice = await person('Alice');
        const bob = await person('Bob');
        auth.mockResolvedValue(sessionOf(alice));
        const response = await webPersonal.POST(new Request(url('/api/personal'), {
            method: 'POST', headers: json,
            body: JSON.stringify({ clientId: randomUUID(), title: 'Gym', amount: 150_000, category: 'general', date: '2026-11-05T04:00:00.000Z', repeat: 'month' }),
        }));
        expect(response.status).toBe(201);
        const rule = await prisma.recurringExpense.findFirstOrThrow();
        expect(rule).toMatchObject({ groupId: null, startsOn: '2026-11-05', nextOn: '2026-12-05', count: 1 });

        await addDue(indiaMorning('2026-12-05'));
        expect(await prisma.personalExpense.count({ where: { userId: alice.id } })).toBe(2);

        expect((await listRecurring(bob.id, indiaMorning('2026-12-06'))).rules).toEqual([]);
        expect(await editRecurring(bob.id, rule.id, { paused: true })).toMatchObject({ ok: false, status: 404 });
    });
});

describe('when a repeat can no longer be added as saved', () => {
    it('stops, says why, and starts again shared equally when resumed', async () => {
        const alice = await person('Alice');
        const ravi = await person('Ravi');
        const meera = await person('Meera');
        const { group, trip } = await groupOf(alice, [ravi, meera]);
        const rule = await prisma.recurringExpense.create({
            data: {
                userId: alice.id, groupId: group.id, title: 'Rent', amount: 90_000, every: 'month', startsOn: '2026-12-01', nextOn: '2026-12-01',
                plan: { splitType: 'equal', splitAmong: [alice.id, ravi.id, meera.id] },
            },
        });
        await prisma.groupMember.deleteMany({ where: { groupId: group.id, userId: meera.id } });

        await addDue(indiaMorning('2026-12-01'));
        const paused = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: rule.id } });
        expect(paused.pausedAt).not.toBeNull();
        expect(paused.pausedReason).toMatch(/left the group/);
        expect(await expensesIn(trip.id)).toHaveLength(0);
        expect(await prisma.notification.count({ where: { userId: alice.id, type: 'recurring_paused' } })).toBe(1);

        // Paused, it is skipped; resumed, today's is due and shared by who's left.
        expect((await addDue(indiaMorning('2026-12-02'))).added).toBe(0);
        const resumed = await editRecurring(alice.id, rule.id, { paused: false }, indiaMorning('2026-12-02'));
        expect(resumed).toMatchObject({ ok: true, value: { rule: { paused: false, nextOn: '2027-01-01', pausedReason: null } } });
        await addDue(indiaMorning('2027-01-01'));
        const [added] = await expensesIn(trip.id);
        expect(added.splits.map((s) => s.userId).sort()).toEqual([alice.id, ravi.id].sort());
    });

    it('resizes fixed shares with the amount, and lets the group owner change it but not other members', async () => {
        const alice = await person('Alice');
        const ravi = await person('Ravi');
        const { group } = await groupOf(alice, [ravi]);
        const rule = await prisma.recurringExpense.create({
            data: {
                userId: ravi.id, groupId: group.id, title: 'Rent', amount: 30_000, every: 'month', startsOn: '2026-12-01', nextOn: '2027-01-01', count: 1,
                plan: { splitType: 'custom', splits: [{ userId: alice.id, amount: 20_000 }, { userId: ravi.id, amount: 10_000 }] },
            },
        });
        // Alice owns the group: she can change Ravi's repeat.
        auth.mockResolvedValue(sessionOf(alice));
        const edited = await webOne.PATCH(new Request(url(`/api/recurring/${rule.id}`), { method: 'PATCH', headers: json, body: JSON.stringify({ amount: 45_000 }) }), { params: Promise.resolve({ id: rule.id }) });
        expect(edited.status).toBe(200);
        const after = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: rule.id } });
        expect(after.plan).toMatchObject({ splits: [{ userId: alice.id, amount: 30_000 }, { userId: ravi.id, amount: 15_000 }] });

        // A member who neither set it up nor owns the group can only see it.
        const meera = await person('Meera');
        await prisma.groupMember.create({ data: { groupId: group.id, userId: meera.id } });
        auth.mockResolvedValue(sessionOf(meera));
        const list = RecurringList.parse(await (await webRecurring.GET()).json());
        expect(list.rules[0]).toMatchObject({ id: rule.id, canChange: false });
        const refused = await webOne.DELETE(new Request(url(`/api/recurring/${rule.id}`), { method: 'DELETE' }), { params: Promise.resolve({ id: rule.id }) });
        expect(refused.status).toBe(404);
    });
});

describe('suggestions and new repeats', () => {
    it('offers a monthly payment seen twice, and sets it up from the suggestion once', async () => {
        const alice = await person('Alice');
        auth.mockResolvedValue(sessionOf(alice));
        await prisma.personalExpense.createMany({
            data: [
                { userId: alice.id, title: 'Spotify', amount: 11_900, category: 'entertainment', date: new Date(Date.now() - 31 * 864e5) },
                { userId: alice.id, title: 'Spotify', amount: 11_900, category: 'entertainment', date: new Date(Date.now() - 1 * 864e5) },
            ],
        });
        const list = RecurringList.parse(await (await webRecurring.GET()).json());
        expect(list.suggestions).toHaveLength(1);
        const [suggestion] = list.suggestions;
        expect(suggestion).toMatchObject({ title: 'Spotify', amount: 11_900, every: 'month', groupId: null });

        const body = JSON.stringify({ clientId: randomUUID(), title: suggestion.title, amount: suggestion.amount, category: suggestion.category, every: suggestion.every, startsOn: suggestion.nextOn, groupId: null });
        const created = await webRecurring.POST(new Request(url('/api/recurring'), { method: 'POST', headers: json, body }));
        expect(created.status).toBe(201);
        expect(RecurringSaved.parse(await created.json()).rule).toMatchObject({ nextOn: suggestion.nextOn, count: 0 });
        expect((await webRecurring.POST(new Request(url('/api/recurring'), { method: 'POST', headers: json, body }))).status).toBe(200);

        const again = RecurringList.parse(await (await webRecurring.GET()).json());
        expect(again.rules).toHaveLength(1);
        expect(again.suggestions).toEqual([]);
    });

    it('refuses a group you are not in, and a start day too far back', async () => {
        const alice = await person('Alice');
        const bob = await person('Bob');
        const { group } = await groupOf(bob, []);
        auth.mockResolvedValue(sessionOf(alice));
        const post = (extra: object) => webRecurring.POST(new Request(url('/api/recurring'), {
            method: 'POST', headers: json,
            body: JSON.stringify({ clientId: randomUUID(), title: 'Rent', amount: 100, every: 'month', startsOn: '2026-12-01', ...extra }),
        }));
        expect((await post({ groupId: group.id })).status).toBe(404);
        expect((await post({ startsOn: '2020-01-01' })).status).toBe(400);
        expect((await post({ startsOn: '2026-02-30' })).status).toBe(400);
    });
});

describe('the morning run', () => {
    it('answers only Vercel with the secret, and refuses everyone without one set', async () => {
        const call = (authorization?: string) => cron.GET(new Request(url('/api/cron/recurring'), { headers: authorization ? { authorization } : {} }));
        expect((await call('Bearer anything')).status).toBe(503);
        process.env.CRON_SECRET = 'a-cron-secret-for-the-database-tests';
        expect((await call()).status).toBe(401);
        expect((await call('Bearer wrong')).status).toBe(401);
        const ok = await call('Bearer a-cron-secret-for-the-database-tests');
        expect(ok.status).toBe(200);
        expect(await ok.json()).toEqual({ added: 0, rules: 0 });
    });
});
