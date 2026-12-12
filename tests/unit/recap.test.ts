import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { computeGroupBalances, type FinanceSettlementSnapshot, type FinanceTransactionSnapshot } from '@/lib/groupFinance';
import { dayRange, percentWords, recapCounts, recapFacts, recapMessage, recapStory, settledWords, shortCategories, tripRecap, type RecapBill, type RecapFacts, type RecapPayment } from '@/lib/recap';

const money = (paise: number) => `₹${paise / 100}`;
const nameOf = (id: string) => ({ me: 'You', ravi: 'Ravi', meera: 'Meera', kabir: 'Kabir' })[id] ?? 'Someone';
/** A moment on a day of December 2026, in India. */
const on = (day: number, time = '13:00') => new Date(`2026-12-${String(day).padStart(2, '0')}T${time}:00+05:30`);

const EVERYONE = ['me', 'ravi', 'meera', 'kabir'];
let made = 0;
function bill(amount: number, payerId: string, at: Date, extra: Partial<RecapBill> = {}, among = EVERYONE): RecapBill {
    made += 1;
    return { id: `b${made}`, title: `Bill ${made}`, category: 'food', amount, payerId, splits: among.map((userId) => ({ userId, amount: amount / among.length })), at, ...extra };
}
const pay = (fromId: string, toId: string, amount: number, at: Date, status = 'completed'): RecapPayment => ({ fromId, toId, amount, status, at });

/** Goa: four people, three days, settled two days after the last bill. */
const goa = (): RecapFacts => ({
    me: 'me',
    bills: [
        bill(1_840_000, 'ravi', on(10), { id: 'villa', title: 'Villa, two nights', category: 'stay' }),
        bill(600_000, 'me', on(10, '16:00'), { title: 'Parasailing', category: 'entertainment' }),
        bill(240_000, 'me', on(11), { title: 'Scooters', category: 'transport' }),
        bill(480_000, 'me', on(12, '21:00'), { title: 'Beach dinner', category: 'food' }),
    ],
    // 31,600 between four is 7,900 each: Ravi is owed 10,500 and you 5,300.
    payments: [pay('meera', 'ravi', 790_000, on(13)), pay('kabir', 'ravi', 260_000, on(13)), pay('kabir', 'me', 530_000, on(14))],
    now: on(20),
});

describe('tripRecap', () => {
    it('tells a trip: its days, total, your share, where it went, the biggest bill and who paid most often', () => {
        expect(tripRecap(goa())).toEqual({
            bills: 4,
            people: 4,
            firstDay: '2026-12-10',
            lastDay: '2026-12-12',
            days: 3,
            total: 3_160_000,
            mine: 790_000,
            paid: 1_320_000,
            categories: [
                { id: 'stay', amount: 1_840_000, percent: 58 },
                { id: 'entertainment', amount: 600_000, percent: 19 },
                { id: 'food', amount: 480_000, percent: 15 },
                { id: 'transport', amount: 240_000, percent: 8 },
            ],
            biggest: { id: 'villa', title: 'Villa, two nights', category: 'stay', amount: 1_840_000, payers: [{ userId: 'ravi', amount: 1_840_000 }], day: '2026-12-10' },
            often: { userIds: ['me'], bills: 3 },
            settledIn: 2,
            left: 0,
            over: true,
        });
    });

    it('has nothing to tell of a trip with no bills', () => {
        expect(tripRecap({ ...goa(), bills: [] })).toBeNull();
    });

    it('goes by the trip’s own dates where it has them, and by India’s days', () => {
        const facts = goa();
        // The date fields save a day as midnight UTC, which is the same day in India.
        const dated = tripRecap({ ...facts, start: new Date('2026-12-09T00:00:00Z'), end: new Date('2026-12-13T00:00:00Z') })!;
        expect([dated.firstDay, dated.lastDay, dated.days]).toEqual(['2026-12-09', '2026-12-13', 5]);
        // An end before the start is one day, not a negative number of them.
        expect(tripRecap({ ...facts, start: on(12), end: on(10) })!.days).toBe(1);
        // 1 a.m. on the 11th in India is still the 10th in UTC.
        expect(tripRecap({ ...facts, bills: [bill(400, 'me', on(11, '01:00'))] })!.firstDay).toBe('2026-12-11');
    });

    it('is over once everyone is square, or once its last day has passed', () => {
        const open = { ...goa(), payments: [] };
        expect(tripRecap(open)!.over).toBe(false);
        expect(tripRecap({ ...open, end: on(12), now: on(12, '23:00') })!.over).toBe(false);
        expect(tripRecap({ ...open, end: on(12), now: on(13, '00:30') })!.over).toBe(true);
        expect(tripRecap(goa())!.over).toBe(true);
    });

    it('counts only completed payments, and says what is left', () => {
        const facts = goa();
        const waiting = tripRecap({ ...facts, payments: facts.payments.map((payment, index) => (index === 2 ? { ...payment, status: 'paid_pending' } : payment)) })!;
        expect(waiting.settledIn).toBeNull();
        expect(waiting.left).toBe(530_000);
    });

    it('a trip whose bills owe nobody anything was square the same day', () => {
        const recap = tripRecap({ ...goa(), bills: [bill(500, 'me', on(10), {}, ['me'])], payments: [] })!;
        expect(recap.settledIn).toBe(0);
        expect(recap.people).toBe(1);
        expect(recap.often).toBeNull();
    });

    it('waits for the last bill: being square half-way doesn’t count', () => {
        const first = bill(400, 'me', on(10), {}, ['me', 'ravi']);
        const last = bill(400, 'me', on(12), {}, ['me', 'ravi']);
        const recap = tripRecap({ ...goa(), bills: [first, last], payments: [pay('ravi', 'me', 200, on(11)), pay('ravi', 'me', 200, on(15))] })!;
        expect(recap.settledIn).toBe(3);
    });

    it('looks at the whole group when it has other trips, and keeps the first time everyone was square', () => {
        const mine = bill(400, 'me', on(10), {}, ['me', 'ravi']);
        const other = bill(1_000, 'ravi', on(11), {}, ['me', 'ravi']);
        const later = bill(600, 'ravi', on(18), {}, ['me', 'ravi']);
        // You are owed 200, then owe 300 overall, pay it on the 12th, and a later trip opens it again.
        const recap = tripRecap({ ...goa(), bills: [mine], groupBills: [mine, other, later], payments: [pay('me', 'ravi', 300, on(12))] })!;
        expect(recap.settledIn).toBe(2);
        expect(recap.left).toBe(300);
        expect(recap.total).toBe(400);
        expect(recapStory(recap, { title: 'Goa', nameOf, money }).at(-1)).toEqual({ id: 'settled', eyebrow: 'All square', figure: 'In 2 days', lines: ['Since then, ₹3 more to settle'] });
    });

    it('bills and payments at the same instant count as one moment', () => {
        const recap = tripRecap({ ...goa(), bills: [bill(400, 'me', on(10), {}, ['me', 'ravi'])], payments: [pay('ravi', 'me', 200, on(10))] })!;
        expect(recap.settledIn).toBe(0);
    });

    it('names four categories and folds the others, unless only one would be folded', () => {
        const of = (categories: string[]) => tripRecap({ ...goa(), bills: categories.map((category, index) => bill(1_000 - index * 100, 'me', on(10), { category })) })!.categories;
        expect(of(['stay', 'food', 'fuel', 'shopping', 'bills']).map((category) => category.id)).toEqual(['stay', 'food', 'fuel', 'shopping', 'bills']);
        const folded = of(['stay', 'food', 'fuel', 'shopping', 'bills', 'medical']);
        expect(folded.map((category) => category.id)).toEqual(['stay', 'food', 'fuel', 'shopping', 'rest']);
        expect(folded.at(-1)!.amount).toBe(1_100);
        // The picture has room for four: three, and the rest with everything folded into it.
        const short = shortCategories({ categories: folded });
        expect(short.map((category) => category.id)).toEqual(['stay', 'food', 'fuel', 'rest']);
        expect(short.reduce((sum, category) => sum + category.amount, 0)).toBe(folded.reduce((sum, category) => sum + category.amount, 0));
        expect(short.reduce((sum, category) => sum + category.percent, 0)).toBe(100);
        expect(shortCategories({ categories: folded.slice(0, 4) })).toEqual(folded.slice(0, 4));
        // A category from somewhere else is General, as the apps show it.
        expect(of(['spaceship'])).toEqual([{ id: 'general', amount: 1_000, percent: 100 }]);
    });

    it('a payer is whoever put money in: each part of a shared payment counts', () => {
        const shared = bill(900, 'ravi', on(10), { payers: [{ userId: 'ravi', amount: 500 }, { userId: 'meera', amount: 400 }] });
        const recap = tripRecap({ ...goa(), bills: [shared, bill(400, 'meera', on(11))] })!;
        expect(recap.often).toEqual({ userIds: ['meera'], bills: 2 });
        // Both paid once each after that: a tie, whoever paid more first.
        const tied = tripRecap({ ...goa(), bills: [bill(400, 'meera', on(10)), bill(800, 'ravi', on(11))] })!;
        expect(tied.often).toEqual({ userIds: ['ravi', 'meera'], bills: 1 });
    });

    it('two equally big bills: the earlier one', () => {
        const recap = tripRecap({ ...goa(), bills: [bill(400, 'me', on(12), { id: 'late' }), bill(400, 'me', on(10), { id: 'early' })] })!;
        expect(recap.biggest.id).toBe('early');
    });

    it('agrees with the money engine about what is left, whatever happened (property)', () => {
        const person = fc.constantFrom(...EVERYONE);
        const moment = fc.integer({ min: 1, max: 28 }).map((day) => on(day));
        const bills = fc.array(fc.record({ amount: fc.integer({ min: 1, max: 5_000 }).map((value) => value * 4), payerId: person, at: moment }), { minLength: 1, maxLength: 12 });
        const payments = fc.array(fc.record({ fromId: person, toId: person, amount: fc.integer({ min: 1, max: 9_000 }), at: moment, status: fc.constantFrom('completed', 'confirmed', 'pending', 'cancelled') }), { maxLength: 8 })
            // Nobody pays themselves: the server refuses it.
            .map((rows) => rows.filter((row) => row.fromId !== row.toId));
        fc.assert(
            fc.property(bills, payments, (rows, paid) => {
                const facts = { me: 'me', now: on(28), bills: rows.map((row) => bill(row.amount, row.payerId, row.at)), payments: paid };
                const recap = tripRecap(facts)!;
                const balances = computeGroupBalances({
                    memberIds: EVERYONE,
                    transactions: facts.bills as unknown as FinanceTransactionSnapshot[],
                    settlements: paid as unknown as FinanceSettlementSnapshot[],
                });
                expect(recap.left).toBe(Object.values(balances).reduce((sum, balance) => sum + Math.max(0, balance), 0));
                expect(recap.categories.reduce((sum, category) => sum + category.percent, 0)).toBe(100);
                expect(recap.mine - recap.paid).toBe(facts.bills.reduce((sum, row) => sum + row.amount / 4 - (row.payerId === 'me' ? row.amount : 0), 0));
            }),
        );
    });
});

describe('the words', () => {
    it('a span of days, without saying anything twice', () => {
        expect(dayRange('2026-12-12', '2026-12-12')).toBe('12 Dec 2026');
        expect(dayRange('2026-12-10', '2026-12-12')).toBe('10–12 Dec 2026');
        expect(dayRange('2026-11-28', '2026-12-03')).toBe('28 Nov – 3 Dec 2026');
        expect(dayRange('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 2 Jan 2027');
    });

    it('how fast it was settled', () => {
        expect([0, 1, 2, 13, 14, 25].map(settledWords)).toEqual(['The same day', 'The next day', 'In 2 days', 'In 13 days', 'In 2 weeks', 'In 4 weeks']);
    });

    it('a share of the whole, never "0%" for something that was spent', () => {
        expect([58, 1, 0].map(percentWords)).toEqual(['58%', '1%', 'under 1%']);
    });

    it('the story, in order', () => {
        const story = recapStory(tripRecap(goa())!, { title: 'Goa Trip', nameOf, money });
        expect(story).toEqual([
            { id: 'open', eyebrow: 'Trip recap', figure: 'Goa Trip', lines: ['10–12 Dec 2026', '3 days · 4 people · 4 bills'] },
            { id: 'total', eyebrow: 'Together you spent', figure: '₹31600', lines: ['About ₹7900 a person', 'About ₹10533 a day'] },
            { id: 'yours', eyebrow: 'Your share', figure: '₹7900', lines: ['25% of the trip', 'You paid ₹13200 along the way'] },
            { id: 'categories', eyebrow: 'Most of it went on', figure: 'Stay', lines: ['₹18400 · 58% of the trip'] },
            { id: 'biggest', eyebrow: 'The biggest bill', figure: 'Villa, two nights', lines: ['₹18400', 'Ravi paid on 10 Dec'] },
            { id: 'often', eyebrow: 'Paid most often', figure: 'You', lines: ['3 of 4 bills'] },
            { id: 'settled', eyebrow: 'All square', figure: 'In 2 days', lines: ['Nobody owes anybody anything'] },
        ]);
    });

    it('a short, unsettled trip for one day: no average a day, no "most often" for one bill', () => {
        const recap = tripRecap({ ...goa(), bills: [bill(120_000, 'ravi', on(10), {}, ['ravi', 'meera'])], payments: [] })!;
        const story = recapStory(recap, { title: 'Day out', nameOf, money });
        expect(story.map((page) => page.id)).toEqual(['open', 'total', 'yours', 'categories', 'biggest', 'settled']);
        expect(recapCounts(recap)).toBe('1 day · 2 people · 1 bill');
        expect(story[1].lines).toEqual(['About ₹600 a person']);
        expect(story[2]).toEqual({ id: 'yours', eyebrow: 'Your share', figure: '₹0', lines: ['You weren’t in any of the splits', 'The others paid the bills along the way'] });
        expect(story.at(-1)).toEqual({ id: 'settled', eyebrow: 'Still to settle', figure: '₹600', lines: ['Settle up, and the trip is closed'] });
    });

    it('a share too small to round, and ties between people', () => {
        const tiny = bill(1_000_000, 'ravi', on(10), { splits: [{ userId: 'me', amount: 100 }, { userId: 'ravi', amount: 999_900 }] });
        expect(recapStory(tripRecap({ ...goa(), bills: [tiny] })!, { title: 'T', nameOf, money })[2].lines[0]).toBe('Under 1% of the trip');
        const often = (payers: string[]) => {
            const recap = tripRecap({ ...goa(), bills: payers.map((payer, index) => bill(1_000 - index * 4, payer, on(10))) })!;
            return recapStory(recap, { title: 'T', nameOf, money }).find((page) => page.id === 'often')!;
        };
        expect(often(['ravi', 'meera'])).toMatchObject({ figure: 'Ravi and Meera', lines: ['1 bill each'] });
        expect(often(['ravi', 'meera', 'kabir', 'ravi', 'meera', 'kabir'])).toMatchObject({ figure: '3 people', lines: ['2 bills each'] });
    });

    it('with amounts hidden, no rupee is in the facts or the message', () => {
        const open = { ...goa(), payments: [] };
        for (const facts of [goa(), open]) {
            const recap = tripRecap(facts)!;
            const shown = recapMessage(recap, { title: 'Goa Trip', nameOf, money, hideAmounts: false });
            const hidden = recapMessage(recap, { title: 'Goa Trip', nameOf, money, hideAmounts: true });
            expect(shown).toContain('₹31600');
            expect(shown).toContain('Biggest bill: Villa, two nights (₹18400)');
            expect(hidden).not.toContain('₹');
            expect(hidden).toContain('Where it went: Stay 58%, Entertainment 19%, Food & Drinks 15%');
            expect(JSON.stringify(recapFacts(recap, { nameOf, money, hideAmounts: true }))).not.toContain('₹');
        }
        expect(recapFacts(tripRecap(open)!, { nameOf, money, hideAmounts: false }).at(-1)).toEqual({ label: 'Settling up', value: 'Still going', note: '₹15800 left' });
        expect(recapFacts(tripRecap(goa())!, { nameOf, money, hideAmounts: true }).at(-1)).toEqual({ label: 'All square', value: 'In 2 days', note: 'after the last bill' });
    });
});
