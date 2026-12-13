/** What the phone's home-screen widget says (apps/mobile/src/widget/snapshot.ts). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkedWords, hexColour, widgetSnapshot, widgetWords, type WidgetSource } from '../../apps/mobile/src/widget/snapshot';

const at = new Date(2026, 11, 13, 15, 40).getTime();
const signedIn = (net: number, over: object = {}): WidgetSource => ({ status: 'signed_in', groups: 2, net, checkedAt: at, ...over });
const colours = { accent: 'rgb(119,76,213)', accent2: 'rgb(0, 5, 255)', pool: '#E085D6', ink: '#ffffff' };

describe('the home-screen widget’s words', () => {
    it('are Home’s, with the sum and when it was checked', () => {
        expect(widgetWords(signedIn(124_000))).toEqual({ label: 'You are owed', amount: '₹1,240.00', checked: '13 Dec, 3:40 pm', add: true });
        // "You owe" already says which way: no minus in front of it.
        expect(widgetWords(signedIn(-26_550))).toMatchObject({ label: 'You owe', amount: '₹265.50' });
        expect(widgetWords(signedIn(0))).toMatchObject({ label: 'All settled up', amount: '₹0.00' });
        expect(widgetWords(signedIn(500, { checkedAt: null }))).toMatchObject({ amount: '₹5.00', checked: null });
    });

    it('never show a sum that isn’t really yours: signed out, in the demo, or in no group', () => {
        expect(widgetWords({ status: 'signed_out' })).toEqual({ label: 'Sign in to see your balance', amount: null, checked: null, add: false });
        expect(widgetWords({ status: 'demo' })).toMatchObject({ amount: null, checked: null, add: true });
        expect(widgetWords(signedIn(0, { groups: 0 }))).toMatchObject({ label: 'No groups yet', amount: null, add: true });
    });

    it('say the time the way the app does, midnight and noon included', () => {
        expect(checkedWords(new Date(2026, 0, 1, 0, 5).getTime())).toBe('1 Jan, 12:05 am');
        expect(checkedWords(new Date(2026, 6, 9, 12, 0).getTime())).toBe('9 Jul, 12:00 pm');
        expect(checkedWords(new Date(2026, 6, 9, 11, 59).getTime())).toBe('9 Jul, 11:59 am');
    });

    it('go in colours Android can read', () => {
        expect(hexColour('rgb(119,76,213)')).toBe('#774cd5');
        expect(hexColour('rgb(0, 5, 255)')).toBe('#0005ff');
        expect(hexColour('#E085D6')).toBe('#E085D6');
    });

    it('are handed over under the names BalanceStore.kt reads', () => {
        const kotlin = readFileSync(new URL('../../apps/mobile/modules/home-widget/android/src/main/java/expo/modules/homewidget/BalanceStore.kt', import.meta.url), 'utf8');
        const read = [...kotlin.matchAll(/kept\.(?:text|colour|optBoolean)\("(\w+)"/g)].map((match) => match[1]);
        expect(Object.keys(widgetSnapshot(signedIn(0), colours)).sort()).toEqual(read.sort());
        for (const colour of ['accent', 'accent2', 'pool', 'ink'] as const) expect(widgetSnapshot(signedIn(0), colours)[colour]).toMatch(/^#[\da-f]{6}$/i);
    });
});
