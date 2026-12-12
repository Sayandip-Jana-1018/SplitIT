import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Habits } from '@/lib/contract/v1';
import { ids, jsonRequest } from '../../helpers/http';

const { auth, prisma, requireCaller } = vi.hoisted(() => ({
    auth: vi.fn(),
    requireCaller: vi.fn(),
    prisma: {
        user: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
        transaction: { findMany: vi.fn() },
        settlement: { findMany: vi.fn() },
    },
}));
vi.mock('@/lib/auth', () => ({ auth }));
vi.mock('@/lib/db', () => ({ prisma }));
vi.mock('@/lib/apiV1', async (original) => ({ ...(await original<typeof import('@/lib/apiV1')>()), requireCaller }));

const website = await import('@/app/api/habits/route');
const phone = await import('@/app/api/v1/habits/route');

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
        expect((await change({ on: true })).status).toBe(200);
        expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: ids.alice }, data: { progress: { finish: 'pearl', off: false } } });
    });

    it('refuses anything that isn’t on or off', async () => {
        expect((await change({ on: 'yes' })).status).toBe(400);
        expect((await changeBadly()).status).toBe(400);
        expect(prisma.user.update).not.toHaveBeenCalled();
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

describe('signed out', () => {
    it('the website and the phone both answer 401', async () => {
        auth.mockResolvedValue(null);
        expect((await website.GET()).status).toBe(401);
        expect((await website.PATCH(patch({ on: false }))).status).toBe(401);
        requireCaller.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
        expect((await phone.GET(new Request('http://localhost/api/v1/habits'))).status).toBe(401);
        expect((await phone.PATCH(patch({ on: false }))).status).toBe(401);
    });
});
