import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { balanceOf, loadGroupLedger } from '@/lib/ledger';
import { createExpense, deleteExpense, updateExpense } from '@/lib/services/expenses';
import { addPlaceholder, claimPlaceholder } from '@/lib/services/placeholders';
import { emptyDatabase, groupOf, person } from './fixtures';

// Expenses several people paid for (Phase 6 step 2), on a real Postgres, through the one service the
// website and the phone share.

beforeEach(emptyDatabase);
afterAll(() => prisma.$disconnect());

async function balances(groupId: string, ids: string[]) {
    const ledger = await loadGroupLedger(groupId);
    if (!ledger) throw new Error('no ledger');
    return Object.fromEntries(ids.map((id) => [id, balanceOf(ledger, id)]));
}

const dinner = (tripId: string, payers: { userId: string; amount: number }[]) => ({ tripId, title: 'Dinner', amount: 300_000, category: 'food', method: 'cash', splitType: 'equal' as const, payers });

describe('several payers', () => {
    it('are saved with their parts, the main payer named, and balances follow each part', async () => {
        const [asha, ravi, meera] = [await person('Asha'), await person('Ravi'), await person('Meera')];
        const { group, trip } = await groupOf(asha, [ravi, meera]);
        const saved = await createExpense(asha, dinner(trip.id, [{ userId: ravi.id, amount: 200_000 }, { userId: asha.id, amount: 100_000 }]), null);
        if (!saved.ok) throw new Error(saved.error);
        expect(saved.expense.payerId).toBe(ravi.id);
        expect(saved.expense.payers.map((part) => part.amount)).toEqual([200_000, 100_000]);
        // ₹3,000 shared by three: Ravi put in 2,000 (gets 1,000 back), Asha 1,000 (square), Meera owes 1,000.
        expect(await balances(group.id, [asha.id, ravi.id, meera.id])).toEqual({ [asha.id]: 0, [ravi.id]: 100_000, [meera.id]: -100_000 });
    });

    it('refuse parts that don’t add up or name someone outside the group', async () => {
        const [asha, ravi, stranger] = [await person('Asha'), await person('Ravi'), await person('Stranger')];
        const { trip } = await groupOf(asha, [ravi]);
        const short = await createExpense(asha, dinner(trip.id, [{ userId: ravi.id, amount: 200_000 }, { userId: asha.id, amount: 50_000 }]), null);
        expect(short).toMatchObject({ ok: false, code: 'bad_payer' });
        const outsider = await createExpense(asha, dinner(trip.id, [{ userId: stranger.id, amount: 200_000 }, { userId: asha.id, amount: 100_000 }]), null);
        expect(outsider).toMatchObject({ ok: false, code: 'bad_payer' });
        expect(await prisma.transaction.count()).toBe(0);
    });

    it('can be edited to one payer and back, and any payer may edit or delete', async () => {
        const [asha, ravi, meera] = [await person('Asha'), await person('Ravi'), await person('Meera')];
        const { group, trip } = await groupOf(asha, [ravi, meera]);
        const saved = await createExpense(asha, dinner(trip.id, [{ userId: ravi.id, amount: 200_000 }, { userId: meera.id, amount: 100_000 }]), null);
        if (!saved.ok) throw new Error(saved.error);

        // Meera paid part of it, so she may change it: now Asha paid it all.
        const single = await updateExpense(meera, saved.expense.id, { payers: [{ userId: asha.id, amount: 300_000 }] });
        expect(single).toMatchObject({ ok: true });
        expect(await prisma.transactionPayer.count()).toBe(0);
        expect(await balances(group.id, [asha.id, ravi.id, meera.id])).toEqual({ [asha.id]: 200_000, [ravi.id]: -100_000, [meera.id]: -100_000 });

        // Back to several, by Asha, the payer now.
        const several = await updateExpense(asha, saved.expense.id, { payers: [{ userId: asha.id, amount: 150_000 }, { userId: ravi.id, amount: 150_000 }] });
        if (!several.ok) throw new Error(several.error);
        expect(several.expense.payerId).toBe(asha.id);
        expect(await balances(group.id, [asha.id, ravi.id, meera.id])).toEqual({ [asha.id]: 50_000, [ravi.id]: 50_000, [meera.id]: -100_000 });

        // A new amount under several payers needs the parts again.
        expect(await updateExpense(asha, saved.expense.id, { amount: 360_000 })).toMatchObject({ ok: false, code: 'bad_payer' });

        // Ravi paid part of it: he may delete it.
        expect(await deleteExpense(ravi, saved.expense.id)).toMatchObject({ ok: true });
    });

    it('move with a claimed placeholder, and two payers who become one become one payer', async () => {
        const [asha, ravi] = [await person('Asha'), await person('Ravi')];
        const { group, trip } = await groupOf(asha, [ravi]);
        const added = await addPlaceholder(asha, group.id, 'Ravi (old)');
        if (!added.ok) throw new Error(added.error);
        const old = added.value.userId;
        const saved = await createExpense(asha, dinner(trip.id, [{ userId: ravi.id, amount: 100_000 }, { userId: old, amount: 200_000 }]), null);
        if (!saved.ok) throw new Error(saved.error);
        const before = await balances(group.id, [asha.id, ravi.id, old]);

        expect((await claimPlaceholder(ravi, added.value.claimToken)).ok).toBe(true);

        expect(await prisma.transactionPayer.count()).toBe(0);
        expect((await prisma.transaction.findUniqueOrThrow({ where: { id: saved.expense.id } })).payerId).toBe(ravi.id);
        const after = await balances(group.id, [asha.id, ravi.id]);
        expect(after[asha.id]).toBe(before[asha.id]);
        expect(after[ravi.id]).toBe(before[ravi.id] + before[old]);
    });
});
