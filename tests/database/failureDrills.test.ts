/**
 * Failure drills (docs/mobile/ROADMAP.md, Phase 8 step 6): the phone's own sending code against the
 * server's own routes and a real Postgres, while the network and the server fail in the ways they
 * do on a trip: no signal, an answer lost, cut off or never finished, the Wi-Fi's sign-in page, too
 * many requests, a server error, and the app closed halfway.
 *
 * What must hold every time: nothing you saved is lost, nothing is saved twice, what you did last is
 * what counts, and you stay signed in.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCourier, TRIES, type Kept, type Standing } from '../../apps/mobile/src/data/flush';
import { makeExpense, ME, type Expense, type Group } from '../../apps/mobile/src/data/ledger';
import { changingExpense, deleting, deletingPersonal, editingPersonal, reviveChanges, sharesBody, withChanges, type Change } from '../../apps/mobile/src/data/outbox';
import { accountLedger } from '../../apps/mobile/src/data/account';
import { prisma } from '@/lib/db';
import { emptyDatabase, expense as savedExpense, groupOf, person } from './fixtures';
import { phoneOf } from './phoneNetwork';

beforeAll(() => {
    process.env.MOBILE_TOKEN_SECRET = 'a-database-test-secret-of-32-characters-or-more';
});
beforeEach(emptyDatabase);
afterAll(() => prisma.$disconnect());

type Someone = Awaited<ReturnType<typeof person>>;
const uuid = () => crypto.randomUUID();

/** Asha's phone in a group with Ravi, with a queue kept as the app keeps it. */
async function trip() {
    const asha = await person('Asha');
    const ravi = await person('Ravi');
    const { group, trip } = await groupOf(asha, [ravi]);
    const phone = await phoneOf(asha);
    let kept: Kept = { groups: [], changes: [], stuck: [], personal: [], receipts: {}, became: {}, syncedAt: null };
    let standing: Standing = 'idle';
    /** The courier as the app makes it, without its own timers: each try here is one the test asks for. */
    const courierFor = (client: typeof phone.api) => {
        const courier = createCourier(client, { read: () => kept, write: (change) => void (kept = change(kept)), standing: (next) => void (standing = next) });
        courier.stop();
        return courier;
    };
    const serverId = (id: string) => (id === ME ? asha.id : id);
    const local: Group = { id: group.id, name: 'Goa', emoji: '🏖️', memberIds: [ME, ravi.id] };
    let courier = courierFor(phone.api);

    const self = {
        asha, ravi, group, trip, phone, net: phone.net,
        get kept() { return kept; },
        get standing() { return standing; },
        change: (to: (now: Kept) => Kept) => void (kept = to(kept)),
        /** What the screens show: what the server sent, with what still waits on top. */
        shown: () => withChanges(accountLedger(kept.groups, asha.id), kept.changes),
        queue: (change: Change) => { kept = { ...kept, changes: [...kept.changes, change] }; },
        add(title: string, amount: number): Expense {
            const id = uuid();
            const made = makeExpense({ id, groupId: group.id, title, category: 'food', amount, payerId: ME, createdAt: new Date() }, local, serverId);
            self.queue({ kind: 'expense', id, local: made, body: { clientId: id, groupId: group.id, payerId: asha.id, ...sharesBody(made, local.memberIds, serverId) } });
            return made;
        },
        /** Changes an expense as the screens show it. */
        edit(title: string, amount: number) {
            const before = self.shown().expenses.find((expense) => expense.title === title)!;
            const after: Expense = { ...makeExpense({ ...before, amount, splitType: undefined, among: local.memberIds }, local, serverId), id: before.id, updatedAt: before.updatedAt };
            kept = { ...kept, changes: changingExpense(kept.changes, { before, after, among: local.memberIds, serverId }) };
        },
        remove(title: string) {
            const gone = self.shown().expenses.find((expense) => expense.title === title)!;
            kept = { ...kept, changes: deleting(kept.changes, gone.id, group.id) };
        },
        say(content: string) {
            const id = uuid();
            self.queue({ kind: 'message', id, groupId: group.id, body: { content, type: 'text' }, local: { id, groupId: group.id, fromId: ME, text: content, at: new Date() } });
        },
        /** The phone tries: what waits goes, then the server's news comes. */
        flush: () => courier.catchUp(),
        /** The app closed and opened again: all it has is what was on the phone. */
        restart() {
            courier = courierFor(phone.restart());
            kept = { ...kept, changes: reviveChanges(JSON.stringify(kept.changes)) };
        },
        onServer: async () => (await prisma.transaction.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' } })).map((row) => `${row.title} ${row.amount}`),
    };
    return self;
}

/** Everything the server wrote so far, as if it had been this many minutes ago. */
async function minutesPass(minutes: number) {
    const ago = `${minutes} minutes`;
    await prisma.$executeRaw`UPDATE "RefreshToken" SET "usedAt" = "usedAt" - ${ago}::interval, "createdAt" = "createdAt" - ${ago}::interval`;
    await prisma.$executeRaw`UPDATE "Settlement" SET "createdAt" = "createdAt" - ${ago}::interval`;
    await prisma.$executeRaw`UPDATE "GroupMessage" SET "createdAt" = "createdAt" - ${ago}::interval`;
}

const payment = (t: { group: { id: string } }, to: Someone, amount: number, more: Partial<Extract<Change, { kind: 'payment' }>> = {}): Change => {
    const id = uuid();
    return { kind: 'payment', id, cash: true, body: { groupId: t.group.id, toUserId: to.id, amount, method: 'cash' }, local: { id, groupId: t.group.id, fromId: ME, toId: to.id, amount, method: 'cash', status: 'paid_pending', createdAt: new Date() }, ...more };
};

describe('staying signed in', () => {
    it('the answer to a refresh is lost, and the phone only gets signal again ten minutes later', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.always = { path: /refresh$/, fault: 'answer lost' };
        await t.flush();
        expect(t.kept.changes).toHaveLength(1);
        t.net.always = null;
        await minutesPass(10);
        await t.flush();
        expect(t.phone.kept.endedWith).toBeUndefined();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });

    it('the app is closed while a refresh is on its way', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.always = { path: /refresh$/, fault: 'answer cut' };
        await t.flush();
        t.net.always = null;
        t.restart();
        await minutesPass(45);
        await t.flush();
        expect(t.phone.kept.endedWith).toBeUndefined();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });

    it('the server breaks or the Wi-Fi’s sign-in page answers: the session and the change both wait', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        for (const [fault, said] of [['server error', 'trouble'], ['wifi page', 'wifi'], ['busy', 'busy']] as const) {
            t.net.always = { path: /refresh$/, fault };
            await t.flush();
            expect(t.standing).toBe(said);
            expect(t.kept.changes).toHaveLength(1);
        }
        t.net.always = null;
        expect(t.phone.kept.session).not.toBeNull();
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });
});

describe('an answer that never arrives', () => {
    it('a message is posted once', async () => {
        const t = await trip();
        t.say('Reached the villa');
        t.net.faults = ['answer lost'];
        await t.flush();
        await minutesPass(5);
        await t.flush();
        expect(await prisma.groupMessage.count()).toBe(1);
        expect(t.kept.changes).toEqual([]);
    });

    it('cash someone handed you is recorded once, though more is still owed', async () => {
        const t = await trip();
        await savedExpense(t.trip.id, t.asha, 200_000, [t.asha, t.ravi]); // Ravi owes ₹1,000
        t.queue(payment(t, t.asha, 40_000, { received: true, body: { groupId: t.group.id, toUserId: t.asha.id, fromUserId: t.ravi.id, amount: 40_000, method: 'cash' } }));
        t.net.faults = [null, 'answer lost'];
        await t.flush();
        await minutesPass(10);
        await t.flush();
        expect(await prisma.settlement.findMany({ select: { amount: true, status: true } })).toEqual([{ amount: 40_000, status: 'completed' }]);
        expect(t.kept.stuck).toEqual([]);
    });

    it('a payment you made is recorded once, though they confirmed it before the phone tried again', async () => {
        const t = await trip();
        await savedExpense(t.trip.id, t.ravi, 200_000, [t.asha, t.ravi]); // Asha owes ₹1,000
        t.queue(payment(t, t.ravi, 40_000));
        t.net.faults = [null, 'answer lost'];
        await t.flush();
        await prisma.settlement.updateMany({ data: { status: 'completed' } });
        await minutesPass(10);
        await t.flush();
        expect(await prisma.settlement.findMany({ select: { amount: true, status: true } })).toEqual([{ amount: 40_000, status: 'completed' }]);
        expect(t.kept.stuck).toEqual([]);
    });

    it('confirming a payment again is done, not refused', async () => {
        const t = await trip();
        await savedExpense(t.trip.id, t.asha, 200_000, [t.asha, t.ravi]);
        const paid = await prisma.settlement.create({ data: { tripId: t.trip.id, fromId: t.ravi.id, toId: t.asha.id, amount: 40_000, status: 'paid_pending', method: 'upi' } });
        await t.flush();
        t.queue({ kind: 'move', id: 'move-1', settlementId: paid.id, groupId: t.group.id, action: 'approve' });
        t.net.faults = ['answer lost'];
        await t.flush();
        await t.flush();
        expect(t.kept.stuck).toEqual([]);
        expect(t.kept.changes).toEqual([]);
        expect(t.shown().settlements.map((settlement) => settlement.status)).toEqual(['completed']);
    });

    it.each(['answer lost', 'answer cut', 'answer stalls'] as const)('an expense is saved once (%s)', async (fault) => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.faults = [fault];
        await t.flush();
        expect(t.kept.changes).toHaveLength(1);
        t.restart();
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
        expect(t.kept.stuck).toEqual([]);
    });
});

describe('what you do while a change is on its way', () => {
    it('an expense changed after its answer was lost keeps the change', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.faults = ['answer lost'];
        await t.flush();
        t.edit('Lunch', 750_00);
        expect(t.shown().expenses.map((expense) => expense.amount)).toEqual([750_00]);
        t.restart();
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 75000']);
    });

    it('so does one changed while it was being sent, twice', async () => {
        const t = await trip();
        await t.flush();
        t.add('Lunch', 600_00);
        t.net.meanwhile = () => {
            t.edit('Lunch', 700_00);
            t.edit('Lunch', 750_00);
        };
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 75000']);
        expect(t.shown().expenses.map((expense) => `${expense.title} ${expense.amount}`)).toEqual(await t.onServer());
    });

    it('a change to a change that was lost: the last one counts', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        await t.flush();
        await t.flush();
        t.edit('Lunch', 700_00);
        t.net.faults = ['answer lost'];
        await t.flush();
        t.edit('Lunch', 750_00);
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 75000']);
        expect(t.kept.stuck).toEqual([]);
    });

    it.each([['after its answer was lost', false], ['while it was being sent', true]])('an expense deleted %s stays deleted', async (_when, during) => {
        const t = await trip();
        t.add('Mistake', 600_00);
        if (during) t.net.meanwhile = () => t.remove('Mistake');
        else t.net.faults = ['answer lost'];
        await t.flush();
        if (!during) t.remove('Mistake');
        expect(t.shown().expenses).toEqual([]);
        t.restart();
        await t.flush();
        expect(await t.onServer()).toEqual([]);
        await t.flush();
        expect(t.shown().expenses).toEqual([]);
    });
});

describe('a server or a network in trouble', () => {
    it('too many requests: the change waits its turn instead of being given up', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.faults = ['busy'];
        await t.flush();
        expect(t.kept.stuck).toEqual([]);
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });

    it('eight messages written with no signal all arrive, in order', async () => {
        const t = await trip();
        const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
        words.forEach(t.say);
        t.net.offline = true;
        await t.flush();
        t.net.offline = false;
        await t.flush();
        await minutesPass(1);
        await t.flush();
        expect((await prisma.groupMessage.findMany({ orderBy: { createdAt: 'asc' } })).map((message) => message.content)).toEqual(words);
        expect(t.kept.stuck).toEqual([]);
    });

    it('the Wi-Fi’s sign-in page isn’t taken for an answer', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.faults = ['wifi page'];
        await t.flush();
        expect(t.kept.changes).toHaveLength(1);
        expect(t.kept.stuck).toEqual([]);
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });

    it('an edit to an older copy that only changes who paid is refused, not called done', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        await t.flush();
        await t.flush();
        const row = await prisma.transaction.findFirstOrThrow();
        await prisma.transaction.update({ where: { id: row.id }, data: { title: 'Lunch and chai' } }); // someone else, since
        t.queue({ kind: 'edit_expense', id: 'edit-1', expenseId: row.id, groupId: t.group.id, body: { payers: [{ userId: t.ravi.id, amount: 600_00 }], expectedUpdatedAt: row.updatedAt.toISOString() }, local: { ...t.shown().expenses[0], payerId: t.ravi.id } });
        await t.flush();
        expect((await prisma.transaction.findFirstOrThrow()).payerId).toBe(t.asha.id);
        expect(t.kept.stuck).toHaveLength(1);
    });

    it('one change the server always breaks on is set aside, and the rest goes', async () => {
        const t = await trip();
        await t.flush();
        t.add('Lunch', 600_00);
        t.say('See you there');
        t.net.always = { path: /expenses$/, fault: 'server error' };
        for (let tries = 1; tries < TRIES; tries++) await t.flush();
        expect(t.kept.stuck).toEqual([]);
        expect(await prisma.groupMessage.count()).toBe(0);
        await t.flush();
        expect(t.kept.stuck).toMatchObject([{ change: { kind: 'expense' }, why: 'Couldn’t save that. Try again.' }]);
        expect(await prisma.groupMessage.count()).toBe(1);

        // Working again: "Try again" sends it, once.
        t.net.always = null;
        t.change((kept) => ({ ...kept, stuck: [], changes: kept.stuck.map((entry) => entry.change) }));
        await t.flush();
        expect(await t.onServer()).toEqual(['Lunch 60000']);
    });

    it('with the whole server down, nothing is ever set aside', async () => {
        const t = await trip();
        t.add('Lunch', 600_00);
        t.net.always = { path: /./, fault: 'server error' };
        for (let tries = 0; tries < TRIES + 3; tries++) await t.flush();
        expect(t.standing).toBe('trouble');
        expect(t.kept.stuck).toEqual([]);
        expect(t.kept.changes).toHaveLength(1);
    });

    it('news written before your expense arrived doesn’t take it off the screen again', async () => {
        const t = await trip();
        await t.flush();
        // The news is asked for and written; on its way back, the expense is saved.
        t.net.meanwhile = () => {
            t.add('Lunch', 600_00);
            void t.flush();
        };
        t.net.slowNews = 60;
        await savedExpense(t.trip.id, t.ravi, 200_000, [t.asha, t.ravi]);
        await t.flush();
        expect(t.kept.changes).toEqual([]);
        expect(t.shown().expenses.map((expense) => expense.title).sort()).toContain('Lunch');
    });

    it('a photo attached before the expense was sent stays with it, and its open page finds it', async () => {
        const t = await trip();
        await t.flush();
        const lunch = t.add('Lunch', 600_00);
        t.change((kept) => ({ ...kept, receipts: { [lunch.id]: 'file:///receipt.jpg' } }));
        await t.flush();
        const id = t.kept.became[lunch.id];
        expect(t.shown().expenses.map((expense) => expense.id)).toEqual([id]);
        expect(t.kept.receipts).toEqual({ [id]: 'file:///receipt.jpg' });
    });
});

describe('money that’s only yours', () => {
    const chai = () => {
        const id = uuid();
        const date = new Date();
        const item = { id, title: 'Chai', amount: 2_000, category: 'food', date };
        const change: Change = { kind: 'personal', id, local: item, body: { clientId: id, title: 'Chai', amount: 2_000, category: 'food', date: date.toISOString() } };
        return { item, change };
    };

    it('is saved once, with what you changed while it was on its way', async () => {
        const t = await trip();
        const { item, change } = chai();
        t.queue(change);
        t.net.faults = ['answer lost'];
        await t.flush();
        t.change((kept) => ({ ...kept, changes: editingPersonal(kept.changes, item.id, { amount: 2_500 }, { ...item, amount: 2_500 }) }));
        expect(t.shown().personal).toMatchObject([{ title: 'Chai', amount: 2_500, pending: true }]);
        t.restart();
        await t.flush();
        expect(await prisma.personalExpense.findMany({ select: { title: true, amount: true } })).toEqual([{ title: 'Chai', amount: 2_500 }]);
        expect(t.kept.personal).toMatchObject([{ title: 'Chai', amount: 2_500 }]);
    });

    it('deleted after its answer was lost, it stays deleted', async () => {
        const t = await trip();
        const { item, change } = chai();
        t.queue(change);
        t.net.faults = ['answer lost'];
        await t.flush();
        t.change((kept) => ({ ...kept, changes: deletingPersonal(kept.changes, item.id) }));
        await t.flush();
        expect(await prisma.personalExpense.count()).toBe(0);
        expect(t.kept.stuck).toEqual([]);
    });
});
