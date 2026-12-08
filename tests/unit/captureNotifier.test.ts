import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CREDIT, DEBIT, NOT_A_PAYMENT } from '@/lib/payments/alert';
import { PAYMENTS, TRAPS } from '../helpers/paymentAlertCorpus';

/*
 * The phone's own "₹450 sent" notification (Notifier.kt) decides on its own, natively, before the
 * app opens. It once kept an older copy of the app reader's refusals and so notified a gift-card
 * refund the inbox had stopped showing. Here its patterns are read from the Kotlin file and must be
 * the app reader's, word for word, and its decision (mirrored below) must agree on the whole corpus.
 */

const kotlin = readFileSync(new URL('../../apps/mobile/modules/payment-alerts/android/src/main/java/expo/modules/paymentalerts/Notifier.kt', import.meta.url), 'utf8');

/** `private val NAME = Regex("""(?i)…""")` as a case-blind RegExp. */
function kotlinRegex(name: string, flags = 'i'): RegExp {
    const match = new RegExp(String.raw`val ${name} = Regex\("""\(\?i\)(.*?)"""\)`).exec(kotlin);
    if (!match) throw new Error(`Notifier.kt has no ${name}`);
    return new RegExp(match[1], flags);
}

const listBlock = /val NOT_A_PAYMENT = listOf\(([\s\S]*?)\n {2}\)/.exec(kotlin)?.[1] ?? '';
const notAPayment = [...listBlock.matchAll(/Regex\("""\(\?i\)(.*?)"""\)/g)].map((match) => new RegExp(match[1], 'i'));
const debit = kotlinRegex('DEBIT');
const credit = kotlinRegex('CREDIT');
const sum = kotlinRegex('SUM', 'gi');
const verbSum = kotlinRegex('VERB_SUM');
const balanceBefore = kotlinRegex('BALANCE_BEFORE');

const paise = (raw: string) => Math.round(Number(raw.replace(/,/g, '')) * 100);

/** Notifier.maybeNotify's decision, without its once-per-payment memory: what it would say, or null. */
function notice(text: string): { sent: boolean; amount: number } | null {
    if (notAPayment.some((pattern) => pattern.test(text))) return null;
    const out = debit.exec(text);
    const into = credit.exec(text);
    if (!out && !into) return null;
    const sent = !into || (out !== null && out.index < into.index);
    const first = [...text.matchAll(sum)].find((match) => !balanceBefore.test(text.slice(Math.max(0, match.index - 24), match.index)));
    const raw = first?.[1] ?? verbSum.exec(text)?.[1];
    return raw ? { sent, amount: paise(raw) } : null;
}

describe("the phone's own payment-noticed check", () => {
    it("refuses with the app reader's patterns, word for word and in order", () => {
        expect(notAPayment.length).toBeGreaterThan(0);
        expect(notAPayment.map((pattern) => pattern.source)).toEqual(NOT_A_PAYMENT.map((pattern) => pattern.source));
        expect(NOT_A_PAYMENT.every((pattern) => pattern.flags === 'i')).toBe(true);
    });

    it('knows money sent from money received by the same words as the app', () => {
        expect(debit.source).toBe(DEBIT.source);
        expect(credit.source).toBe(CREDIT.source);
    });

    it('stays quiet for a gift-card refund, the alert it used to notify', () => {
        expect(notice('Refund Gift Card added to your Amazon Pay balance | Refund Gift Card Id XXXX of value Rs.40.00 has been linked to your Amazon Pay balance.')).toBeNull();
    });

    it.each(TRAPS)('stays quiet for %s', (text) => {
        expect(notice(text)).toBeNull();
    });

    it.each(PAYMENTS)('notices %s, the right amount and way', (text, expected) => {
        expect(notice(text)).toEqual({ sent: expected.direction === 'debit', amount: expected.amount });
    });
});
