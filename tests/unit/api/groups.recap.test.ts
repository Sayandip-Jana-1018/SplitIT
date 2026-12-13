import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ids } from '../../helpers/http';

const { auth, prisma, loadGroupLedger, requireCaller } = vi.hoisted(() => ({
    auth: vi.fn(),
    requireCaller: vi.fn(),
    prisma: {
        user: { findUnique: vi.fn() },
        group: { findFirst: vi.fn() },
        transaction: { findMany: vi.fn() },
    },
    loadGroupLedger: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth }));
vi.mock('@/lib/db', () => ({ prisma }));
vi.mock('@/lib/ledger', () => ({ loadGroupLedger }));
vi.mock('@/lib/apiV1', async (original) => ({ ...(await original<typeof import('@/lib/apiV1')>()), requireCaller }));

const recapRoute = await import('@/app/api/groups/[groupId]/recap/route');
const pictureRoute = await import('@/app/api/groups/[groupId]/recap/picture/route');
const phonePictureRoute = await import('@/app/api/v1/groups/[groupId]/recap/picture/route');

const params = { params: Promise.resolve({ groupId: ids.group }) };
const recap = (query = '') => recapRoute.GET(new Request(`http://localhost/api/groups/${ids.group}/recap${query}`), params);
const picture = (query = '') => pictureRoute.GET(new Request(`http://localhost/api/groups/${ids.group}/recap/picture${query}`), params);
const phonePicture = (query = '') => phonePictureRoute.GET(new Request(`http://localhost/api/v1/groups/${ids.group}/recap/picture${query}`), params);

const day = (date: number) => new Date(`2026-12-${String(date).padStart(2, '0')}T13:00:00+05:30`);
const trip = (id: string, title: string, dates: { startDate?: Date; endDate?: Date } = {}) => ({ id, title, isActive: true, startDate: null, endDate: null, createdAt: day(1), ...dates });
const bill = (id: string, tripId: string, amount: number, at: Date) => ({
    id, tripId, title: `Bill ${id}`, amount, payerId: ids.alice, createdAt: at,
    splits: [ids.alice, ids.bob].map((userId) => ({ userId, amount: amount / 2 })),
});

const ledger = (over: object = {}) => ({
    groupId: ids.group,
    groupName: 'Goa',
    groupEmoji: '🏖️',
    people: new Map([[ids.alice, { id: ids.alice, name: 'Alice Rao' }], [ids.bob, { id: ids.bob, name: null }]]),
    trips: [trip('new', 'Goa again'), trip('old', 'Goa 2025')],
    defaultTripId: 'new',
    transactions: [bill('1', 'old', 60_000, day(3)), bill('2', 'old', 20_000, day(4)), bill('3', 'new', 10_000, day(10))],
    settlements: [{ fromId: ids.bob, toId: ids.alice, amount: 45_000, status: 'completed', createdAt: day(5), updatedAt: day(12) }],
    ...over,
});

beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    auth.mockResolvedValue({ user: { email: 'alice@example.com' } });
    requireCaller.mockResolvedValue({ ok: true, caller: { userId: ids.alice } });
    prisma.user.findUnique.mockResolvedValue({ id: ids.alice });
    prisma.group.findFirst.mockResolvedValue({ id: ids.group });
    prisma.transaction.findMany.mockResolvedValue([{ id: '1', category: 'stay' }, { id: '2', category: 'food' }]);
    loadGroupLedger.mockResolvedValue(ledger());
});
afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
});

describe('GET /api/groups/:groupId/recap', () => {
    it('tells the current trip, and lists the trips with something to tell', async () => {
        const res = await recap();
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(body.trip).toEqual({ id: 'new', title: 'Goa again' });
        expect(body.trips).toEqual([{ id: 'new', title: 'Goa again' }, { id: 'old', title: 'Goa 2025' }]);
        expect(body.recap).toMatchObject({ bills: 1, total: 10_000, mine: 5_000, paid: 10_000 });
        expect(body.names).toEqual({ [ids.alice]: 'Alice Rao', [ids.bob]: 'Unknown' });
        expect(body.currentUserId).toBe(ids.alice);
    });

    it('tells the trip asked for, with its categories, its own dates and a payment’s confirmed day', async () => {
        loadGroupLedger.mockResolvedValue(ledger({ trips: [trip('new', 'Goa again'), trip('old', 'Goa 2025', { startDate: day(1), endDate: day(6) })] }));
        const { trip: told, recap: story } = await (await recap('?trip=old')).json();

        expect(told.id).toBe('old');
        expect(story).toMatchObject({ bills: 2, total: 80_000, firstDay: '2026-12-01', lastDay: '2026-12-06', days: 6 });
        expect(story.categories.map((category: { id: string }) => category.id)).toEqual(['stay', 'food']);
        // Square across the group only when the payment was confirmed on the 12th, 8 days after the trip's last bill.
        expect(story.settledIn).toBe(8);
    });

    it('goes back to the last trip with a bill when the current one has none yet, and says so when none has', async () => {
        loadGroupLedger.mockResolvedValue(ledger({ transactions: [bill('1', 'old', 60_000, day(3))] }));
        expect((await (await recap()).json()).trip.id).toBe('old');

        loadGroupLedger.mockResolvedValue(ledger({ transactions: [], settlements: [] }));
        const empty = await (await recap()).json();
        expect(empty).toMatchObject({ trip: { id: 'new' }, trips: [], recap: null });
    });

    it('is only for someone in the group, and for a trip of that group', async () => {
        auth.mockResolvedValueOnce(null);
        expect((await recap()).status).toBe(401);
        prisma.user.findUnique.mockResolvedValueOnce(null);
        expect((await recap()).status).toBe(404);
        expect((await recap('?trip=someone-elses')).status).toBe(404);

        loadGroupLedger.mockClear();
        prisma.group.findFirst.mockResolvedValueOnce(null);
        expect((await recap()).status).toBe(404);
        expect(loadGroupLedger).not.toHaveBeenCalled();
        expect(prisma.group.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { id: ids.group, deletedAt: null, OR: [{ ownerId: ids.alice }, { members: { some: { userId: ids.alice } } }] },
        }));

        loadGroupLedger.mockResolvedValueOnce(null);
        expect((await recap()).status).toBe(404);
        loadGroupLedger.mockResolvedValueOnce(ledger({ trips: [], defaultTripId: null, transactions: [] }));
        expect((await recap()).status).toBe(404);
        loadGroupLedger.mockRejectedValueOnce(new Error('database away'));
        expect((await recap()).status).toBe(500);
    });
});

describe('GET /api/groups/:groupId/recap/picture', () => {
    it('is a PNG nobody on the way may keep, and another one with amounts hidden', async () => {
        const shown = await picture('?trip=old&palette=sky-blue');
        const hidden = await picture('?trip=old&palette=sky-blue&amounts=hidden');
        expect(shown.status).toBe(200);
        expect(shown.headers.get('content-type')).toBe('image/png');
        expect(shown.headers.get('cache-control')).toBe('private, no-store');
        expect(Buffer.from(await shown.arrayBuffer()).equals(Buffer.from(await hidden.arrayBuffer()))).toBe(false);
    });

    it('is only for someone in the group, and needs a bill to draw', async () => {
        auth.mockResolvedValueOnce(null);
        expect((await picture()).status).toBe(401);
        prisma.user.findUnique.mockResolvedValueOnce(null);
        expect((await picture()).status).toBe(404);
        prisma.group.findFirst.mockResolvedValueOnce(null);
        expect((await picture()).status).toBe(404);
        loadGroupLedger.mockResolvedValueOnce(ledger({ transactions: [], settlements: [] }));
        expect((await picture()).status).toBe(404);
        loadGroupLedger.mockRejectedValueOnce(new Error('database away'));
        expect((await picture()).status).toBe(500);
    });
});

describe('GET /api/v1/groups/:groupId/recap/picture', () => {
    it('is the website’s picture, for the phone to share', async () => {
        const answer = await phonePicture('?trip=old&palette=sky-blue&amounts=hidden');
        expect(answer.status).toBe(200);
        expect(answer.headers.get('content-type')).toBe('image/png');
        expect(answer.headers.get('cache-control')).toBe('private, no-store');
        const website = await picture('?trip=old&palette=sky-blue&amounts=hidden');
        expect(Buffer.from(await answer.arrayBuffer()).equals(Buffer.from(await website.arrayBuffer()))).toBe(true);
    });

    it('is only for someone in the group with a session, and needs a bill to draw', async () => {
        requireCaller.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 401 }) });
        expect((await phonePicture()).status).toBe(401);
        expect(loadGroupLedger).not.toHaveBeenCalled();
        prisma.group.findFirst.mockResolvedValueOnce(null);
        const refused = await phonePicture();
        expect([refused.status, (await refused.json()).code]).toEqual([404, 'not_found']);
        loadGroupLedger.mockResolvedValueOnce(ledger({ transactions: [], settlements: [] }));
        expect((await phonePicture()).status).toBe(404);
        loadGroupLedger.mockRejectedValueOnce(new Error('database away'));
        expect((await phonePicture()).status).toBe(500);
    });
});
