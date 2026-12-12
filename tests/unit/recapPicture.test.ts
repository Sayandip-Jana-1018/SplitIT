import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tripRecap, type RecapBill, type RecapPayment } from '@/lib/recap';
import { groupSymbol } from '@/lib/recapIcons';
import { drawable, PICTURE, recapPicture, type PictureOf } from '@/lib/recapPicture';
import { formatCurrency } from '@/lib/utils';

const day = (date: number) => new Date(`2026-12-${date}T13:00:00+05:30`);
const four = ['a', 'b', 'c', 'd'];
const bill = (id: string, title: string, category: string, amount: number, payerId: string, at: Date): RecapBill => ({ id, title, category, amount, payerId, splits: four.map((userId) => ({ userId, amount: amount / 4 })), at });

const goa = (over: Partial<PictureOf> = {}, bills: RecapBill[] | null = null): PictureOf => ({
    title: 'Goa Trip',
    emoji: '🏖️',
    recap: tripRecap({
        me: 'a',
        now: day(20),
        bills: bills ?? [
            bill('1', 'Villa, two nights', 'stay', 1_840_000, 'b', day(10)),
            bill('2', 'Parasailing', 'entertainment', 600_000, 'a', day(10)),
            bill('3', 'Scooters', 'transport', 240_000, 'a', day(11)),
            bill('4', 'Beach dinner', 'food', 480_000, 'a', day(12)),
        ],
        payments: [{ fromId: 'c', toId: 'b', amount: 790_000 }, { fromId: 'd', toId: 'b', amount: 260_000 }, { fromId: 'd', toId: 'a', amount: 530_000 }].map((row): RecapPayment => ({ ...row, status: 'completed', at: day(14) })),
    })!,
    names: { a: 'Asha Sharma', b: 'Ravi Menon', c: 'Meera Iyer', d: 'Kabir Khan' },
    hideAmounts: false,
    money: formatCurrency,
    ...over,
});

/** Draws it, and says how large the file says it is. */
async function draw(of: PictureOf, name?: string) {
    const response = await recapPicture(of);
    const png = Buffer.from(await response.arrayBuffer());
    // RECAP_PICTURES=<folder> keeps them, to look at.
    if (name && process.env.RECAP_PICTURES) writeFileSync(`${process.env.RECAP_PICTURES}/${name}.png`, png);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    return { response, png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const asked = vi.fn(async () => {
    throw new Error('The picture must not ask another server for anything');
});
beforeEach(() => vi.stubGlobal('fetch', asked));
afterEach(() => {
    vi.unstubAllGlobals();
    asked.mockClear();
});

describe('recapPicture', () => {
    it('is one portrait PNG, kept by nobody on the way', async () => {
        const { response, width, height } = await draw(goa(), 'shown');
        expect({ width, height }).toEqual(PICTURE);
        expect(response.headers.get('content-type')).toBe('image/png');
        expect(response.headers.get('cache-control')).toBe('private, no-store');
    });

    it('hides the amounts by drawing other words, and follows the palette', async () => {
        const shown = await draw(goa());
        const hidden = await draw(goa({ hideAmounts: true }), 'hidden');
        const gold = await draw(goa({ palette: 'noir-gold' }), 'noir-gold');
        const unknown = await draw(goa({ palette: 'not-a-palette' }));
        expect(hidden.png.equals(shown.png)).toBe(false);
        expect(gold.png.equals(shown.png)).toBe(false);
        // A palette it doesn't know is the default one.
        expect(unknown.png.equals(shown.png)).toBe(true);
    });

    it('asks no other server for a letter or an emoji, whatever a trip is called', async () => {
        const rows = [bill('1', 'होटल 🏨', 'stay', 4_00_00_000, 'b', day(10)), bill('2', '🍕🍕', 'food', 1_23_456, 'c', day(10)), ...['fuel', 'bills', 'medical', 'shopping', 'tickets'].map((category, index) => bill(`x${index}`, 'x', category, 80_000 + index * 4, 'd', day(11)))];
        await draw(goa({ title: 'गोवा 🏖️', emoji: '🦄', names: { a: 'আশা', b: 'Зоя', c: '' }, palette: 'sky-blue' }, rows), 'other-scripts');
        await draw(goa({ title: `Zoë & Đặng’s “Long” weekend — ${'very '.repeat(12)}long`, emoji: '✈️' }, [bill('1', 'A very long name for a bill at a restaurant by the sea', 'food', 100, 'a', day(10))]), 'long');
        expect(asked).not.toHaveBeenCalled();
    });
});

describe('drawable', () => {
    it('keeps Latin letters of every kind, and drops emoji from among them', () => {
        expect(drawable('Goa 🏖️ 2026')).toBe('Goa 2026');
        expect(drawable('Zoë & Đặng’s trip — ₹500')).toBe('Zoë & Đặng’s trip — ₹500');
        expect(drawable('  Manali\n  2026 👨‍👩‍👧 🇮🇳 ')).toBe('Manali 2026');
        expect(drawable('Zoe\u0308')).toBe('Zoë');
        // A skin tone and a keycap are more than one character each: none of their marks stays behind.
        expect(drawable('Hi 👋🏽 gang 2️⃣')).toBe('Hi gang 2');
    });

    it('is null for another script, or for nothing left to draw', () => {
        for (const text of ['गोवा', 'Goa गोवा', 'কলকাতা', 'Гоа', '旅行', '🏖️', '   ', '']) expect(drawable(text)).toBeNull();
    });
});

describe('groupSymbol', () => {
    it('has a symbol for every emoji a group can be made with, with or without its variation mark', () => {
        for (const emoji of ['✈️', '🏖️', '🏔️', '🏠', '🍕', '🎉', '🚗', '🎮', '💼', '🎓', '🏋️', '🎵', '☕', '🛒', '⚽', '🎬', '🍱', '👥']) expect(groupSymbol(emoji), emoji).toMatch(/^[mM]/);
        expect(groupSymbol('✈')).toBe(groupSymbol('✈️'));
        expect(groupSymbol('🦄')).toBeNull();
    });
});
