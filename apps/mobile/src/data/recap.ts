/**
 * A group's trip recap, worked out on the phone from its own copy of the ledger by the website's
 * rules (src/lib/recap.ts): at once, offline, and in the demo too. The website asks its server for
 * the same thing (src/lib/services/recap.ts); tests/database/recap.test.ts checks they agree.
 */
import { tripRecap, type RecapBill, type TripRecap } from '@/lib/recap';
import { ME, type Expense, type Ledger, type Trip } from './ledger';

export interface GroupRecap {
    trip: Trip;
    /** The group's trips with something to tell, newest first, to choose between. */
    trips: Trip[];
    /** Null until the trip has a bill. */
    recap: TripRecap | null;
}

const billOf = (expense: Expense): RecapBill => ({
    id: expense.id,
    title: expense.title,
    category: expense.category,
    amount: expense.amount,
    payerId: expense.payerId,
    payers: expense.payers,
    splits: expense.splits,
    at: expense.createdAt,
});

/** One trip's recap: the one asked for, or the group's current one, or the last with a bill. Null without the group. */
export function groupRecap(ledger: Ledger, groupId: string, tripId?: string | null, now = new Date()): GroupRecap | null {
    const group = ledger.groups.find((candidate) => candidate.id === groupId);
    if (!group) return null;
    // Without its trips (the demo, or a copy from before they were sent), the whole group is one.
    const all: Trip[] = group.trips?.length ? group.trips : [{ id: group.id, title: group.name, start: null, end: null }];
    // An expense still waiting to be sent will join the current trip.
    const tripOf = (expense: Expense) => (all.some((trip) => trip.id === expense.tripId) ? expense.tripId : all[0].id);

    const expenses = ledger.expenses.filter((expense) => expense.groupId === groupId);
    const told = new Set(expenses.map(tripOf));
    const trips = all.filter((trip) => told.has(trip.id));
    const trip = all.find((candidate) => candidate.id === tripId) ?? trips[0] ?? all[0];
    return {
        trip,
        trips,
        recap: tripRecap({
            me: ME,
            bills: expenses.filter((expense) => tripOf(expense) === trip.id).map(billOf),
            groupBills: expenses.map(billOf),
            payments: ledger.settlements
                .filter((settlement) => settlement.groupId === groupId)
                .map((settlement) => ({ fromId: settlement.fromId, toId: settlement.toId, amount: settlement.amount, status: settlement.status, at: settlement.movedAt ?? settlement.createdAt })),
            start: trip.start,
            end: trip.end,
            now,
        }),
    };
}
