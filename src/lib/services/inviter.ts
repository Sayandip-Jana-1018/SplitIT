import type { Prisma } from '@prisma/client';

/**
 * Who brought a friend to SplitIT (docs/mobile/ROADMAP.md, Phase 7 step 3). Recorded once, when a
 * new account joins its very first group: by someone's link (joinGroup), by an invitation in the app
 * (answerInvitation), or by claiming the placeholder someone added (claimPlaceholder).
 */

/** An account this old has found SplitIT already: joining a group now isn't being brought here. */
const NEW_FOR_MS = 30 * 24 * 60 * 60 * 1000;

type Db = Pick<Prisma.TransactionClient, 'user' | 'groupMember'>;

/**
 * Whether `userId` is new here: a recent account, in no group and brought by nobody yet. Ask before
 * adding them to the group, since afterwards they're in one.
 */
export async function isNewcomer(db: Db, userId: string, now = new Date()): Promise<boolean> {
    const found = await db.user.findFirst({
        where: {
            id: userId,
            placeholder: false,
            invitedById: null,
            createdAt: { gte: new Date(now.getTime() - NEW_FOR_MS) },
            memberships: { none: {} },
            ownedGroups: { none: {} },
        },
        select: { id: true },
    });
    return found !== null;
}

/** The person behind a link's `by`: a membership of that same group, never the one joining. */
export async function inviterOf(db: Db, groupId: string, by: string | null | undefined, joinerId: string): Promise<string | null> {
    if (!by) return null;
    const member = await db.groupMember.findFirst({ where: { id: by, groupId, userId: { not: joinerId } }, select: { userId: true } });
    return member?.userId ?? null;
}

/** Records who brought them, if that's a real person still here. Only the first lands, however many arrive at once. */
export async function recordInviter(db: Db, userId: string, inviterId: string | null): Promise<void> {
    if (!inviterId || inviterId === userId) return;
    const inviter = await db.user.findFirst({ where: { id: inviterId, placeholder: false }, select: { id: true } });
    if (!inviter) return;
    await db.user.updateMany({ where: { id: userId, invitedById: null }, data: { invitedById: inviterId } });
}
