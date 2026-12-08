import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    buildBalanceHistory,
    computeGroupBalances,
    simplifyGroupBalances,
    summarizeUserRoute,
    type FinanceMember,
    type FinanceSettlementSnapshot,
    type FinanceTransactionSnapshot,
} from '@/lib/groupFinance';
import { equalShares } from '@/lib/splits';
import { FIXED_NOW, randomGroupHistory } from '../helpers/financeFixtures';

const member = (id: string, extra: Partial<FinanceMember> = {}): FinanceMember => ({ id, name: `Name ${id}`, image: null, upiId: null, ...extra });

describe('simplifyGroupBalances', () => {
    it('uses the planner: the fewest payments, with names, photos and UPI IDs', () => {
        const members = ['a', 'b', 'c', 'd', 'e'].map((id) => member(id, { image: `/img/${id}.png`, upiId: `${id}@upi` }));
        const transfers = simplifyGroupBalances({ people: members, balances: { a: -700, b: -300, c: 500, d: 300, e: 200 } });

        expect(transfers).toHaveLength(3);
        expect(transfers).toContainEqual({
            from: 'b', to: 'd', amount: 300,
            fromName: 'Name b', toName: 'Name d', fromImage: '/img/b.png', toImage: '/img/d.png', toUpiId: 'd@upi',
        });
    });

    it('settles to the exact paisa: one paisa owed is still owed', () => {
        const transfers = simplifyGroupBalances({
            people: [member('a'), member('b'), member('c')],
            balances: { a: 1, b: -501, c: 500 },
        });
        expect(transfers).toHaveLength(2);
        expect(transfers).toContainEqual(expect.objectContaining({ from: 'b', to: 'c', amount: 500 }));
        expect(transfers).toContainEqual(expect.objectContaining({ from: 'b', to: 'a', amount: 1 }));
    });

    it('keeps the balance of someone who has left, so their money never disappears', () => {
        const transfers = simplifyGroupBalances({
            people: [member('a')],
            balances: { a: -300, gone: 300 },
        });
        expect(transfers).toEqual([
            expect.objectContaining({ from: 'a', to: 'gone', amount: 300, fromName: 'Name a', toName: 'Former member', toUpiId: null }),
        ]);
    });

    it('gives the same plan however the balances are ordered', () => {
        const people = ['a', 'b', 'c', 'd'].map((id) => member(id));
        const forward = simplifyGroupBalances({ people, balances: { a: -250, b: -250, c: 250, d: 250 } });
        const reverse = simplifyGroupBalances({ people, balances: { d: 250, c: 250, b: -250, a: -250 } });
        expect(reverse).toEqual(forward);
    });

    it('clears every real group balance exactly', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const { members, transactions, settlements } = randomGroupHistory(seed);
            const balances = computeGroupBalances({ memberIds: members.map((m) => m.id), transactions, settlements });
            const left = { ...balances };
            for (const t of simplifyGroupBalances({ balances, people: members })) {
                left[t.from] += t.amount;
                left[t.to] -= t.amount;
            }
            for (const amount of Object.values(left)) expect(amount).toBe(0);
        }
    });
});

describe('buildBalanceHistory', () => {
    beforeAll(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
    });
    afterAll(() => vi.useRealTimers());

    const members = [member('a'), member('b'), member('c')];
    const expense = (id: string, payerId: string, minutesAgo: number): FinanceTransactionSnapshot => {
        const createdAt = new Date(FIXED_NOW.getTime() - minutesAgo * 60_000);
        const shares = equalShares(300, members.length);
        return {
            id, tripId: 't', tripTitle: 'Trip', title: `Expense ${id}`, amount: 300, splitType: 'equal',
            payerId, payerName: `Name ${payerId}`, createdAt, updatedAt: createdAt, deletedAt: null,
            splits: members.map((m, i) => ({ userId: m.id, userName: m.name, amount: shares[i] })),
        };
    };
    const history = (limit: number, cursor = {}) => buildBalanceHistory({
        userId: 'b',
        members,
        transactions: [expense('x1', 'a', 30), expense('x2', 'b', 10)],
        settlements: [],
        auditLogs: [],
        limit,
        ...cursor,
    });

    it('describes the settle-up route before and after each change, page by page', () => {
        const firstPage = history(1);
        expect(firstPage.entries).toHaveLength(1);
        expect(firstPage.entries[0]).toMatchObject({
            sourceId: 'x2',
            beforeBalance: -100,
            afterBalance: 100,
            beforeRouteSummary: 'Pay Name a ₹1',
            afterRouteSummary: 'Receive ₹1 from Name c',
        });
        expect(firstPage.hasMore).toBe(true);

        const secondPage = history(1, firstPage.nextCursor!);
        expect(secondPage.entries).toHaveLength(1);
        expect(secondPage.entries[0]).toMatchObject({
            sourceId: 'x1',
            beforeBalance: 0,
            afterBalance: -100,
            beforeRouteSummary: 'All settled up',
            afterRouteSummary: 'Pay Name a ₹1',
        });
        expect(secondPage.entries[0].explanation).toContain('Route changed from "All settled up" to "Pay Name a ₹1".');
        expect(secondPage.hasMore).toBe(false);
    });

    it('gives the same entries whether fetched in pages or all at once', () => {
        for (let seed = 1; seed <= 100; seed++) {
            const { random, members: people, transactions, settlements, auditLogs } = randomGroupHistory(seed);
            const params = { userId: random.pick(people).id, members: people, transactions, settlements, auditLogs };
            const all = buildBalanceHistory({ ...params, limit: 1_000 });

            const paged = [];
            let cursor: { beforeCreatedAt: string; beforeId: string } | null = null;
            do {
                const page = buildBalanceHistory({ ...params, limit: 3, ...(cursor ?? {}) });
                paged.push(...page.entries);
                cursor = page.nextCursor;
            } while (cursor);

            expect(paged).toEqual(all.entries);
            const current = computeGroupBalances({ memberIds: people.map((m) => m.id), transactions: transactions.filter((t) => !t.deletedAt), settlements });
            expect(all.currentRouteSummary).toBe(summarizeUserRoute(simplifyGroupBalances({ balances: current, people }), params.userId));
        }
    });
});

describe('the Balance Journey made clear', () => {
    beforeAll(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
    });
    afterAll(() => vi.useRealTimers());

    const people = [member('me', { name: 'Bina Rao' }), member('ravi', { name: 'Ravi Menon' }), member('meera', { name: 'Meera Iyer' })];
    const ago = (days: number) => new Date(FIXED_NOW.getTime() - days * 86_400_000);
    const bill = (id: string, daysAgo: number, amount: number, payerId: string, shares: Record<string, number>, extra: Partial<FinanceTransactionSnapshot> = {}): FinanceTransactionSnapshot => ({
        id, tripId: 't', tripTitle: 'Trip', title: `Bill ${id}`, amount, splitType: 'custom',
        payerId, payerName: people.find((p) => p.id === payerId)!.name,
        createdAt: ago(daysAgo), updatedAt: ago(daysAgo), deletedAt: null,
        splits: Object.entries(shares).map(([userId, share]) => ({ userId, userName: people.find((p) => p.id === userId)!.name, amount: share })),
        ...extra,
    });
    const payment = (id: string, daysAgo: number, fromId: string, toId: string, amount: number, method: string | null): FinanceSettlementSnapshot => ({
        id, tripId: 't', tripTitle: 'Trip', fromId, fromName: people.find((p) => p.id === fromId)!.name, toId, toName: people.find((p) => p.id === toId)!.name,
        amount, status: 'completed', method, note: null, createdAt: ago(daysAgo), updatedAt: ago(daysAgo), deletedAt: null,
    });
    const journey = (transactions: FinanceTransactionSnapshot[], settlements: FinanceSettlementSnapshot[], extra: Partial<Parameters<typeof buildBalanceHistory>[0]> = {}) =>
        buildBalanceHistory({ userId: 'me', members: people, transactions, settlements, auditLogs: [], limit: 50, ...extra });

    it('gives each step its sum: who paid what, and your share', () => {
        const result = journey([
            bill('x1', 9, 120_000, 'ravi', { me: 40_000, ravi: 40_000, meera: 40_000 }),
            bill('x2', 8, 90_000, 'me', { ravi: 45_000, meera: 45_000 }),
            bill('x3', 7, 90_000, 'me', { me: 30_000, ravi: 30_000, meera: 30_000 }, { payers: [{ userId: 'me', amount: 50_000 }, { userId: 'ravi', amount: 40_000 }] }),
        ], [payment('s1', 6, 'meera', 'me', 50_000, 'upi'), payment('s2', 5, 'me', 'ravi', 10_000, 'Cash'), payment('s3', 4, 'ravi', 'me', 10_000, null)]);

        const sums = Object.fromEntries(result.entries.map((entry) => [entry.sourceId, entry.sum]));
        expect(sums).toEqual({
            x1: 'Ravi paid ₹1,200 · your share ₹400',
            x2: "You paid ₹900 · you're not in the split",
            x3: 'You paid ₹500 of ₹900 · your share ₹300',
            s1: '₹500 by UPI',
            s2: '₹100 by cash',
            s3: '₹100',
        });
    });

    it('names a payer who has left the group, or someone when there is no name at all', () => {
        const gone = { ...bill('x1', 3, 60_000, 'ravi', { me: 30_000 }), payerId: 'gone', payerName: 'Old Friend' };
        const nameless = { ...bill('x2', 2, 60_000, 'ravi', { me: 30_000 }), payerId: 'nameless', payerName: '  ' };
        const sums = journey([gone, nameless], []).entries.map((entry) => entry.sum);
        expect(sums).toEqual(['Someone paid ₹600 · your share ₹300', 'Old paid ₹600 · your share ₹300']);
    });

    it('an edit sums itself up in its own words', () => {
        const before = bill('x1', 3, 60_000, 'ravi', { me: 30_000, ravi: 30_000 });
        const after = { ...before, amount: 80_000, splits: [{ userId: 'me', userName: 'Bina Rao', amount: 40_000 }, { userId: 'ravi', userName: 'Ravi Menon', amount: 40_000 }] };
        const result = journey([after], [], {
            auditLogs: [{ id: 'l1', action: 'update', entityId: 'x1', details: { before, after }, createdAt: ago(1) }],
        });
        const edit = result.entries.find((entry) => entry.eventType === 'edit')!;
        expect(edit.sum).toBe('"Bill x1" changed from ₹600 to ₹800. Your share moved from ₹300 to ₹400.');
    });

    // Owe ₹400, pay it back (square), then owe ₹300 again.
    const owedThenSquareThenOwed = () => journey(
        [bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 }), bill('x2', 2, 60_000, 'ravi', { me: 30_000, ravi: 30_000 })],
        [payment('s1', 10, 'me', 'ravi', 40_000, 'upi')],
        { dateRange: 'square' },
    );

    it('"Since square" starts after the last time you were square, at zero', () => {
        const result = owedThenSquareThenOwed();
        expect(result.entries.map((entry) => entry.sourceId)).toEqual(['x2']);
        expect(result.series).toEqual({
            start: 0,
            points: [expect.objectContaining({ id: 'transaction-x2-create', eventType: 'expense', label: 'Bill x2', sum: 'Ravi paid ₹600 · your share ₹300', delta: -30_000, balance: -30_000 })],
        });
    });

    it('square now, "Since square" shows the stretch that ended in squaring up', () => {
        const result = journey(
            [bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 })],
            [payment('s1', 10, 'me', 'ravi', 40_000, 'upi')],
            { dateRange: 'square' },
        );
        expect(result.series!.points.map((point) => point.balance)).toEqual([-40_000, 0]);
        expect(result.series!.start).toBe(0);
    });

    it('the chart line keeps every kind of change whatever the list shows, and comes with the first page only', () => {
        const all = journey(
            [bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 }), bill('x2', 2, 60_000, 'ravi', { me: 30_000, ravi: 30_000 })],
            [payment('s1', 10, 'me', 'ravi', 40_000, 'upi')],
            { filterKey: 'expenses', limit: 1 },
        );
        expect(all.entries.map((entry) => entry.sourceId)).toEqual(['x2']);
        expect(all.series!.points.map((point) => point.eventType)).toEqual(['expense', 'settlement', 'expense']);

        const next = journey(
            [bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 }), bill('x2', 2, 60_000, 'ravi', { me: 30_000, ravi: 30_000 })],
            [payment('s1', 10, 'me', 'ravi', 40_000, 'upi')],
            { filterKey: 'expenses', limit: 1, ...all.nextCursor! },
        );
        expect(next.entries.map((entry) => entry.sourceId)).toEqual(['x1']);
        expect(next.series).toBeNull();
    });

    it('the last 7 days start where the balance stood, and an empty week is a flat line at today\'s balance', () => {
        const week = journey(
            [bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 }), bill('x2', 2, 60_000, 'ravi', { me: 30_000, ravi: 30_000 })],
            [],
            { dateRange: '7d' },
        );
        expect(week.series).toEqual({ start: -40_000, points: [expect.objectContaining({ balance: -70_000 })] });
        expect(week.entries.map((entry) => entry.sourceId)).toEqual(['x2']);

        const quiet = journey([bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 })], [], { dateRange: '7d' });
        expect(quiet.series).toEqual({ start: -40_000, points: [] });
        expect(quiet.entries).toEqual([]);
        expect(journey([bill('x1', 20, 80_000, 'ravi', { me: 40_000, ravi: 40_000 })], [], { dateRange: '30d' }).series!.points).toHaveLength(1);

        const nothing = journey([], [], { dateRange: 'square' });
        expect(nothing.series).toEqual({ start: 0, points: [] });
    });

    it('a long history gives the chart its newest 400 changes, starting where the balance then stood', () => {
        const bills = Array.from({ length: 405 }, (_, index) => bill(`x${String(index).padStart(3, '0')}`, 405 - index, 200, 'ravi', { me: 100, ravi: 100 }));
        const result = journey(bills, [], { limit: 5 });
        expect(result.series!.points).toHaveLength(400);
        expect(result.series!.start).toBe(-500);
        expect(result.series!.points.at(-1)!.balance).toBe(-40_500);
    });
});
