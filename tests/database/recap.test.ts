import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SyncAnswer } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { startSession } from '@/lib/mobileAuth';
import { groupRecap } from '@/lib/services/recap';
import { accountLedger } from '../../apps/mobile/src/data/account';
import { ME } from '../../apps/mobile/src/data/ledger';
import { groupRecap as phoneRecap } from '../../apps/mobile/src/data/recap';
import { emptyDatabase, expense, groupOf, person } from './fixtures';

const syncRoute = await import('@/app/api/v1/sync/route');

beforeAll(() => {
    process.env.MOBILE_TOKEN_SECRET = 'a-database-test-secret-of-32-characters-or-more';
});
beforeEach(emptyDatabase);
afterAll(() => prisma.$disconnect());

/** What the phone has after a sync. */
async function phoneOf(user: { id: string }) {
    const { accessToken } = await startSession(user.id, { platform: 'android' });
    const response = await syncRoute.POST(new Request('https://splitit.test/api/v1/sync', { method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ known: {} }) }));
    return accountLedger(SyncAnswer.parse(await response.json()).changed, user.id);
}

/** Goa with two trips, one of them over and square, the other not. */
async function goaTwice() {
    const alice = await person('Alice');
    const bob = await person('Bob');
    const carol = await person('Carol');
    const goa = await groupOf(alice, [bob, carol]);
    await expense(goa.trip.id, alice, 90_000, [alice, bob, carol]);
    await expense(goa.trip.id, bob, 30_000, [alice, bob]);
    await prisma.settlement.create({ data: { tripId: goa.trip.id, fromId: carol.id, toId: alice.id, amount: 30_000, status: 'completed' } });
    const weekend = await prisma.trip.create({ data: { groupId: goa.group.id, title: 'One weekend', startDate: new Date('2026-12-05'), endDate: new Date('2026-12-06') } });
    await expense(weekend.id, carol, 60_000, [alice, bob, carol]);
    return { alice, bob, carol, goa, weekend };
}

describe('the trip recap', () => {
    it('is the same on the phone as on the website, for each trip and each person', async () => {
        const { alice, bob, carol, goa, weekend } = await goaTwice();
        const now = new Date();
        for (const user of [alice, bob, carol]) {
            const ledger = await phoneOf(user);
            // The phone calls you ME; the website calls you by your id.
            const asWebsite = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(`"${ME}"`, `"${user.id}"`));
            for (const tripId of [null, goa.trip.id, weekend.id]) {
                const website = (await groupRecap(user.id, goa.group.id, tripId, now))!;
                const phone = phoneRecap(ledger, goa.group.id, tripId, now)!;
                expect(website.recap).not.toBeNull();
                expect(asWebsite(phone.recap)).toEqual(JSON.parse(JSON.stringify(website.recap)));
                expect(phone.trip.id).toBe(website.trip.id);
                expect(phone.trips.map((trip) => trip.title)).toEqual(website.trips.map((trip) => trip.title));
            }
        }
    });

    it('is for the group’s members only', async () => {
        const { goa } = await goaTwice();
        const stranger = await person('Mallory');
        expect(await groupRecap(stranger.id, goa.group.id)).toBeNull();
    });
});
