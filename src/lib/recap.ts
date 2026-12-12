/**
 * The trip recap's rules and words (docs/mobile/ROADMAP.md, Phase 7 step 2), for the website, the
 * server's picture and the phone alike: how long the trip was, what it cost and what your share was,
 * where the money went, the biggest bill, who paid most often, and how fast everyone got square.
 *
 * Amounts are whole paise. Days are India's (indiaTime.ts), written "2026-12-10". A bill's day is
 * the day it was added; a trip with dates of its own goes by those.
 */
import { istDateKey } from '@/lib/indiaTime';
import { paidBy, payersPhrase, type PayerPart } from '@/lib/payers';
import { isCompletedSettlementStatus } from '@/lib/settlementStatus';
import { CATEGORIES } from '@/lib/utils';

export interface RecapBill {
    id: string;
    title: string;
    category: string;
    amount: number;
    payerId: string;
    /** Several payers' parts; absent when payerId paid it all. */
    payers?: PayerPart[];
    splits: readonly { userId: string; amount: number }[];
    /** When it was added. */
    at: Date;
}

export interface RecapPayment {
    fromId: string;
    toId: string;
    amount: number;
    status: string;
    /** When it was confirmed. */
    at: Date;
}

export interface RecapFacts {
    /** Whose recap it is: their share is "your share". */
    me: string;
    /** The trip's own bills. */
    bills: readonly RecapBill[];
    /** Every bill of the group, when it has other trips too: balances are the group's, across all of them. */
    groupBills?: readonly RecapBill[];
    /** The group's payments, in any status. Only completed ones move balances. */
    payments: readonly RecapPayment[];
    /** The trip's own dates, where it has them. */
    start?: Date | null;
    end?: Date | null;
    now: Date;
}

export interface RecapCategory {
    /** A category the apps know, or "rest": everything after the first few. */
    id: string;
    amount: number;
    /** Whole, and together exactly 100. */
    percent: number;
}

export interface TripRecap {
    bills: number;
    /** Everyone who paid for a bill or shared one. */
    people: number;
    firstDay: string;
    lastDay: string;
    days: number;
    total: number;
    /** Your share of it, and what you paid along the way. */
    mine: number;
    paid: number;
    /** Largest first, "rest" last. */
    categories: RecapCategory[];
    biggest: { id: string; title: string; category: string; amount: number; payers: PayerPart[]; day: string };
    /** Whoever paid towards the most bills; several when they tie. Null with one bill: there is no "most often". */
    often: { userIds: string[]; bills: number } | null;
    /** Days from the last bill until everyone was square; null while they haven't been. */
    settledIn: number | null;
    /** What is still owed across the group. */
    left: number;
    /** The trip's last day has passed, or everyone is square: its story can be told whole. */
    over: boolean;
}

/** Categories named one by one before the others are folded into "rest". */
const NAMED = 4;
/** A balance under one paisa either way is square. */
const SQUARE = 1;

const DAY_MS = 86_400_000;
const dayNumber = (key: string) => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
/** Days from one day to a later one; 0 on the same day. */
const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** Whole percentages that add up to exactly 100: what rounding down leaves over goes to the largest remainders. */
function percentages(amounts: readonly number[]): number[] {
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    if (total <= 0) return amounts.map(() => 0);
    const exact = amounts.map((amount) => (amount / total) * 100);
    const whole = exact.map(Math.floor);
    const spare = 100 - whole.reduce((sum, percent) => sum + percent, 0);
    exact
        .map((value, index) => ({ index, over: value - whole[index] }))
        .sort((a, b) => b.over - a.over || a.index - b.index)
        .slice(0, spare)
        .forEach(({ index }) => (whole[index] += 1));
    return whole;
}

function byCategory(bills: readonly RecapBill[]): RecapCategory[] {
    const sums = new Map<string, number>();
    for (const bill of bills) {
        const id = CATEGORIES[bill.category] ? bill.category : 'general';
        sums.set(id, (sums.get(id) ?? 0) + bill.amount);
    }
    const ranked = [...sums].map(([id, amount]) => ({ id, amount })).sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
    // One category over the limit is named rather than called "everything else".
    const named = ranked.length > NAMED + 1 ? ranked.slice(0, NAMED) : ranked;
    const rest = ranked.slice(named.length).reduce((sum, category) => sum + category.amount, 0);
    const listed = rest > 0 ? [...named, { id: 'rest', amount: rest }] : named;
    const percents = percentages(listed.map((category) => category.amount));
    return listed.map((category, index) => ({ ...category, percent: percents[index] }));
}

/** The largest three and everything else, where there are more than four: as many as the picture has room for. */
export function shortCategories({ categories }: Pick<TripRecap, 'categories'>): RecapCategory[] {
    if (categories.length <= NAMED) return categories;
    const rest = categories.slice(NAMED - 1);
    return [...categories.slice(0, NAMED - 1), { id: 'rest', amount: rest.reduce((sum, category) => sum + category.amount, 0), percent: rest.reduce((sum, category) => sum + category.percent, 0) }];
}

function mostOften(bills: readonly RecapBill[]): TripRecap['often'] {
    if (bills.length < 2) return null;
    const counts = new Map<string, { bills: number; amount: number }>();
    for (const bill of bills) {
        for (const part of paidBy(bill)) {
            const count = counts.get(part.userId) ?? { bills: 0, amount: 0 };
            counts.set(part.userId, { bills: count.bills + 1, amount: count.amount + part.amount });
        }
    }
    const most = Math.max(...[...counts.values()].map((count) => count.bills));
    const tied = [...counts].filter(([, count]) => count.bills === most).sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]));
    return { userIds: tied.map(([userId]) => userId), bills: most };
}

/**
 * Walks the group's bills and completed payments in the order they happened, and finds the first
 * moment at or after the trip's last bill when nobody owed anybody; and what is owed now.
 */
function settling(bills: readonly RecapBill[], payments: readonly RecapPayment[], lastBill: Date): { squareAt: Date | null; left: number } {
    const balances = new Map<string, number>();
    const move = (userId: string, amount: number) => balances.set(userId, (balances.get(userId) ?? 0) + amount);
    const events = [
        ...bills.map((bill) => ({
            at: bill.at.getTime(),
            apply: () => {
                for (const part of paidBy(bill)) move(part.userId, part.amount);
                for (const split of bill.splits) move(split.userId, -split.amount);
            },
        })),
        ...payments
            .filter((payment) => isCompletedSettlementStatus(payment.status))
            .map((payment) => ({
                at: payment.at.getTime(),
                apply: () => {
                    move(payment.fromId, payment.amount);
                    move(payment.toId, -payment.amount);
                },
            })),
    ].sort((a, b) => a.at - b.at);

    let squareAt: Date | null = null;
    events.forEach((event, index) => {
        event.apply();
        // Things that happened at the same instant count as one.
        if (squareAt || event.at < lastBill.getTime() || events[index + 1]?.at === event.at) return;
        if ([...balances.values()].every((balance) => Math.abs(balance) < SQUARE)) squareAt = new Date(event.at);
    });
    const left = [...balances.values()].reduce((sum, balance) => sum + Math.max(0, balance), 0);
    return { squareAt, left };
}

/** A trip's recap, or null when it has no bills to tell of. */
export function tripRecap(facts: RecapFacts): TripRecap | null {
    const { bills, me } = facts;
    if (bills.length === 0) return null;
    const times = bills.map((bill) => bill.at.getTime());
    const lastBill = new Date(Math.max(...times));
    const firstDay = istDateKey(facts.start ?? new Date(Math.min(...times)));
    const endDay = istDateKey(facts.end ?? lastBill);
    const lastDay = endDay < firstDay ? firstDay : endDay;

    const people = new Set<string>();
    for (const bill of bills) {
        for (const part of paidBy(bill)) people.add(part.userId);
        for (const split of bill.splits) if (split.amount > 0) people.add(split.userId);
    }
    const mineOf = (parts: readonly { userId: string; amount: number }[]) => parts.reduce((sum, part) => sum + (part.userId === me ? part.amount : 0), 0);
    const big = bills.reduce((best, bill) => (bill.amount > best.amount || (bill.amount === best.amount && bill.at < best.at) ? bill : best));
    const { squareAt, left } = settling(facts.groupBills ?? bills, facts.payments, lastBill);

    return {
        bills: bills.length,
        people: people.size,
        firstDay,
        lastDay,
        days: daysBetween(firstDay, lastDay) + 1,
        total: bills.reduce((sum, bill) => sum + bill.amount, 0),
        mine: bills.reduce((sum, bill) => sum + mineOf(bill.splits), 0),
        paid: bills.reduce((sum, bill) => sum + mineOf(paidBy(bill)), 0),
        categories: byCategory(bills),
        biggest: { id: big.id, title: big.title, category: big.category, amount: big.amount, payers: paidBy(big), day: istDateKey(big.at) },
        often: mostOften(bills),
        settledIn: squareAt ? daysBetween(istDateKey(lastBill), istDateKey(squareAt)) : null,
        left,
        over: (facts.end ? istDateKey(facts.now) > lastDay : false) || left < SQUARE,
    };
}

// ── Words ───────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayParts(key: string) {
    const [year, month, day] = key.split('-').map(Number);
    return { year, month: MONTHS[month - 1], day };
}

/** "12 Dec". */
function dayWords(key: string): string {
    const { day, month } = dayParts(key);
    return `${day} ${month}`;
}

/** "12 Dec 2026", "10–12 Dec 2026", "28 Nov – 3 Dec 2026", "30 Dec 2026 – 2 Jan 2027". */
export function dayRange(firstDay: string, lastDay: string): string {
    const first = dayParts(firstDay);
    const last = dayParts(lastDay);
    const ending = `${dayWords(lastDay)} ${last.year}`;
    if (firstDay === lastDay) return ending;
    if (first.year !== last.year) return `${dayWords(firstDay)} ${first.year} – ${ending}`;
    return first.month === last.month ? `${first.day}–${ending}` : `${dayWords(firstDay)} – ${ending}`;
}

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "3 days · 4 people · 12 bills". */
export const recapCounts = (recap: TripRecap) => [counted(recap.days, 'day'), counted(recap.people, 'person', 'people'), counted(recap.bills, 'bill')].join(' · ');

/** A category by name; "Everything else" for the rest. */
export const recapCategoryName = (id: string) => (id === 'rest' ? 'Everything else' : (CATEGORIES[id] ?? CATEGORIES.general).label);

/** "58%"; a category too small to round up to one is "under 1%", never nothing. */
export const percentWords = (percent: number) => (percent < 1 ? 'under 1%' : `${percent}%`);

/** How fast everyone got square: "The same day", "The next day", "In 5 days", "In 3 weeks". */
export function settledWords(days: number): string {
    if (days <= 0) return 'The same day';
    if (days === 1) return 'The next day';
    return days < 14 ? `In ${days} days` : `In ${Math.round(days / 7)} weeks`;
}

/** "Ravi", "Ravi and Meera", or "3 people" when more than two tie. */
function oftenNames(userIds: readonly string[], nameOf: (userId: string) => string): string {
    if (userIds.length > 2) return counted(userIds.length, 'person', 'people');
    return payersPhrase(userIds.map((userId) => ({ userId, amount: 0 })), nameOf);
}

/** "5 of 12 bills", or "4 bills each" when several tie. */
const oftenBills = (often: NonNullable<TripRecap['often']>, bills: number) => (often.userIds.length > 1 ? `${counted(often.bills, 'bill')} each` : `${often.bills} of ${counted(bills, 'bill')}`);

type RecapPageId = 'open' | 'total' | 'yours' | 'categories' | 'biggest' | 'often' | 'settled';

/** One page of the story: a small heading, the one thing it says, and a line or two beneath. */
export interface RecapPage {
    id: RecapPageId;
    eyebrow: string;
    figure: string;
    lines: string[];
}

export interface RecapNames {
    title: string;
    /** "You" for yourself and a first name for anyone else. */
    nameOf: (userId: string) => string;
    money: (paise: number) => string;
}

/** The story, page by page, in the order it is told. The apps add the picture to share at its end. */
export function recapStory(recap: TripRecap, { title, nameOf, money }: RecapNames): RecapPage[] {
    // An average is a round figure: whole rupees.
    const about = (paise: number) => money(Math.round(paise / 100) * 100);
    const share = recap.total > 0 ? Math.round((recap.mine / recap.total) * 100) : 0;
    const [top] = recap.categories;
    const pages: RecapPage[] = [
        { id: 'open', eyebrow: 'Trip recap', figure: title, lines: [dayRange(recap.firstDay, recap.lastDay), recapCounts(recap)] },
        {
            id: 'total',
            eyebrow: 'Together you spent',
            figure: money(recap.total),
            lines: [
                ...(recap.people > 1 ? [`About ${about(recap.total / recap.people)} a person`] : []),
                ...(recap.days > 1 ? [`About ${about(recap.total / recap.days)} a day`] : []),
            ],
        },
        {
            id: 'yours',
            eyebrow: 'Your share',
            figure: money(recap.mine),
            lines: [recap.mine > 0 ? `${sentence(percentWords(share))} of the trip` : 'You weren’t in any of the splits', recap.paid > 0 ? `You paid ${money(recap.paid)} along the way` : 'The others paid the bills along the way'],
        },
        { id: 'categories', eyebrow: 'Most of it went on', figure: recapCategoryName(top.id), lines: [`${money(top.amount)} · ${top.percent}% of the trip`] },
        {
            id: 'biggest',
            eyebrow: 'The biggest bill',
            figure: recap.biggest.title,
            lines: [money(recap.biggest.amount), `${payersPhrase(recap.biggest.payers, nameOf)} paid on ${dayWords(recap.biggest.day)}`],
        },
    ];
    if (recap.often) pages.push({ id: 'often', eyebrow: 'Paid most often', figure: oftenNames(recap.often.userIds, nameOf), lines: [oftenBills(recap.often, recap.bills)] });
    pages.push(
        recap.settledIn === null
            ? { id: 'settled', eyebrow: 'Still to settle', figure: money(recap.left), lines: ['Settle up, and the trip is closed'] }
            : {
                  id: 'settled',
                  eyebrow: 'All square',
                  figure: settledWords(recap.settledIn),
                  lines: [recap.left < SQUARE ? 'Nobody owes anybody anything' : `Since then, ${money(recap.left)} more to settle`],
              },
    );
    return pages;
}

/**
 * The few facts beside the total, for the picture and the card that closes the story: short enough
 * to sit side by side. With amounts hidden, no rupee figure is in any of them.
 */
export function recapFacts(recap: TripRecap, { nameOf, money, hideAmounts }: Omit<RecapNames, 'title'> & { hideAmounts: boolean }): { label: string; value: string; note: string }[] {
    const settled = recap.settledIn !== null;
    return [
        { label: 'Biggest bill', value: recap.biggest.title, note: hideAmounts ? `on ${dayWords(recap.biggest.day)}` : money(recap.biggest.amount) },
        ...(recap.often ? [{ label: 'Paid most often', value: oftenNames(recap.often.userIds, nameOf), note: oftenBills(recap.often, recap.bills) }] : []),
        { label: settled ? 'All square' : 'Settling up', value: settled ? settledWords(recap.settledIn!) : 'Still going', note: settled ? 'after the last bill' : hideAmounts ? 'not square yet' : `${money(recap.left)} left` },
    ];
}

/** The recap as a message, for sharing without the picture. With amounts hidden, no rupee figure is in it. */
export function recapMessage(recap: TripRecap, { title, nameOf, money, hideAmounts }: RecapNames & { hideAmounts: boolean }): string {
    const top = recap.categories.slice(0, 3).map((category) => `${recapCategoryName(category.id)} ${percentWords(category.percent)}`);
    return [
        `${title}, ${dayRange(recap.firstDay, recap.lastDay)}`,
        recapCounts(recap),
        '',
        ...(hideAmounts ? [] : [`Together we spent ${money(recap.total)}`]),
        `Where it went: ${top.join(', ')}`,
        ...recapFacts(recap, { nameOf, money, hideAmounts }).map((fact) => `${fact.label}: ${fact.value} (${fact.note})`),
        '',
        'Split with SplitIT',
    ].join('\n');
}
