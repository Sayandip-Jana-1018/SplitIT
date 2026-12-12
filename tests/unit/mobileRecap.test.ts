/** The phone's trip recap, from its own copy of the ledger (apps/mobile/src/data/recap.ts). */
import { describe, expect, it } from 'vitest';
import type { SyncGroup } from '@/lib/contract/v1';
import { accountLedger } from '../../apps/mobile/src/data/account';
import { ME, seedLedger } from '../../apps/mobile/src/data/ledger';
import { groupRecap } from '../../apps/mobile/src/data/recap';

const NOW = new Date('2026-12-20T06:00:00Z');

const split = (...ids: string[]) => ids.map((userId) => ({ userId, amount: 5_000 }));
const person = (id: string, name: string) => ({ id, name, image: null, upiId: null, isMember: true });

/** Goa with two trips, as the server sends it. */
const goa = {
    id: 'g1',
    version: '1',
    name: 'Goa',
    emoji: '🏖️',
    ownerId: 'u1',
    people: [person('u1', 'Asha Sharma'), person('u2', 'Ravi Menon')],
    trips: [
        { id: 'new', title: 'Goa again', startDate: '2026-12-05T00:00:00.000Z', endDate: '2026-12-06T00:00:00.000Z' },
        { id: 'old', title: 'Goa 2025', startDate: null, endDate: null },
    ],
    expenses: [
        { id: 'e1', tripId: 'old', title: 'Villa', category: 'stay', amount: 10_000, payerId: 'u1', splitType: 'equal', splits: split('u1', 'u2'), receiptUrl: null, createdAt: '2026-11-01T06:00:00.000Z' },
        { id: 'e2', tripId: 'new', title: 'Shack', category: 'food', amount: 10_000, payerId: 'u2', splitType: 'equal', splits: split('u1', 'u2'), receiptUrl: null, createdAt: '2026-12-05T06:00:00.000Z' },
        { id: 'e3', tripId: 'new', title: 'Cab', category: 'transport', amount: 10_000, payerId: 'u2', splitType: 'equal', splits: split('u1', 'u2'), receiptUrl: null, createdAt: '2026-12-06T06:00:00.000Z' },
    ],
    // Asked for on the last day, confirmed two days after it.
    settlements: [{ id: 's1', fromId: 'u1', toId: 'u2', amount: 5_000, status: 'completed', method: 'upi', note: null, createdAt: '2026-12-06T08:00:00.000Z', updatedAt: '2026-12-08T08:00:00.000Z' }],
} as unknown as SyncGroup;

describe('the phone’s trip recap', () => {
    it('tells the newest trip with a bill, and offers the others', () => {
        const told = groupRecap(accountLedger([goa], 'u1'), 'g1', null, NOW)!;
        expect(told.trip.title).toBe('Goa again');
        expect(told.trips.map((trip) => trip.id)).toEqual(['new', 'old']);
        expect(told.recap).toMatchObject({ bills: 2, total: 20_000, mine: 10_000, days: 2 });
        expect(groupRecap(accountLedger([goa], 'u1'), 'g1', 'old', NOW)!.recap).toMatchObject({ bills: 1, total: 10_000 });
    });

    it('counts the days to square from when the payment was confirmed', () => {
        expect(groupRecap(accountLedger([goa], 'u1'), 'g1', null, NOW)!.recap!.settledIn).toBe(2);
    });

    it('puts an expense still waiting to be sent in the current trip', () => {
        const ledger = accountLedger([goa], 'u1');
        ledger.expenses.push({ id: 'local', groupId: 'g1', title: 'Ice cream', category: 'food', amount: 400, payerId: ME, splitType: 'equal', splits: [{ userId: ME, amount: 400 }], createdAt: NOW, pending: true });
        expect(groupRecap(ledger, 'g1', null, NOW)!.recap).toMatchObject({ bills: 3, total: 20_400 });
        expect(groupRecap(ledger, 'g1', 'old', NOW)!.recap).toMatchObject({ bills: 1 });
    });

    it('tells the whole group as one in the demo, and in a copy from before trips were sent', () => {
        const demo = groupRecap(seedLedger(), 'goa')!;
        expect(demo.trip).toMatchObject({ title: 'Goa Trip', start: null });
        expect(demo.trips).toHaveLength(1);
        expect(demo.recap!.bills).toBe(4);

        const before = { ...goa, trips: undefined, expenses: goa.expenses.map((expense) => ({ ...expense, tripId: undefined })), settlements: goa.settlements.map((settlement) => ({ ...settlement, updatedAt: undefined })) } as SyncGroup;
        expect(groupRecap(accountLedger([before], 'u1'), 'g1', null, NOW)!).toMatchObject({ trip: { title: 'Goa' }, recap: { bills: 3, total: 30_000 } });
    });

    it('has nothing to tell of a group with no bills, and nothing at all of one that is gone', () => {
        expect(groupRecap(accountLedger([{ ...goa, expenses: [], settlements: [] }], 'u1'), 'g1')).toMatchObject({ trips: [], recap: null });
        expect(groupRecap(seedLedger(), 'nowhere')).toBeNull();
    });
});
