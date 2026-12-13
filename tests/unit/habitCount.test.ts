import { describe, expect, it } from 'vitest';
import { countHabits, type HabitFacts, type HabitGroup, type LoggedExpense, type MoneyMove } from '@/lib/habitCount';
import { createRandom } from '../helpers/random';
import { awardLine, dueLine, HABIT_RULES, plusPoints, streakLine, streakTitle } from '@/lib/habits';

/** Midday in India, `day` of December 2026 (the 14th is a Monday); earlier months by a negative day. */
const on = (day: number, hour = 12) => new Date(Date.UTC(2026, 11, day, hour - 5, -30));
const NOW = on(17, 20);
const goa: HabitGroup = { id: 'goa', name: 'Goa', emoji: '🏖️', open: true };
const flat: HabitGroup = { id: 'flat', name: 'Flat', emoji: '🏠', open: true };
const ravi = { id: 'ravi', name: 'Ravi Menon', placeholder: false };
const meera = { id: 'meera', name: 'Meera', placeholder: false };

let made = 0;
const id = () => `m${String((made += 1)).padStart(4, '0')}`;
const owe = (amount: number, at: Date, group = goa): MoneyMove => ({ id: id(), kind: 'expense', change: -amount, at, group });
const lend = (amount: number, at: Date, group = goa): MoneyMove => ({ id: id(), kind: 'expense', change: amount, at, group });
const pay = (amount: number, at: Date, over: Partial<Extract<MoneyMove, { kind: 'paid' }>> = {}): MoneyMove => ({ id: id(), kind: 'paid', amount, to: ravi, confirmed: true, at, group: goa, ...over });
const received = (amount: number, at: Date): MoneyMove => ({ id: id(), kind: 'received', amount, at, group: goa });
const log = (title: string, at: Date, over: Partial<LoggedExpense> = {}): LoggedExpense => ({ id: id(), title, at, date: at, receiptUrl: null, group: goa, ...over });

const count = (facts: Partial<HabitFacts>, now = NOW) => countHabits({ since: on(-60), logged: [], moves: [], friends: [], ...facts }, now);
const times = (habits: ReturnType<typeof count>, kind: string) => habits.kinds.find((row) => row.kind === kind)?.times ?? 0;

describe('points for paying back', () => {
    it('earns 15 within a week of the expense, 10 later, from the day it was paid', () => {
        const quick = count({ moves: [owe(50_000, on(1)), pay(50_000, on(8))] });
        expect(quick.points).toBe(15);
        expect(quick.recent[0]).toMatchObject({ kind: 'quick', points: 15, title: 'Paid Ravi back within a week', group: goa });
        const later = count({ moves: [owe(50_000, on(1)), pay(50_000, on(9))] });
        expect(later.recent[0]).toMatchObject({ kind: 'settled', points: 10, title: 'Paid Ravi back' });
    });

    it('goes by the oldest debt the payment finishes', () => {
        expect(times(count({ moves: [owe(10_000, on(1)), owe(10_000, on(9)), pay(20_000, on(10))] }), 'settled')).toBe(1);
    });

    it('earns nothing for money that was never owed', () => {
        expect(count({ moves: [pay(50_000, on(2))] }).points).toBe(0);
        expect(count({ moves: [lend(50_000, on(1)), pay(50_000, on(2))] }).points).toBe(0);
    });

    it('a payment split into parts earns once, when it finishes the debt', () => {
        const parts = Array.from({ length: 10 }, (_, index) => pay(1_000, on(2 + index)));
        const habits = count({ moves: [owe(10_000, on(1)), ...parts] });
        expect(habits.points).toBe(HABIT_RULES.settled.points);
        expect(habits.recent).toHaveLength(1);
    });

    it('deleting the expense takes its points back, and paying someone for nothing earns nothing', () => {
        // Ravi paid you for an expense since deleted: you owe it back, and giving it back isn't a habit.
        const habits = count({ moves: [received(30_000, on(1)), pay(30_000, on(2))] });
        expect(habits.points).toBe(0);
        expect(habits.owing).toEqual([]);
    });

    it('waits for the other person to confirm, and never counts a name nobody has claimed', () => {
        const waiting = count({ moves: [owe(5_000, on(10)), pay(5_000, on(11), { confirmed: false })] });
        expect(waiting.points).toBe(0);
        expect(waiting.owing).toEqual([]);
        expect(count({ moves: [owe(5_000, on(10)), pay(5_000, on(11), { to: { ...ravi, placeholder: true } })] }).points).toBe(0);
    });

    it('counts one person once a day, and three people a day', () => {
        const same = count({ moves: [owe(5_000, on(10, 9)), pay(5_000, on(10, 10)), owe(5_000, on(10, 11)), pay(5_000, on(10, 12))] });
        expect(times(same, 'quick')).toBe(1);
        const people = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ id: name, name, placeholder: false }));
        const many = count({ moves: people.flatMap((to, index) => [owe(5_000, on(10, 8 + index)), pay(5_000, on(10, 14 + index), { to })]) });
        expect(times(many, 'quick') + times(many, 'settled')).toBe(3);
    });

    it('later expenses in your favour clear what you owe, oldest first, without earning', () => {
        const habits = count({ moves: [owe(10_000, on(8)), lend(10_000, on(9)), owe(4_000, on(10)), pay(4_000, on(11), { to: meera })] });
        expect(habits.points).toBe(15);
        expect(habits.recent[0].title).toBe('Paid Meera back within a week');
        expect(habits.owing).toEqual([]);
    });

    it('keeps each group’s money apart', () => {
        expect(count({ moves: [owe(10_000, on(8)), pay(10_000, on(9), { group: flat })] }).points).toBe(0);
    });
});

describe('points for adding', () => {
    it('earns 2 for a shared expense on its day, and 3 for its receipt', () => {
        const habits = count({ logged: [log('Dinner', on(16), { receiptUrl: '/r/1' })] });
        expect(habits.points).toBe(5);
        expect(habits.recent.map((award) => award.title).sort()).toEqual(['Added Dinner', 'Receipt for Dinner']);
    });

    it('not for one added on another day, though its receipt still helps', () => {
        const habits = count({ logged: [log('Dinner', on(16), { date: on(12), receiptUrl: '/r/1' })] });
        expect(habits.kinds).toEqual([{ kind: 'receipt', times: 1, points: 3 }]);
    });

    it('goes by India’s day: half past midnight there is still the day before in UTC', () => {
        expect(count({ logged: [log('Chai', on(16, 0.75), { date: on(16, 1) })] }).points).toBe(2);
        expect(count({ logged: [log('Chai', on(16, 0.75), { date: on(15, 23) })] }).points).toBe(0);
    });

    it('stops at three a day of each, and a photo counts once however often it’s used', () => {
        const many = count({ logged: Array.from({ length: 12 }, (_, index) => log(`Snack ${index}`, on(16, 8 + index), { receiptUrl: `/r/${index}` })) });
        // And December's quest for three receipts with them.
        expect(many.points).toBe(3 * 2 + 3 * 3 + HABIT_RULES.quest.points);
        const reused = count({ logged: [log('A', on(14), { receiptUrl: '/r/1' }), log('B', on(15), { receiptUrl: '/r/1' })] });
        expect(times(reused, 'receipt')).toBe(1);
    });

    it('earns 20 for a friend who joined, five a day at most', () => {
        const friends = Array.from({ length: 7 }, (_, index) => ({ id: `f${index}`, name: `Friend ${index}`, at: on(15, 9 + index) }));
        expect(count({ friends }).points).toBe(100);
        expect(count({ friends: [{ id: 'f', name: '', at: on(15) }] }).recent[0]).toMatchObject({ kind: 'friend', title: 'a friend joined from your invite', group: null });
    });
});

describe('the weekly streak', () => {
    // Weeks from Monday: 30 Nov, 7 Dec, 14 Dec (this one).
    it('counts weeks you shared money in with nothing overdue', () => {
        const habits = count({ moves: [lend(1_000, on(1)), lend(1_000, on(8)), lend(1_000, on(15))] });
        expect(habits.streak).toEqual({ weeks: 3, best: 3, thisWeek: 'counts' });
    });

    it('a quiet week neither adds nor breaks', () => {
        expect(count({ moves: [lend(1_000, on(-13)), lend(1_000, on(1))] }).streak).toEqual({ weeks: 2, best: 2, thisWeek: 'quiet' });
    });

    it('an overdue week breaks it, and it starts again once settled', () => {
        // Owed from 20 Nov: overdue from 5 Dec, paid on 10 Dec.
        const story = [lend(1_000, on(-19), flat), owe(9_000, on(-10)), owe(1_000, on(1), flat)];
        const late = count({ moves: [...story, pay(9_000, on(10)), lend(1_000, on(15))] });
        expect(late.streak).toEqual({ weeks: 1, best: 2, thisWeek: 'counts' });
        const still = count({ moves: story });
        expect(still.streak).toMatchObject({ weeks: 0, thisWeek: 'overdue' });
        expect(still.owing).toEqual([{ group: { id: 'goa', name: 'Goa', emoji: '🏖️' }, amount: 9_000, dueOn: '2026-12-04', overdue: true }]);
    });

    it('a debt is due on its fourteenth day, not overdue until the next', () => {
        const moves = [owe(9_000, on(3))];
        expect(count({ moves }, on(17, 23)).owing[0]).toMatchObject({ dueOn: '2026-12-17', overdue: false });
        expect(count({ moves }, on(18, 1)).owing[0]).toMatchObject({ overdue: true });
        expect(count({ moves: [...moves, pay(9_000, on(17, 23))] }, on(18, 1)).streak.thisWeek).toBe('counts');
    });

    it('a payment waiting to be confirmed is on time from the day you paid', () => {
        expect(count({ moves: [owe(9_000, on(-10)), pay(9_000, on(2), { confirmed: false })] }).streak).toMatchObject({ weeks: 1, thisWeek: 'quiet' });
    });

    it('what came before your account was never late, and earns nothing', () => {
        const habits = count({ since: on(15), moves: [owe(9_000, on(-40)), pay(4_000, on(-20)), owe(1_000, on(-19))] });
        expect(habits).toMatchObject({ points: 0, streak: { weeks: 0, best: 0, thisWeek: 'quiet' } });
        expect(habits.owing[0]).toMatchObject({ amount: 6_000, dueOn: '2026-12-29', overdue: false });
    });
});

describe('what’s owed', () => {
    it('is what your balance in the group says, whatever happened and in whatever order', () => {
        const random = createRandom(2_026);
        for (let round = 0; round < 300; round += 1) {
            let balance = 0;
            const moves = Array.from({ length: random.int(1, 14) }, (_, index): MoneyMove => {
                const amount = random.int(1, 50_000);
                const at = on(-20 + index * 2, random.int(0, 20));
                const kind = random.int(0, 2);
                balance += kind === 0 ? -amount : amount;
                return [owe, lend, pay][kind](amount, at);
            });
            const { owing, points } = count({ moves });
            expect(owing.reduce((sum, row) => sum + row.amount, 0)).toBe(Math.max(0, -balance));
            expect(points).toBeLessThanOrEqual(moves.filter((move) => move.kind === 'paid').length * HABIT_RULES.quick.points);
        }
    });
});

describe('the whole answer', () => {
    it('is empty for someone who has done nothing yet', () => {
        const { progress, ...rest } = count({});
        expect(rest).toEqual({ on: true, points: 0, monthPoints: 0, streak: { weeks: 0, best: 0, thisWeek: 'quiet' }, kinds: [], owing: [], recent: [] });
        expect(progress.badges.every((badge) => badge.have === 0 && badge.earnedAt === null)).toBe(true);
    });

    it('says this month’s points apart, lists the newest first, and the soonest due first', () => {
        const habits = countHabits({
            since: on(-60),
            friends: [],
            logged: [log('November', on(-5)), log('December', on(2))],
            moves: [owe(100, on(16), flat), owe(200, on(15))],
        }, NOW, 1);
        expect(habits).toMatchObject({ points: 4, monthPoints: 2 });
        expect(habits.recent.map((award) => award.title)).toEqual(['Added December']);
        expect(habits.owing.map((row) => row.group.id)).toEqual(['goa', 'flat']);
    });
});

describe('the words', () => {
    it('for the streak', () => {
        expect(streakTitle({ weeks: 0, best: 0, thisWeek: 'quiet' })).toBe('No streak yet');
        expect(streakTitle({ weeks: 0, best: 5, thisWeek: 'overdue' })).toBe('Best so far: 5 weeks');
        expect(streakTitle({ weeks: 1, best: 1, thisWeek: 'counts' })).toBe('1 week in a row');
        expect(streakTitle({ weeks: 4, best: 4, thisWeek: 'counts' })).toBe('4 weeks in a row');
        expect(streakLine({ weeks: 4, best: 4, thisWeek: 'quiet' })).toContain('doesn’t break it');
        expect(streakLine({ weeks: 0, best: 0, thisWeek: 'quiet' })).toContain('One starts');
        expect(streakLine({ weeks: 1, best: 1, thisWeek: 'counts' })).toContain('This week counts');
        expect(streakLine({ weeks: 0, best: 2, thisWeek: 'overdue' })).toContain('overdue');
    });

    it('for the rest', () => {
        expect(plusPoints(15)).toBe('+15');
        expect(awardLine({ at: on(12, 0.5).toISOString(), group: goa })).toBe('Goa · 12 Dec');
        expect(awardLine({ at: on(12).toISOString(), group: null })).toBe('12 Dec');
        expect(dueLine({ dueOn: '2026-12-18', overdue: false })).toBe('Pay by 18 Dec');
        expect(dueLine({ dueOn: '2026-12-03', overdue: true })).toBe('Was due 3 Dec');
    });
});
