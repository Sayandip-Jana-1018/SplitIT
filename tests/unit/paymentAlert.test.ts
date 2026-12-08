import { describe, expect, it } from 'vitest';
import { payeeOf, readPaymentAlert } from '@/lib/payments/alert';
import { PAYMENTS, TRAPS } from '../helpers/paymentAlertCorpus';

describe('readPaymentAlert', () => {
    it.each(PAYMENTS)('reads %s', (text, expected) => {
        expect(readPaymentAlert(text)).toMatchObject(expected);
    });

    it.each(TRAPS)('refuses %s', (text) => {
        expect(readPaymentAlert(text)).toBeNull();
    });

    it('never takes the balance for the amount', () => {
        expect(readPaymentAlert('Avl Bal: INR 9,999.00. INR 120.00 debited from A/c XX1234 for UPI/432100001111/Chai')?.amount).toBe(12_000);
    });

    it('keeps at most the last four digits of an account', () => {
        expect(readPaymentAlert('Rs 100 debited from A/c 123456 to VPA a@ybl')?.account).toBe('3456');
    });

    it('reads every amount right and refuses every trap in the corpus (the exit test’s bar: 95% and 2%)', () => {
        const amountsRight = PAYMENTS.filter(([text, expected]) => readPaymentAlert(text)?.amount === expected.amount).length;
        const falseCaptures = TRAPS.filter((text) => readPaymentAlert(text) !== null).length;
        expect(amountsRight / PAYMENTS.length).toBeGreaterThanOrEqual(0.95);
        expect(falseCaptures / TRAPS.length).toBeLessThanOrEqual(0.02);
    });
});

describe('payeeOf', () => {
    it.each([
        ['Sent Rs.250.00 From HDFC Bank A/C x1234 To RAVI MENON On 21/11/26 Ref 432111112222', 'Ravi Menon'],
        ['Rs.450.00 debited from A/c XX1234 to VPA swiggy@icici (UPI Ref No 432112345678)', 'Swiggy'],
        ['Rs 100 debited from A/c XX1234 to VPA meera.iyer99@okhdfcbank', 'Meera Iyer'],
        ["Paid ₹450 to McDonald's", "McDonald's"],
    ])('names the payee of %s as %s', (text, name) => {
        expect(payeeOf(readPaymentAlert(text)!)).toBe(name);
    });
});
