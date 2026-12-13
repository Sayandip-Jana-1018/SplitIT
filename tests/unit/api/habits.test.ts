import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupBadges, Habits } from '@/lib/contract/v1';
import { ids, jsonRequest } from '../../helpers/http';

const { auth, prisma, requireCaller } = vi.hoisted(() => ({
    auth: vi.fn(),
    requireCaller: vi.fn(),
    prisma: {
        user: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
        transaction: { findMany: vi.fn() },
        settlement: { findMany: vi.fn() },
        groupMember: { findFirst: vi.fn(), findMany: vi.fn() },
        $executeRaw: vi.fn(),
    },
}));
vi.mock('@/lib/auth', () => ({ auth }));
vi.mock('@/lib/db', () => ({ prisma }));
vi.mock('@/lib/apiV1', async (original) => ({ ...(await original<typeof import('@/lib/apiV1')>()), requireCaller }));

const website = await import('@/app/api/habits/route');
const phone = await import('@/app/api/v1/habits/route');
const websiteBadges = await import('@/app/api/groups/[groupId]/badges/route');
const phoneBadges = await import('@/app/api/v1/groups/[groupId]/badges/route');

/** What was written to User.progress, from the statement's values. */
const written = () => JSON.parse(prisma.$executeRaw.mock.calls.at(-1)?.[1] as string);

const patch = (body: unknown) => jsonRequest('http://localhost/api/habits', body);
const badBody = () => new Request('http://localhost/api/habits', { method: 'PATCH', body: 'not json' });

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    auth.mockResolvedValue({ user: { email: 'alice@example.com' } });
    requireCaller.mockResolvedValue({ ok: true, caller: { userId: ids.alice } });
    prisma.user.findUnique.mockResolvedValue({ id: ids.alice, createdAt: new Date('2026-12-01'), progress: null });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.settlement.findMany.mockResolvedValue([]);
});

describe.each([
    ['the website', () => website.GET(), (body: unknown) => website.PATCH(patch(body)), () => website.PATCH(badBody())],
    ['the phone', () => phone.GET(new Request('http://localhost/api/v1/habits')), (body: unknown) => phone.PATCH(patch(body)), () => phone.PATCH(badBody())],
])('good habits, for %s', (_name, read, change, changeBadly) => {
    it('answers your own points and streak, and reads nobody else’s', async () => {
        prisma.user.findMany.mockResolvedValue([{ id: ids.bob, name: 'Bob', createdAt: new Date('2026-12-02') }]);
        const answer = await read();
        expect(answer.status).toBe(200);
        expect(Habits.parse(await answer.json())).toMatchObject({ on: true, points: 20, recent: [{ title: 'Bob joined from your invite' }] });
        expect(prisma.user.findMany.mock.calls[0][0].where).toMatchObject({ invitedById: ids.alice });
        expect(prisma.settlement.findMany.mock.calls[0][0].where.OR.map((part: { fromId?: string; toId?: string }) => part.fromId ?? part.toId)).toEqual([ids.alice, ids.alice]);
    });

    it('turned off, counts nothing and reads no money at all', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: ids.alice, createdAt: new Date(), progress: { off: true } });
        expect(Habits.parse(await (await read()).json())).toMatchObject({ on: false, points: 0, recent: [] });
        expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    });

    it('changes only the switch, keeping whatever else was chosen', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: ids.alice, createdAt: new Date(), progress: { finish: 'pearl', off: true } });
        const answer = await change({ on: true });
        expect(Habits.parse(await answer.json())).toMatchObject({ on: true, progress: { finish: 'pearl' } });
        expect(written()).toEqual({ off: false });
    });

    it('wears a finish your level has opened, and refuses one it hasn’t', async () => {
        // One friend joined: 20 points, level 1. Two: 40, level 2, which opens Gold.
        const friend = (name: string) => ({ id: name, name, createdAt: new Date('2026-12-02') });
        prisma.user.findMany.mockResolvedValue([friend('Bob')]);
        expect((await change({ finish: 'gold' })).status).toBe(409);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
        prisma.user.findMany.mockResolvedValue([friend('Bob'), friend('Meera')]);
        expect(Habits.parse(await (await change({ finish: 'gold' })).json()).progress).toMatchObject({ level: 2, finish: 'gold' });
        expect(written()).toEqual({ finish: 'gold' });
        // One you already wear stays when points go down, and so does going back to the classic coin.
        prisma.user.findMany.mockResolvedValue([]);
        prisma.user.findUnique.mockResolvedValue({ id: ids.alice, createdAt: new Date(), progress: { finish: 'gold' } });
        expect((await change({ finish: 'gold', showBadges: true })).status).toBe(200);
        expect(written()).toEqual({ showBadges: true });
        expect((await change({ finish: 'classic' })).status).toBe(200);
    });

    it('remembers the last level you saw, never past the one you’re at, nor back', async () => {
        prisma.user.findMany.mockResolvedValue(['a', 'b', 'c'].map((id) => ({ id, name: id, createdAt: new Date('2026-12-02') })));
        expect(Habits.parse(await (await change({ seen: 40 })).json()).progress).toMatchObject({ level: 3, seen: 3 });
        expect(written()).toEqual({ seen: 3 });
        prisma.user.findUnique.mockResolvedValue({ id: ids.alice, createdAt: new Date(), progress: { seen: 5 } });
        expect(Habits.parse(await (await change({ seen: 2 })).json()).progress).toMatchObject({ seen: 5 });
    });

    it('refuses anything it doesn’t know', async () => {
        for (const bad of [{ on: 'yes' }, {}, { finish: 'platinum' }, { seen: 0 }]) expect((await change(bad)).status).toBe(400);
        expect((await changeBadly()).status).toBe(400);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('answers 401 for an account that isn’t there, and 500 when the database isn’t', async () => {
        prisma.user.findUnique.mockResolvedValueOnce(null);
        expect((await read()).status).toBe(401);
        prisma.user.findUnique.mockResolvedValueOnce(null);
        expect((await change({ on: false })).status).toBe(401);
        prisma.user.findUnique.mockRejectedValue(new Error('down'));
        expect((await read()).status).toBe(500);
        expect((await change({ on: false })).status).toBe(500);
    });
});

describe.each([
    ['the website', () => websiteBadges.GET(new Request('http://localhost/api/groups/g/badges'), { params: Promise.resolve({ groupId: ids.group }) })],
    ['the phone', () => phoneBadges.GET(new Request('http://localhost/api/v1/groups/g/badges'), { params: Promise.resolve({ groupId: ids.group }) })],
])('badges in a group, for %s', (_name, read) => {
    const member = (id: string, progress: object) => ({ user: { id, createdAt: new Date('2026-12-01'), progress } });

    it('names those of the people who chose to show them, and nothing else', async () => {
        prisma.groupMember.findFirst.mockResolvedValue({ id: 'm' });
        prisma.groupMember.findMany.mockResolvedValue([member(ids.bob, { showBadges: true }), member(ids.carol, { showBadges: true, off: true })]);
        prisma.user.findMany.mockResolvedValue([{ id: 'f', name: 'Meera', createdAt: new Date('2026-12-02') }]);
        const answer = await (await read()).json();
        expect(GroupBadges.parse(answer)).toEqual(answer);
        expect(answer).toEqual({ people: [{ userId: ids.bob, badges: [{ id: 'friend', name: 'Good company' }] }] });
        expect(prisma.groupMember.findMany.mock.calls[0][0].where).toEqual({ groupId: ids.group, user: { placeholder: false, progress: { path: ['showBadges'], equals: true } } });
    });

    it('leaves out anyone without one yet', async () => {
        prisma.groupMember.findFirst.mockResolvedValue({ id: 'm' });
        prisma.groupMember.findMany.mockResolvedValue([member(ids.bob, { showBadges: true })]);
        expect(await (await read()).json()).toEqual({ people: [] });
    });

    it('answers 404 for a group that isn’t yours, and 500 when the database isn’t there', async () => {
        prisma.groupMember.findFirst.mockResolvedValue(null);
        expect((await read()).status).toBe(404);
        expect(prisma.groupMember.findMany).not.toHaveBeenCalled();
        prisma.groupMember.findFirst.mockRejectedValue(new Error('down'));
        expect((await read()).status).toBe(500);
    });
});

describe('signed out', () => {
    it('the website and the phone both answer 401', async () => {
        auth.mockResolvedValue(null);
        expect((await website.GET()).status).toBe(401);
        expect((await website.PATCH(patch({ on: false }))).status).toBe(401);
        const params = Promise.resolve({ groupId: ids.group });
        expect((await websiteBadges.GET(new Request('http://localhost/api/groups/g/badges'), { params })).status).toBe(401);
        requireCaller.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
        expect((await phone.GET(new Request('http://localhost/api/v1/habits'))).status).toBe(401);
        expect((await phone.PATCH(patch({ on: false }))).status).toBe(401);
        expect((await phoneBadges.GET(new Request('http://localhost/api/v1/groups/g/badges'), { params })).status).toBe(401);
    });
});
