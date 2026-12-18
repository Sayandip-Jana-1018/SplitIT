import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ExpenseSaved, GroupBadges, Habits, InviteLink, MeAnswer, SettlementSaved } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';
import { istDay, istWeek } from '@/lib/indiaTime';
import { startSession } from '@/lib/mobileAuth';
import { closeAccount } from '@/lib/services/account';
import { createExpense, deleteExpense } from '@/lib/services/expenses';
import { deleteGroup } from '@/lib/services/groups';
import { changeHabits, habitsOf } from '@/lib/services/habits';
import { addPlaceholder, claimPlaceholder } from '@/lib/services/placeholders';
import { transitionSettlement } from '@/lib/settlementTransitions';
import { emptyDatabase, groupOf, person } from './fixtures';

// Good habits (Phase 7 step 3) on a real Postgres, through the routes the apps call: what earns,
// what takes it back, and the ways someone might try to earn for nothing.

const habitsRoute = await import('@/app/api/v1/habits/route');
const expensesRoute = await import('@/app/api/v1/expenses/route');
const expenseRoute = await import('@/app/api/v1/expenses/[id]/route');
const settlementsRoute = await import('@/app/api/v1/settlements/route');
const inviteRoute = await import('@/app/api/v1/groups/[groupId]/invite/route');
const joinRoute = await import('@/app/api/v1/groups/join/route');
const invitationsRoute = await import('@/app/api/v1/invitations/route');
const invitationRoute = await import('@/app/api/v1/invitations/[id]/route');
const badgesRoute = await import('@/app/api/v1/groups/[groupId]/badges/route');
const meRoute = await import('@/app/api/v1/me/route');

beforeAll(() => {
    process.env.MOBILE_TOKEN_SECRET = 'a-database-test-secret-of-32-characters-or-more';
});
beforeEach(emptyDatabase);
afterAll(() => prisma.$disconnect());

type Who = { id: string; name: string | null };
const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

const request = async (user: Who, path: string, body?: object, method = body ? 'POST' : 'GET') => {
    const { accessToken } = await startSession(user.id, { platform: 'android' });
    return new Request(`https://splitit.test${path}`, { method, headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
};
const habits = async (user: Who) => Habits.parse(await (await habitsRoute.GET(await request(user, '/api/v1/habits'))).json());
const points = async (user: Who) => (await habits(user)).points;

async function add(user: Who, groupId: string, amount = 60_000, over: object = {}) {
    const answer = await expensesRoute.POST(await request(user, '/api/v1/expenses', { clientId: randomUUID(), groupId, title: 'Dinner', amount, ...over }));
    return ExpenseSaved.parse(await answer.json()).expense.id;
}

/** `from` pays `to`, who confirms it. */
async function settle(from: Who, to: Who, groupId: string, amount: number, confirm = true) {
    const answer = await settlementsRoute.POST(await request(from, '/api/v1/settlements', { groupId, toUserId: to.id, amount }));
    const { settlement } = SettlementSaved.parse(await answer.json());
    await transitionSettlement({ settlementId: settlement.id, actorId: from.id, action: 'mark_paid' });
    if (confirm) await transitionSettlement({ settlementId: settlement.id, actorId: to.id, action: 'approve' });
    return settlement.id;
}

async function goa() {
    const [asha, ravi] = [await person('Asha'), await person('Ravi')];
    const { group, trip } = await groupOf(asha, [ravi]);
    return { asha, ravi, group, trip };
}

describe('earning', () => {
    it('the one who added it earns, whoever paid; paying back earns once it’s confirmed', async () => {
        const { asha, ravi, group } = await goa();
        await add(asha, group.id, 60_000, { payerId: ravi.id });
        expect(await habits(asha)).toMatchObject({ points: 2, streak: { weeks: 1, thisWeek: 'counts' }, owing: [{ amount: 30_000, overdue: false }] });
        expect(await points(ravi)).toBe(0);

        const paid = await settle(asha, ravi, group.id, 30_000, false);
        expect(await habits(asha)).toMatchObject({ points: 2, owing: [] });
        await transitionSettlement({ settlementId: paid, actorId: ravi.id, action: 'approve' });
        const after = await habits(asha);
        expect(after).toMatchObject({ points: 17, monthPoints: 17 });
        expect(after.recent.map((award) => award.title)).toEqual(['Paid Ravi back within a week', 'Added Dinner']);
        // Being paid is nothing you did.
        expect(await points(ravi)).toBe(0);
    });

    it('a confirmation that comes late doesn’t make you late', async () => {
        const { asha, ravi, group } = await goa();
        await prisma.user.updateMany({ data: { createdAt: ago(60) } });
        const id = await add(ravi, group.id);
        await prisma.transaction.update({ where: { id }, data: { createdAt: ago(20), date: ago(20) } });
        const paid = await settle(asha, ravi, group.id, 30_000, false);
        await prisma.settlement.update({ where: { id: paid }, data: { paidAt: ago(17) } });
        await transitionSettlement({ settlementId: paid, actorId: ravi.id, action: 'approve' });
        expect((await prisma.settlement.findUniqueOrThrow({ where: { id: paid } })).paidAt!.getTime()).toBeLessThan(ago(16).getTime());
        const after = await habits(asha);
        expect(after.recent[0]).toMatchObject({ kind: 'quick' });
        // Nothing was ever overdue, so every week it touched counts: one or two, depending on today.
        const weeks = new Set([ago(20), ago(17)].map((at) => istWeek(istDay(at)))).size;
        expect(after.streak).toMatchObject({ best: weeks, thisWeek: 'quiet' });
    });

    it('sent back, a payment is owed again', async () => {
        const { asha, ravi, group } = await goa();
        await add(ravi, group.id);
        const paid = await settle(asha, ravi, group.id, 30_000, false);
        await transitionSettlement({ settlementId: paid, actorId: ravi.id, action: 'send_back' });
        expect((await prisma.settlement.findUniqueOrThrow({ where: { id: paid } })).paidAt).toBeNull();
        expect((await habits(asha)).owing).toMatchObject([{ amount: 30_000 }]);
    });
});

describe('earning for nothing doesn’t work', () => {
    it('deleting an expense takes back its points, its receipt’s, and what paying for it earned', async () => {
        const { asha, ravi, group, trip } = await goa();
        const mine = await createExpense(asha, { tripId: trip.id, title: 'Lunch', amount: 40_000, category: 'food', method: 'cash', splitType: 'equal' }, null);
        if (!mine.ok) throw new Error(mine.error);
        await prisma.transaction.update({ where: { id: mine.expense.id }, data: { receiptUrl: 'receipt/1' } });
        const theirs = await add(ravi, group.id, 80_000);
        await settle(asha, ravi, group.id, 20_000);
        expect(await points(asha)).toBe(2 + 3 + 15);

        await deleteExpense(asha, mine.expense.id);
        // Lunch was covering part of what Asha owed, so the payment no longer finishes the debt either.
        expect(await points(asha)).toBe(0);
        await deleteExpense(asha, theirs);
        expect(await habits(asha)).toMatchObject({ points: 0, recent: [], kinds: [] });
    });

    it('adding and deleting all day leaves nothing, and a day of adding stops at its limit', async () => {
        const { asha, group } = await goa();
        for (let i = 0; i < 4; i += 1) await deleteExpense(asha, await add(asha, group.id));
        expect(await points(asha)).toBe(0);
        for (let i = 0; i < 5; i += 1) await add(asha, group.id);
        expect(await points(asha)).toBe(3 * 2);
    });

    it('nor do expenses with only yourself or a made-up friend, or paying one', async () => {
        const asha = await person('Asha');
        const { group } = await groupOf(asha, []);
        await add(asha, group.id);
        const ghost = await addPlaceholder(asha, group.id, 'Ghost');
        if (!ghost.ok) throw new Error(ghost.error);
        await add(asha, group.id, 60_000, { payerId: ghost.value.userId });
        const trip = await prisma.trip.findFirstOrThrow({ where: { groupId: group.id } });
        await prisma.settlement.create({ data: { tripId: trip.id, fromId: asha.id, toId: ghost.value.userId, amount: 30_000, status: 'completed', paidAt: new Date() } });
        expect(await points(asha)).toBe(0);
        // Once a real friend is behind the name, it was shared after all.
        await claimPlaceholder(await person('Ravi'), ghost.value.claimToken);
        expect((await habits(asha)).kinds.map((row) => row.kind)).toEqual(['quick', 'friend', 'expense']);
    });

    it('nor what a repeat adds by itself', async () => {
        const { asha, trip } = await goa();
        await createExpense(asha, { tripId: trip.id, title: 'Rent', amount: 60_000, category: 'stay', method: 'cash', splitType: 'equal' }, `${asha.id}:recurring:rule:2026-12-01`);
        expect(await habits(asha)).toMatchObject({ points: 0, streak: { weeks: 1 } });
    });

    it('a group tidied away once square keeps its points; one made and deleted the same week doesn’t', async () => {
        const { asha, ravi, group } = await goa();
        await add(asha, group.id, 60_000, { payerId: ravi.id });
        await settle(asha, ravi, group.id, 30_000);
        expect(await points(asha)).toBe(17);
        await prisma.group.update({ where: { id: group.id }, data: { createdAt: ago(10) } });
        expect((await deleteGroup(asha, group.id)).ok).toBe(true);
        expect(await habits(asha)).toMatchObject({ points: 17, recent: [{ group: { name: 'Goa', open: false } }, {}] });
        await prisma.group.update({ where: { id: group.id }, data: { createdAt: ago(2) } });
        expect(await points(asha)).toBe(0);
    });
});

describe('earning for nothing doesn’t work, whatever else is tried (Phase 7 step 6)', () => {
    async function edit(user: Who, id: string, change: object) {
        const answer = await expenseRoute.PATCH(await request(user, `/api/v1/expenses/${id}`, change, 'PATCH'), { params: Promise.resolve({ id }) });
        expect(answer.status).toBe(200);
    }

    it('six added at the same moment still stop at the day’s limit; deleted, they leave nothing', async () => {
        const { asha, group } = await goa();
        const ids = await Promise.all(Array.from({ length: 6 }, () => add(asha, group.id)));
        expect(new Set(ids).size).toBe(6);
        expect(await points(asha)).toBe(3 * 2);
        for (const id of ids) await deleteExpense(asha, id);
        expect(await points(asha)).toBe(0);
    });

    it('an add the phone sends again, having lost the answer, is one expense and earns once', async () => {
        const { asha, group } = await goa();
        const body = { clientId: randomUUID(), groupId: group.id, title: 'Dinner', amount: 60_000 };
        const send = async () => ExpenseSaved.parse(await (await expensesRoute.POST(await request(asha, '/api/v1/expenses', body))).json()).expense.id;
        expect(await send()).toBe(await send());
        expect(await habits(asha)).toMatchObject({ points: 2, kinds: [{ kind: 'expense', times: 1 }] });
    });

    it('saying an expense happened on other days earns nothing for adding it', async () => {
        const { asha, trip } = await goa();
        for (const days of [1, 2, 3]) {
            const made = await createExpense(asha, { tripId: trip.id, title: 'Cab', amount: 40_000, category: 'transport', method: 'cash', splitType: 'equal', date: ago(days) }, null);
            if (!made.ok) throw new Error(made.error);
        }
        expect(await points(asha)).toBe(0);
    });

    it('changing an expense up and down between payments still earns one payback', async () => {
        const { asha, ravi, group } = await goa();
        await prisma.user.updateMany({ data: { createdAt: ago(30) } });
        const id = await add(ravi, group.id);
        await prisma.transaction.update({ where: { id }, data: { createdAt: ago(3), date: ago(3) } });
        const first = await settle(asha, ravi, group.id, 30_000);
        await prisma.settlement.update({ where: { id: first }, data: { paidAt: ago(2), createdAt: ago(2), updatedAt: ago(2) } });
        expect(await points(asha)).toBe(15);

        // Ravi makes it bigger: the first payment no longer finishes what Asha owes, the second does.
        await edit(ravi, id, { amount: 120_000 });
        expect(await habits(asha)).toMatchObject({ points: 0, owing: [{ amount: 30_000 }] });
        await settle(asha, ravi, group.id, 30_000);
        expect(await habits(asha)).toMatchObject({ points: 15, owing: [], kinds: [{ kind: 'quick', times: 1 }] });

        // And back: the first finishes it again, and the second was more than was owed.
        await edit(ravi, id, { amount: 60_000 });
        expect(await habits(asha)).toMatchObject({ points: 15, owing: [], kinds: [{ kind: 'quick', times: 1 }] });
    });

    it('money can’t go round in a circle: paying someone who owes you is refused, and handing back what you were never owed earns nothing', async () => {
        const { asha, ravi, group } = await goa();
        const id = await add(ravi, group.id);
        const backwards = await settlementsRoute.POST(await request(ravi, '/api/v1/settlements', { groupId: group.id, toUserId: asha.id, amount: 10_000 }));
        expect(backwards.status).toBeGreaterThanOrEqual(400);

        await settle(asha, ravi, group.id, 30_000);
        expect(await points(asha)).toBe(15);
        await deleteExpense(ravi, id);
        expect(await points(asha)).toBe(0);
        // Ravi now holds 30,000 he was never owed. Giving it back is only fair, and earns neither of them anything.
        await settle(ravi, asha, group.id, 30_000);
        expect([await points(asha), await points(ravi)]).toEqual([0, 0]);
    });

    it('an expense deleted on its own stays deleted when its group is tidied away later', async () => {
        const { asha, ravi, group } = await goa();
        await deleteExpense(asha, await add(asha, group.id));
        await add(asha, group.id, 60_000, { payerId: ravi.id });
        await settle(asha, ravi, group.id, 30_000);
        await prisma.group.update({ where: { id: group.id }, data: { createdAt: ago(10) } });
        expect((await deleteGroup(asha, group.id)).ok).toBe(true);
        expect(await habits(asha)).toMatchObject({ points: 2 + 15, kinds: [{ kind: 'quick', times: 1 }, { kind: 'expense', times: 1 }] });
    });

    it('a level’s coin turn and its finish can’t be claimed before the level is reached', async () => {
        const { asha } = await goa();
        const asked = await habitsRoute.PATCH(await request(asha, '/api/v1/habits', { seen: 9 }, 'PATCH'));
        expect(Habits.parse(await asked.json()).progress).toMatchObject({ level: 1, seen: 1 });
        expect((await habitsRoute.PATCH(await request(asha, '/api/v1/habits', { finish: 'pearl' }, 'PATCH'))).status).toBe(409);
        expect((await habits(asha)).progress).toMatchObject({ level: 1, seen: 1, finish: 'classic' });
    });
});

describe('a friend from your invite', () => {
    const linkOf = async (user: Who, groupId: string) => InviteLink.parse(await (await inviteRoute.POST(await request(user, `/api/v1/groups/${groupId}/invite`, {}), { params: Promise.resolve({ groupId }) })).json());
    const join = async (user: Who, groupId: string, by: string | null) => {
        const { inviteCode } = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
        return (await joinRoute.POST(await request(user, '/api/v1/groups/join', { inviteCode, by }))).status;
    };
    const inviter = async (user: Who) => (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).invitedById;

    it('counts for whoever sent the link, once, when the friend is new', async () => {
        const { asha, ravi, group } = await goa();
        const meera = await person('Meera');
        const by = new URL((await linkOf(ravi, group.id)).url).searchParams.get('by');
        expect(await join(meera, group.id, by)).toBe(201);
        expect(await inviter(meera)).toBe(ravi.id);
        expect(await habits(ravi)).toMatchObject({ points: 20, recent: [{ kind: 'friend', title: 'Meera joined from your invite', group: null }] });
        expect(await points(asha)).toBe(0);

        // Her next group, by someone else's link, changes nothing.
        const { group: second } = await groupOf(asha, []);
        const { id: ashas } = await prisma.groupMember.findFirstOrThrow({ where: { groupId: second.id, userId: asha.id } });
        expect(await join(meera, second.id, ashas)).toBe(201);
        expect(await inviter(meera)).toBe(ravi.id);

        // Closing her account takes it back.
        await closeAccount(meera.id);
        expect(await points(ravi)).toBe(0);
    });

    it('not for someone already here, a link without a sender, or one from another group', async () => {
        const { asha, ravi, group } = await goa();
        const { group: other } = await groupOf(ravi, []);
        const { id: mine } = await prisma.groupMember.findFirstOrThrow({ where: { groupId: group.id, userId: asha.id } });
        const { id: elsewhere } = await prisma.groupMember.findFirstOrThrow({ where: { groupId: other.id, userId: ravi.id } });
        const [longHere, unsent, misled] = [await person('Old'), await person('Unsent'), await person('Misled')];
        await prisma.user.update({ where: { id: longHere.id }, data: { createdAt: ago(45) } });
        for (const [who, by] of [[longHere, mine], [unsent, null], [misled, elsewhere]] as const) {
            expect(await join(who, group.id, by)).toBe(201);
            expect(await inviter(who)).toBeNull();
        }
    });

    it('counts for an invitation in the app, and for the name you added that a friend claims', async () => {
        const { asha, group } = await goa();
        const [kiran, dev] = [await person('Kiran'), await person('Dev')];
        await invitationsRoute.POST(await request(asha, '/api/v1/invitations', { groupId: group.id, inviteeId: kiran.id }));
        const invitation = await prisma.groupInvitation.findFirstOrThrow({ where: { inviteeId: kiran.id } });
        await invitationRoute.POST(await request(kiran, `/api/v1/invitations/${invitation.id}`, { accept: true }), { params: Promise.resolve({ id: invitation.id }) });
        expect(await inviter(kiran)).toBe(asha.id);

        const added = await addPlaceholder(asha, group.id, 'Dev');
        if (!added.ok) throw new Error(added.error);
        expect((await claimPlaceholder(dev, added.value.claimToken)).ok).toBe(true);
        expect(await inviter(dev)).toBe(asha.id);
        expect(await points(asha)).toBe(40);
    });
});

describe('your progress', () => {
    const change = async (user: Who, body: object) => habitsRoute.PATCH(await request(user, '/api/v1/habits', body, 'PATCH'));
    const finish = async (user: Who) => MeAnswer.parse(await (await meRoute.GET(await request(user, '/api/v1/me'))).json()).me.finish;
    const badgesIn = async (user: Who, groupId: string) => badgesRoute.GET(await request(user, `/api/v1/groups/${groupId}/badges`), { params: Promise.resolve({ groupId }) });
    const shown = async (user: Who, groupId: string) => GroupBadges.parse(await (await badgesIn(user, groupId)).json()).people;
    /** Asha adds and pays back enough for level 2: 25 points. */
    const levelTwo = async () => {
        const made = await goa();
        await add(made.asha, made.group.id, 60_000, { payerId: made.ravi.id });
        await settle(made.asha, made.ravi, made.group.id, 30_000);
        await prisma.user.create({ data: { name: 'Meera', email: 'meera@splitit.test', invitedById: made.asha.id } });
        return made;
    };

    it('a level opens a finish, which your coins then wear everywhere, until it’s turned off', async () => {
        const { asha, ravi } = await levelTwo();
        expect((await habits(asha)).progress).toMatchObject({ level: 2, finish: 'classic', seen: 1, showBadges: false });
        expect(await finish(asha)).toBe('classic');
        expect((await change(ravi, { finish: 'gold' })).status).toBe(409);
        expect((await change(asha, { finish: 'gold' })).status).toBe(200);
        expect(await finish(asha)).toBe('gold');
        await change(asha, { on: false });
        expect(await finish(asha)).toBe('classic');
        await change(asha, { on: true });
        expect(await finish(asha)).toBe('gold');
    });

    it('two changes at once both stay', async () => {
        const { asha } = await levelTwo();
        await Promise.all([change(asha, { seen: 2 }), change(asha, { finish: 'gold' }), change(asha, { showBadges: true })]);
        expect((await habits(asha)).progress).toMatchObject({ seen: 2, finish: 'gold', showBadges: true });
        expect((await prisma.user.findUniqueOrThrow({ where: { id: asha.id } })).progress).toEqual({ seen: 2, finish: 'gold', showBadges: true });
    });

    it('a quest can’t be finished by adding and deleting, or all in one day', async () => {
        const { asha, group } = await goa();
        const expenses = async () => (await habits(asha)).progress?.quests.reduce((most, quest) => Math.max(most, quest.kind === 'expenses' || quest.kind === 'days' ? quest.have : 0), 0);
        for (let i = 0; i < 6; i += 1) await deleteExpense(asha, await add(asha, group.id));
        expect(await expenses()).toBe(0);
        for (let i = 0; i < 6; i += 1) await add(asha, group.id);
        expect(await expenses()).toBeLessThanOrEqual(3);
        expect((await habits(asha)).kinds.map((row) => row.kind)).toEqual(['expense']);
    });

    it('your badges show in your groups only once you say so, and only to people in them', async () => {
        const { asha, ravi, group } = await levelTwo();
        const stranger = await person('Stranger');
        expect(await shown(ravi, group.id)).toEqual([]);
        await change(asha, { showBadges: true });
        expect(await shown(ravi, group.id)).toEqual([{ userId: asha.id, badges: [{ id: 'first', name: 'First expense' }, { id: 'paid', name: 'First payback' }, { id: 'friend', name: 'Good company' }] }]);
        expect((await badgesIn(stranger, group.id)).status).toBe(404);
        await change(asha, { on: false });
        expect(await shown(ravi, group.id)).toEqual([]);
        await change(asha, { on: true, showBadges: false });
        expect(await shown(ravi, group.id)).toEqual([]);
    });
});

describe('turning it off', () => {
    it('counts and keeps nothing; on again, it’s all still there', async () => {
        const { asha, group } = await goa();
        await add(asha, group.id);
        const off = await habitsRoute.PATCH(await request(asha, '/api/v1/habits', { on: false }, 'PATCH'));
        expect(Habits.parse(await off.json())).toMatchObject({ on: false, points: 0, streak: { weeks: 0 }, owing: [] });
        expect(await habits(asha)).toMatchObject({ on: false });
        expect(await changeHabits(asha.id, { on: true })).toMatchObject({ on: true, points: 2 });
    });

    it('someone who isn’t there has none', async () => {
        expect(await habitsOf('nobody')).toBeNull();
        expect(await changeHabits('nobody', { on: false })).toBeNull();
    });
});
