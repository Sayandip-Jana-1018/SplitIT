import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { balanceOf, loadGroupLedgers, pendingSettlementsOf } from '@/lib/ledger';
import { formatCurrency } from '@/lib/utils';

/** What the people and history an account leaves behind call it from now on. */
const DELETED_USER_NAME = 'Deleted user';

export class DeletionRefused extends Error {
    constructor(message: string, readonly status = 409) {
        super(message);
    }
}

export interface DeletionOutcome {
    groupsLeft: number;
    groupsHandedOver: number;
    groupsClosed: number;
}

/**
 * Deletes an account without breaking anyone else's money history.
 *
 * Expenses, shares and payments belong to groups as much as to the person, so
 * they stay, and the person is erased from them instead: name, email, photo,
 * password, phone and UPI ID go, and the history shows "Deleted user". Every
 * group then still adds up to zero.
 *
 * - Refused while the person owes or is owed anything, or has a payment still
 *   open, in any group: leaving would strand that money (D-063).
 * - A group they own passes to its longest-standing admin, else its
 *   longest-standing member; a group nobody else is in is closed.
 * - They leave every group; everything personal is deleted: sign-in links
 *   (a later Google or GitHub sign-in makes a new account), contacts, budgets,
 *   personal expenses, repeats they set up, AI chat, notifications, pending
 *   invitations, and emailed links and codes.
 * - Every session ends (tokenVersion), and the address is free to sign up again.
 *
 * One serializable transaction: nothing is half-deleted, and money moving at
 * the same moment makes it refuse instead of slipping past the check.
 */
export async function deleteAccount(userId: string): Promise<DeletionOutcome> {
    const run = async (tx: Prisma.TransactionClient): Promise<DeletionOutcome> => {
        const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
        if (!user) throw new DeletionRefused('Account not found', 404);

        const groups = await tx.group.findMany({
            where: { deletedAt: null, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
            select: { id: true, ownerId: true },
        });
        const ledgers = await loadGroupLedgers(groups.map((group) => group.id), tx);

        const open = ledgers.flatMap((ledger) => {
            const balance = balanceOf(ledger, userId);
            if (balance < 0) return [`you owe ${formatCurrency(-balance)} in ${ledger.groupName}`];
            if (balance > 0) return [`you’re owed ${formatCurrency(balance)} in ${ledger.groupName}`];
            if (pendingSettlementsOf(ledger, userId).length > 0) return [`a payment is still open in ${ledger.groupName}`];
            return [];
        });
        if (open.length > 0) {
            throw new DeletionRefused(`Settle up first: ${open.join('; ')}. Then you can delete your account.`);
        }

        let groupsHandedOver = 0;
        let groupsClosed = 0;
        for (const group of groups.filter((candidate) => candidate.ownerId === userId)) {
            const others = await tx.groupMember.findMany({
                where: { groupId: group.id, userId: { not: userId } },
                orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
            });
            const successor = others.find((member) => member.role === 'admin') ?? others[0];
            if (successor) {
                await tx.group.update({ where: { id: group.id }, data: { ownerId: successor.userId } });
                await tx.groupMember.update({ where: { id: successor.id }, data: { role: 'admin' } });
                groupsHandedOver += 1;
            } else {
                await tx.group.update({ where: { id: group.id }, data: { deletedAt: new Date() } });
                groupsClosed += 1;
            }
        }

        await tx.groupMember.deleteMany({ where: { userId } });
        await tx.groupInvitation.deleteMany({ where: { status: 'pending', OR: [{ inviterId: userId }, { inviteeId: userId }] } });
        // Other people's address books keep the entry they typed, unlinked.
        await tx.contact.updateMany({ where: { linkedUserId: userId }, data: { linkedUserId: null } });
        await tx.contact.deleteMany({ where: { ownerId: userId } });
        await tx.budget.deleteMany({ where: { userId } });
        await tx.personalExpense.deleteMany({ where: { userId } });
        // Left behind, a personal one would go on adding expenses to an account nobody has, and a
        // group's could never be added again: only a member can add an expense.
        await tx.recurringExpense.deleteMany({ where: { userId } });
        await tx.chatMessage.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.account.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        // The phone app's devices (their names and push tokens) and every refresh token.
        await tx.refreshToken.deleteMany({ where: { userId } });
        await tx.device.deleteMany({ where: { userId } });
        // Browsers that turned on the website's notifications.
        await tx.webPushSubscription.deleteMany({ where: { userId } });
        // Codes sent to sign in, confirm or reset, which keep the address they went to.
        await tx.authCode.deleteMany({ where: { OR: [{ userId }, ...(user.email ? [{ email: { equals: user.email, mode: 'insensitive' as const } }] : [])] } });
        if (user.email) {
            await tx.verificationToken.deleteMany({ where: { identifier: { equals: user.email, mode: 'insensitive' } } });
            await tx.passwordResetToken.deleteMany({ where: { email: { equals: user.email, mode: 'insensitive' } } });
        }

        await tx.user.update({
            where: { id: userId },
            data: {
                name: DELETED_USER_NAME,
                email: null,
                emailVerified: null,
                image: null,
                password: null,
                phone: null,
                upiId: null,
                progress: Prisma.DbNull,
                // Nobody's invite any more: what it earned them goes with the account.
                invitedById: null,
                tokenVersion: { increment: 1 },
            },
        });

        return { groupsLeft: groups.length, groupsHandedOver, groupsClosed };
    };

    try {
        return await prisma.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
            throw new DeletionRefused('Something in your groups changed at the same moment. Please try again.');
        }
        throw error;
    }
}

/**
 * A log entry's details with these people's names replaced. Entries name a person beside their id
 * (payerId and payerName, fromId and fromName, removedUserId and removedUserName), as deep as a
 * list of shares goes.
 */
function withoutNames(details: unknown, userIds: ReadonlySet<string>): unknown {
    if (Array.isArray(details)) return details.map((item) => withoutNames(item, userIds));
    if (!details || typeof details !== 'object') return details;
    const entry = Object.fromEntries(Object.entries(details).map(([key, value]) => [key, withoutNames(value, userIds)]));
    for (const [key, value] of Object.entries(entry)) {
        if (!key.endsWith('Id') || typeof value !== 'string' || !userIds.has(value)) continue;
        const nameKey = `${key.slice(0, -2)}Name`;
        if (typeof entry[nameKey] === 'string') entry[nameKey] = DELETED_USER_NAME;
    }
    return entry;
}

/** How many log entries are rewritten at once. */
const LOG_BATCH = 50;

/**
 * Takes a deleted person's name out of the activity log, which keeps each change as it was, names
 * included. Run after the account is gone (src/lib/services/account.ts), outside its transaction:
 * reading the whole log there would clash with every change anyone makes at that moment. Safe to
 * run again. Returns how many entries changed.
 */
export async function eraseFromActivityLog(userId: string): Promise<number> {
    // Someone added by name before they signed up has entries under that earlier id too.
    const claims = await prisma.auditLog.findMany({
        where: { userId, entityType: 'group_member', action: 'update', details: { path: ['claimedPlaceholder'], not: Prisma.AnyNull } },
        select: { entityId: true },
    });
    const ids = new Set([userId, ...claims.map((claim) => claim.entityId)]);
    const named = await prisma.$queryRaw<{ id: string; entityType: string; entityId: string; details: Prisma.JsonValue }[]>`
        SELECT "id", "entityType", "entityId", "details" FROM "AuditLog"
        WHERE "details" IS NOT NULL
          AND ("entityId" IN (${Prisma.join([...ids])}) OR "details"::text ~ ${[...ids].join('|')})`;

    const changes = named.flatMap((row) => {
        const details = withoutNames(row.details, ids) as Record<string, Prisma.InputJsonValue>;
        // Being added by name, and claiming that name: the entry is about them, so its one name is theirs.
        if (row.entityType === 'group_member' && ids.has(row.entityId)) {
            if (typeof details.name === 'string') details.name = DELETED_USER_NAME;
            if (typeof details.claimedPlaceholder === 'string') details.claimedPlaceholder = DELETED_USER_NAME;
        }
        return JSON.stringify(details) === JSON.stringify(row.details) ? [] : [{ id: row.id, details }];
    });
    for (let i = 0; i < changes.length; i += LOG_BATCH) {
        await prisma.$transaction(changes.slice(i, i + LOG_BATCH).map(({ id, details }) => prisma.auditLog.update({ where: { id }, data: { details } })));
    }
    return changes.length;
}
