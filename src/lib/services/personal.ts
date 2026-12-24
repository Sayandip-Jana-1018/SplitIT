import { Prisma } from '@prisma/client';
import type { NewPersonalExpense, PersonalEdit, PersonalExpense } from '@/lib/contract/v1';
import { prisma } from '@/lib/db';

/**
 * Personal expenses (docs/mobile/ROADMAP.md, Phase 6 step 3): money that's only yours, kept apart
 * from groups. They never touch a balance, and no one else can read, change or delete them: every
 * query here is by its owner. The website (/api/personal) and the phone (/api/v1/personal) both
 * call this, with the same shapes (src/lib/contract/v1.ts).
 *
 * A save is safe to repeat: the same clientId, or the same captured payment's UPI reference, finds
 * the one saved before instead of adding a second.
 */

export type PersonalOutcome<T> = { ok: true; value: T } | { ok: false; status: number; error: string; code: string };

/** As many as a list holds: years of personal spending for almost anyone. */
const LISTED = 2000;
/** A day's grace for clocks and time zones: a date later than that is a mistake. */
const FUTURE_GRACE_MS = 36 * 60 * 60_000;

const SELECT = { id: true, title: true, amount: true, category: true, date: true, note: true, reference: true, createdAt: true, updatedAt: true } as const;
type Row = Prisma.PersonalExpenseGetPayload<{ select: typeof SELECT }>;

const shape = (row: Row): PersonalExpense => ({
    id: row.id,
    title: row.title,
    amount: row.amount,
    category: row.category,
    date: row.date.toISOString(),
    note: row.note,
    reference: row.reference,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
});

const NOT_FOUND = { ok: false, status: 404, error: 'That expense isn’t here.', code: 'not_found' } as const;
const FUTURE = { ok: false, status: 400, error: 'That date is in the future.', code: 'bad_date' } as const;

const inFuture = (iso: string | undefined) => iso !== undefined && new Date(iso).getTime() > Date.now() + FUTURE_GRACE_MS;

/** Yours, newest first (by when the money went). */
export async function listPersonal(userId: string): Promise<PersonalExpense[]> {
    const rows = await prisma.personalExpense.findMany({ where: { userId }, select: SELECT, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: LISTED });
    return rows.map(shape);
}

/** The one saved before under this key or for this captured payment, if any. */
async function savedBefore(userId: string, key: string, reference: string | null | undefined) {
    const byKey = await prisma.personalExpense.findUnique({ where: { idempotencyKey: key }, select: { ...SELECT, userId: true } });
    if (byKey && byKey.userId === userId) return byKey;
    if (!reference) return null;
    return prisma.personalExpense.findUnique({ where: { userId_reference: { userId, reference } }, select: { ...SELECT, userId: true } });
}

export async function addPersonal(userId: string, input: NewPersonalExpense): Promise<PersonalOutcome<{ expense: PersonalExpense; replayed: boolean }>> {
    if (inFuture(input.date)) return FUTURE;
    const key = `${userId}:${input.clientId}`;
    const before = await savedBefore(userId, key, input.reference);
    if (before) return { ok: true, value: { expense: shape(before), replayed: true } };
    try {
        const row = await prisma.personalExpense.create({
            data: {
                userId,
                title: input.title,
                amount: input.amount,
                category: input.category,
                ...(input.date ? { date: new Date(input.date) } : {}),
                note: input.note || null,
                reference: input.reference || null,
                idempotencyKey: key,
            },
            select: SELECT,
        });
        return { ok: true, value: { expense: shape(row), replayed: false } };
    } catch (error) {
        // Two saves of the same one at once: the other one won, and this answers what it saved.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const winner = await savedBefore(userId, key, input.reference);
            if (winner) return { ok: true, value: { expense: shape(winner), replayed: true } };
        }
        throw error;
    }
}

export async function editPersonal(userId: string, id: string, edit: PersonalEdit): Promise<PersonalOutcome<{ expense: PersonalExpense }>> {
    if (inFuture(edit.date)) return FUTURE;
    const mine = await prisma.personalExpense.findFirst({ where: { id, userId }, select: { id: true } });
    if (!mine) return NOT_FOUND;
    const row = await prisma.personalExpense.update({
        where: { id },
        data: {
            ...(edit.title !== undefined ? { title: edit.title } : {}),
            ...(edit.amount !== undefined ? { amount: edit.amount } : {}),
            ...(edit.category !== undefined ? { category: edit.category } : {}),
            ...(edit.date !== undefined ? { date: new Date(edit.date) } : {}),
            ...(edit.note !== undefined ? { note: edit.note || null } : {}),
        },
        select: SELECT,
    });
    return { ok: true, value: { expense: shape(row) } };
}

/**
 * Gone for good: it was only ever yours, and touched no one's balance. `id` may be the clientId it
 * was saved under: a phone that never got the answer to that save knows it by no other name.
 */
export async function removePersonal(userId: string, id: string): Promise<PersonalOutcome<null>> {
    const removed = await prisma.personalExpense.deleteMany({ where: { userId, OR: [{ id }, { idempotencyKey: `${userId}:${id}` }] } });
    return removed.count === 0 ? NOT_FOUND : { ok: true, value: null };
}
