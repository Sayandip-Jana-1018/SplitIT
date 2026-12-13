import { describe, expect, it } from 'vitest';
import { Habits, HabitsChange, type HabitBadge } from '@/lib/contract/v1';
import { finishOf, FINISHES } from '@/lib/finishes';
import { countHabits, type HabitFacts, type HabitGroup, type LoggedExpense, type MoneyMove } from '@/lib/habitCount';
import { HABIT_RULES } from '@/lib/habits';
import { istDay, istWeek, istWeekEnd } from '@/lib/indiaTime';
import { badgeLine, badgesEarned, BADGES, finishOpen, levelLine, levelOf, LEVELS, levelShare, newFinish, QUEST_NOTE, QUEST_SETS, questLine, questsOf, questsTitle } from '@/lib/progress';
import { choicesOf, wornFinish } from '@/lib/progressChoices';

/** Midday in India, `day` of December 2026 (the 7th, 14th, 21st and 28th are Mondays). */
const on = (day: number, hour = 12) => new Date(Date.UTC(2026, 11, day, hour - 5, -30));
const goa: HabitGroup = { id: 'goa', name: 'Goa', emoji: '🏖️', open: true };
let made = 0;
const id = () => `m${String((made += 1)).padStart(4, '0')}`;
const log = (at: Date, over: Partial<LoggedExpense> = {}): LoggedExpense => ({ id: id(), title: 'Chai', at, date: at, receiptUrl: null, group: goa, ...over });
const withReceipt = (at: Date) => log(at, { receiptUrl: `/r/${id()}` });
const lend = (at: Date, group = goa): MoneyMove => ({ id: id(), kind: 'expense', change: 1_000, at, group });
const owe = (at: Date, group = goa): MoneyMove => ({ id: id(), kind: 'expense', change: -1_000, at, group });
const pay = (at: Date, to = 'ravi'): MoneyMove => ({ id: id(), kind: 'paid', amount: 1_000, to: { id: to, name: 'Ravi', placeholder: false }, confirmed: true, at, group: goa });

const count = (facts: Partial<HabitFacts>, now = on(31, 20), recent = 200) => countHabits({ since: on(-400), logged: [], moves: [], friends: [], ...facts }, now, recent);
const quest = (habits: ReturnType<typeof count>, kind: string) => habits.progress.quests.find((row) => row.kind === kind)!;
const badge = (habits: ReturnType<typeof count>, name: string) => habits.progress.badges.find((row) => row.id === name)!;
const questAwards = (habits: ReturnType<typeof count>) => habits.recent.filter((award) => award.kind === 'quest');

describe('levels', () => {
    it('begin at their points, and the last has nothing above it', () => {
        expect(levelOf(0)).toEqual({ level: 1, from: 0, next: 25 });
        expect(levelOf(24)).toMatchObject({ level: 1 });
        expect(levelOf(25)).toEqual({ level: 2, from: 25, next: 60 });
        expect(levelOf(99_999)).toEqual({ level: LEVELS.length, from: 1400, next: null });
    });

    it('each take more than the one before', () => {
        const steps = LEVELS.slice(1).map((from, index) => from - LEVELS[index]);
        expect(steps.every((step, index) => index === 0 || step > steps[index - 1])).toBe(true);
    });

    it('say how far it is to the next', () => {
        expect(levelLine(62, levelOf(62))).toBe('58 points to level 4');
        expect(levelLine(24, levelOf(24))).toBe('1 point to level 2');
        expect(levelLine(1400, levelOf(1400))).toBe('The highest level');
        expect(levelShare(40, levelOf(40))).toBeCloseTo(15 / 35);
        expect(levelShare(5_000, levelOf(5_000))).toBe(1);
    });
});

describe('coin finishes', () => {
    it('open one by one, every one within reach', () => {
        expect(FINISHES.map((finish) => finish.level)).toEqual([1, 2, 4, 6, 8]);
        expect(finishOpen('gold', 1)).toBe(false);
        expect(finishOpen('gold', 2)).toBe(true);
        expect(finishOpen('platinum', 10)).toBe(false);
    });

    it('the newest one since the last level you saw is the one to show', () => {
        expect(newFinish(1, 2)?.id).toBe('gold');
        expect(newFinish(1, 7)?.id).toBe('black');
        expect(newFinish(2, 3)).toBeNull();
        expect(newFinish(4, 4)).toBeNull();
    });
});

describe('quests', () => {
    it('are three a month, taking turns, and none before December 2026', () => {
        expect(QUEST_SETS.every((set) => set.length === 3 && new Set(set.map((rule) => rule.kind)).size === 3)).toBe(true);
        expect(questsOf('2026-11')).toEqual([]);
        expect(questsOf('2026-12')).toBe(QUEST_SETS[0]);
        expect(questsOf('2027-01')).toBe(QUEST_SETS[1]);
        expect(questsOf('2027-04')).toBe(QUEST_SETS[0]);
        expect(QUEST_NOTE).toContain('14 days');
    });

    it('count what you add, and stop at what they need', () => {
        const habits = count({ logged: [1, 2, 3, 4, 8, 9, 10].map((day) => withReceipt(on(day))) });
        expect(quest(habits, 'expenses')).toEqual({ id: '2026-12:expenses', kind: 'expenses', title: 'Add 5 expenses on their day', have: 5, need: 5, points: 10 });
        expect(quest(habits, 'receipts')).toMatchObject({ have: 3, need: 3 });
        expect(questAwards(habits).map(({ title, points, at, group }) => ({ title, points, at, group }))).toEqual([
            { title: 'Quest done: Add 5 expenses on their day', points: 10, at: on(8).toISOString(), group: null },
            { title: 'Quest done: Add 3 receipts', points: 10, at: on(3).toISOString(), group: null },
        ]);
        expect(habits.points).toBe(7 * 2 + 7 * 3 + 2 * 10);
        expect(habits.kinds.find((row) => row.kind === 'quest')).toEqual({ kind: 'quest', times: 2, points: 20 });
    });

    it('count only what the daily limit lets through, so one busy day finishes nothing much', () => {
        const habits = count({ logged: Array.from({ length: 12 }, (_, index) => log(on(5, 8 + index))) });
        expect(quest(habits, 'expenses')).toMatchObject({ have: HABIT_RULES.expense.perDay, need: 5 });
        expect(questAwards(habits)).toEqual([]);
    });

    it('count different days, in the months that ask for them', () => {
        const january = (day: number, hour?: number) => on(31 + day, hour);
        const habits = count({ logged: [1, 1, 2, 3].map((day, index) => withReceipt(january(day, 10 + index))) }, january(20));
        expect(quest(habits, 'days')).toMatchObject({ title: 'Add an expense on 4 different days', have: 3, need: 4 });
        expect(quest(habits, 'receiptDays')).toMatchObject({ have: 2, need: 2 });
    });

    it('a week counts once it’s over, in the month its Sunday falls in, if nothing was overdue', () => {
        const weeks = [lend(on(-1)), lend(on(8)), lend(on(15))];
        // 29 November is in the week that ends on 29 November; 30 November would end on 6 December.
        expect(quest(count({ moves: weeks }, on(20, 23)), 'weeks')).toMatchObject({ have: 1 });
        expect(quest(count({ moves: weeks }, on(21, 1)), 'weeks')).toMatchObject({ have: 2, need: 3 });
        const three = count({ moves: [lend(on(0)), ...weeks] }, on(21, 1));
        expect(quest(three, 'weeks')).toMatchObject({ have: 3 });
        expect(questAwards(three)[0].at).toBe('2026-12-20T18:29:59.999Z');
        // Owed from the 1st and still owed: overdue from the 16th.
        const flat = { ...goa, id: 'flat' };
        expect(quest(count({ moves: [owe(on(1)), lend(on(8), flat), lend(on(15), flat)] }, on(28)), 'weeks')).toMatchObject({ have: 2 });
    });

    it('a finished month keeps its points, and a new account starts with its own month', () => {
        const logged = [1, 2, 3, 4, 5].map((day) => log(on(day)));
        const later = count({ logged }, on(31 + 10));
        expect(later.points).toBe(5 * 2 + 10);
        expect(later.monthPoints).toBe(0);
        expect(later.progress.quests.map((row) => row.have)).toEqual([0, 0, 0]);
        expect(questAwards(count({ logged, since: on(31 + 2) }, on(31 + 10)))).toEqual([]);
    });

    it('taking away what finished one takes back its points too', () => {
        const logged = [1, 2, 3, 4, 5].map((day) => log(on(day)));
        expect(count({ logged }).points).toBe(20);
        expect(count({ logged: logged.slice(1) }).points).toBe(8);
    });
});

describe('badges', () => {
    it('are earned on the day of the one that made it, and say how far along the rest are', () => {
        const habits = count({
            logged: [1, 2, 3].map((day) => log(on(day))),
            moves: [1, 2, 3, 4, 5].flatMap((day) => [owe(on(day, 9)), pay(on(day, 10))]),
            friends: [{ id: 'f', name: 'Meera', at: on(6) }],
        });
        expect(habits.progress.badges.map((row) => row.id)).toEqual(BADGES.map((row) => row.id));
        expect(badge(habits, 'first')).toEqual({ id: 'first', name: 'First expense', how: 'Add a shared expense on its day', have: 1, need: 1, earnedAt: on(1).toISOString() });
        expect(badge(habits, 'paid')).toMatchObject({ earnedAt: on(1, 10).toISOString() });
        expect(badge(habits, 'quick')).toMatchObject({ have: 5, earnedAt: on(5, 10).toISOString() });
        expect(badge(habits, 'days')).toMatchObject({ have: 3, need: 25, earnedAt: null });
        expect(badge(habits, 'friend')).toMatchObject({ earnedAt: on(6).toISOString() });
        expect(badge(habits, 'receipts')).toMatchObject({ have: 0, earnedAt: null });
    });

    it('for the streak come when it first got that long, and stay once it breaks', () => {
        const days = [-27, -20, -13, -6].map((day) => lend(on(day)));
        const earned = on(-6).toISOString();
        // Owed in another group since the 1st, and overdue from the 16th.
        const broken = count({ moves: [...days, owe(on(1), { ...goa, id: 'flat' })] });
        expect(badge(count({ moves: days }), 'month')).toMatchObject({ have: 4, earnedAt: earned });
        expect(badge(count({ moves: days.slice(1) }), 'month')).toMatchObject({ have: 3, earnedAt: null });
        expect(badge(broken, 'month')).toMatchObject({ earnedAt: earned });
        expect(badge(broken, 'quarter')).toMatchObject({ have: 5, need: 12, earnedAt: null });
        expect(broken.streak).toMatchObject({ weeks: 0, best: 5, thisWeek: 'overdue' });
    });

    it('for all three quests need them in the same month', () => {
        const logged = [1, 2, 3, 8, 15].map((day) => withReceipt(on(day)));
        const all = count({ logged }, on(21));
        expect(badge(all, 'quests')).toMatchObject({ have: 3, earnedAt: '2026-12-20T18:29:59.999Z' });
        expect(badge(count({ logged }, on(20)), 'quests')).toMatchObject({ have: 2, earnedAt: null });
        // Two in December and one in January are not three.
        const apart = count({ logged: [...[1, 2, 3].map((day) => withReceipt(on(day))), ...[32, 33].map((day) => withReceipt(on(day)))] }, on(40));
        expect(badge(apart, 'quests')).toMatchObject({ have: 1, earnedAt: null });
    });
});

describe('the whole answer', () => {
    it('is what the contract says, for someone new and someone busy', () => {
        const choices = { finish: 'classic', showBadges: false, seen: 1 };
        for (const habits of [count({}), count({ logged: [1, 2, 3].map((day) => withReceipt(on(day))) })]) {
            const answer = { ...habits, progress: { ...habits.progress, ...choices } };
            expect(Habits.parse(answer)).toEqual(answer);
        }
        expect(count({}).progress).toMatchObject({ level: 1, from: 0, next: 25 });
    });

    it('a change says at least one thing, and only what can be chosen', () => {
        expect(HabitsChange.safeParse({ on: false }).success).toBe(true);
        expect(HabitsChange.safeParse({ finish: 'pearl', seen: 8 }).success).toBe(true);
        for (const bad of [{}, { finish: 'platinum' }, { seen: 0 }, { showBadges: 'yes' }, null]) expect(HabitsChange.safeParse(bad).success).toBe(false);
    });
});

describe('what someone chose', () => {
    it('is read safely, whatever was left there', () => {
        const none = { off: false, finish: 'classic', showBadges: false, seen: 1 };
        for (const value of [null, undefined, 'x', [1], {}, { off: 'yes', finish: 'platinum', showBadges: 1, seen: 2.5 }, { seen: -3 }]) expect(choicesOf(value)).toEqual(none);
        expect(choicesOf({ off: true, finish: 'rose', showBadges: true, seen: 4 })).toEqual({ off: true, finish: 'rose', showBadges: true, seen: 4 });
    });

    it('turned off, coins are the classic one', () => {
        expect(wornFinish({ finish: 'rose' })).toBe('rose');
        expect(wornFinish({ finish: 'rose', off: true })).toBe('classic');
        expect(wornFinish(null)).toBe('classic');
        expect(finishOf('rose').name).toBe('Rose gold');
    });
});

describe('the words', () => {
    const row = (over: Partial<HabitBadge>) => ({ id: 'x', name: 'X', how: 'x', have: 3, need: 10, earnedAt: null, ...over });

    it('for quests and badges', () => {
        expect(questsTitle(new Date('2026-12-31T18:29:00Z'))).toBe('December’s quests');
        expect(questsTitle(new Date('2026-12-31T18:31:00Z'))).toBe('January’s quests');
        expect(questLine({ have: 2, need: 5 })).toBe('2 of 5');
        expect(questLine({ have: 5, need: 5 })).toBe('Done');
        expect(badgeLine(row({}))).toBe('3 of 10');
        expect(badgeLine(row({ earnedAt: '2026-12-13T19:00:00Z' }))).toBe('Earned 14 Dec 2026');
        expect(badgesEarned([row({}), row({ earnedAt: '2026-12-13T19:00:00Z' })])).toBe('1 of 2');
    });
});

describe('India’s weeks', () => {
    it('begin on Monday and end on Sunday, just before midnight', () => {
        expect(istWeek(istDay(on(14, 0.5)))).toBe(istWeek(istDay(on(20, 23))));
        expect(istWeek(istDay(on(13, 23)))).toBe(istWeek(istDay(on(14, 0.5))) - 1);
        expect(istWeekEnd(istWeek(istDay(on(14)))).toISOString()).toBe('2026-12-20T18:29:59.999Z');
    });
});
