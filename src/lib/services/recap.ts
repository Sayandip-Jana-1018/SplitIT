import { prisma } from '@/lib/db';
import { loadGroupLedger } from '@/lib/ledger';
import { tripRecap, type RecapBill, type TripRecap } from '@/lib/recap';

export interface GroupRecap {
    group: { id: string; name: string; emoji: string };
    trip: { id: string; title: string };
    /** The group's trips with something to tell, newest first, to choose between. */
    trips: { id: string; title: string }[];
    /** Null until the trip has a bill. */
    recap: TripRecap | null;
    /** Everyone the group's history names, by id, whoever has left it included. */
    names: Record<string, string>;
}

/**
 * A trip's recap, for someone in its group: the website's story (GET /api/groups/:groupId/recap) and
 * its picture. The phone works the same thing out from its own copy (src/lib/recap.ts, both).
 *
 * Without a trip asked for, it is the group's current one, or the last with a bill when the current
 * one has none yet. Null when the group or the trip isn't there, or you aren't in the group.
 */
export async function groupRecap(userId: string, groupId: string, tripId: string | null = null, now = new Date()): Promise<GroupRecap | null> {
    const access = await prisma.group.findFirst({
        where: { id: groupId, deletedAt: null, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
        select: { id: true },
    });
    if (!access) return null;
    const ledger = await loadGroupLedger(groupId);
    if (!ledger) return null;

    const told = new Set(ledger.transactions.map((transaction) => transaction.tripId));
    const withBills = ledger.trips.filter((trip) => told.has(trip.id));
    const current = ledger.trips.find((trip) => trip.id === ledger.defaultTripId);
    const usual = withBills.find((trip) => trip.id === current?.id) ?? withBills[0] ?? current;
    const chosen = tripId ? ledger.trips.find((trip) => trip.id === tripId) : usual;
    if (!chosen) return null;

    // Categories aren't in the ledger's snapshot.
    const rows = await prisma.transaction.findMany({ where: { tripId: chosen.id, deletedAt: null }, select: { id: true, category: true } });
    const categories = new Map(rows.map((row) => [row.id, row.category]));
    const billOf = (transaction: (typeof ledger.transactions)[number]): RecapBill => ({
        id: transaction.id,
        title: transaction.title,
        category: categories.get(transaction.id) ?? 'general',
        amount: transaction.amount,
        payerId: transaction.payerId,
        payers: transaction.payers,
        splits: transaction.splits,
        at: transaction.createdAt,
    });
    const groupBills = ledger.transactions.map(billOf);

    return {
        group: { id: ledger.groupId, name: ledger.groupName, emoji: ledger.groupEmoji },
        trip: { id: chosen.id, title: chosen.title },
        trips: withBills.map((trip) => ({ id: trip.id, title: trip.title })),
        recap: tripRecap({
            me: userId,
            bills: groupBills.filter((_, index) => ledger.transactions[index].tripId === chosen.id),
            groupBills,
            // A payment is dated when it was confirmed, as on the balance journey.
            payments: ledger.settlements.map((settlement) => ({ fromId: settlement.fromId, toId: settlement.toId, amount: settlement.amount, status: settlement.status, at: settlement.updatedAt })),
            start: chosen.startDate,
            end: chosen.endDate,
            now,
        }),
        names: Object.fromEntries([...ledger.people.values()].map((person) => [person.id, person.name ?? 'Unknown'])),
    };
}
