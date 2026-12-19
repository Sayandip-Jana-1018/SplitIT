import { describe, expect, it } from 'vitest';
import { detectCurrency, extractLineItems, parseTransactionText } from '@/lib/transactionParser';

describe('parseTransactionText', () => {
    it('reads rupee amounts from UPI messages and bank texts', () => {
        expect(parseTransactionText('Paid ₹450 to Chai Point via Google Pay').amount).toBe(45_000);
        expect(parseTransactionText('Rs. 1,200.50 debited from A/c XX1234').amount).toBe(120_050);
        expect(parseTransactionText('INR 99 sent to Ravi').currency).toBe('INR');
    });

    it('says which currency an amount is in, so it is never taken for rupees (it read "$25.00 paid" as ₹25)', () => {
        const coffee = parseTransactionText('Amount $25.00 paid at Starbucks');

        expect(coffee.currency).toBe('USD');
        expect(coffee.amount).toBe(2_500);
        expect(parseTransactionText('Total USD 12.50 paid')).toMatchObject({ amount: 1_250, currency: 'USD' });
    });
});

describe('a printed bill', () => {
    // What Tesseract read from the browser tests' receipt, line for line (D-108).
    const scanned = 'Masala Dosa 180.00\nFilter Coffee 120.00\nTOTAL 300.00\nUPI Ref 412345678901\nPaid to Sunrise Cafe\n';

    it('reads its total, which has no rupee sign (it read none, and a lucky "Paid" on the next line hid that)', () => {
        const bill = parseTransactionText(scanned);
        expect(bill.amount).toBe(30_000);
        expect(bill.merchant).toBe('Sunrise Cafe');
        expect(parseTransactionText('TOTAL 300.00').amount).toBe(30_000);
    });

    it('takes the total, not the first price, when the items carry a rupee sign', () => {
        expect(parseTransactionText('Idli ₹60.00\nVada ₹40.00\nTotal ₹100.00').amount).toBe(10_000);
    });

    it('takes the grand total over a sub-total and the taxes', () => {
        expect(parseTransactionText('Sub Total 300.00\nCGST 2.5% 7.50\nSGST 2.5% 7.50\nGrand Total 315.00').amount).toBe(31_500);
        expect(parseTransactionText('Subtotal: 300\nSub-Total 300\nTotal: 315').amount).toBe(31_500);
        expect(parseTransactionText('Grand Total 315.00\nTotal Savings 20').amount).toBe(31_500);
    });

    it('reads a payable amount, with or without a currency or a colon', () => {
        expect(parseTransactionText('Net Payable Rs. 1,250.50').amount).toBe(125_050);
        expect(parseTransactionText('Amount payable: 499').amount).toBe(49_900);
        expect(parseTransactionText('TOTAL INR 2,000').amount).toBe(200_000);
        expect(parseTransactionText('Total Amount - 640').amount).toBe(64_000);
    });

    it('doesn\'t take a count or a tax for the total', () => {
        expect(parseTransactionText('Total Items: 3\nTotal Tax 15.00\nTotal ₹315').amount).toBe(31_500);
        expect(parseTransactionText('Total Qty 2').amount).toBeNull();
    });

    it('still never reads another currency as rupees', () => {
        expect(parseTransactionText('Total USD 12.50').currency).toBe('USD');
    });
});

describe('a bill\'s item lines', () => {
    it('reads an item and its quantity, on either side of the name', () => {
        expect(extractLineItems('2 x Filter Coffee ₹240')).toEqual([{ name: 'Filter Coffee', quantity: 2, price: 24_000, confidence: 90 }]);
        expect(extractLineItems('Masala Dosa x3 Rs. 540.00')).toEqual([{ name: 'Masala Dosa', quantity: 3, price: 54_000, confidence: 85 }]);
    });

    it('keeps the currency out of the name, even with spaces between them', () => {
        expect(extractLineItems('1. Paneer Tikka Rs   260')).toEqual([{ name: 'Paneer Tikka', quantity: 1, price: 26_000, confidence: 70 }]);
        expect(extractLineItems('Veg Biryani .... ₹ 220')).toEqual([{ name: 'Veg Biryani', quantity: 1, price: 22_000, confidence: 70 }]);
    });

    it('reads an Indian bill row: item, quantity, rate and amount, the amount as its price', () => {
        expect(extractLineItems('Paneer Tikka 1 320.00 320.00\nButter Naan 4 60.00 240.00\nChicken Biryani 2 350.00 700.00')).toEqual([
            { name: 'Paneer Tikka', quantity: 1, price: 32_000, confidence: 92 },
            { name: 'Butter Naan', quantity: 4, price: 24_000, confidence: 92 },
            { name: 'Chicken Biryani', quantity: 2, price: 70_000, confidence: 92 },
        ]);
        // A rate and amount that don't agree are kept at the amount printed, less sure.
        expect(extractLineItems('Fresh Lime Soda 3 90.00 260.00')).toEqual([{ name: 'Fresh Lime Soda', quantity: 3, price: 26_000, confidence: 75 }]);
        // Totals are still not items.
        expect(extractLineItems('Sub Total 6 2030.00 2030.00')).toEqual([]);
    });

    it('takes the shortest name: a one-character name is too short, so the line is no item (D-109)', () => {
        // A rewrite that tried longer names first read this as "- Rs" for ₹100.
        expect(extractLineItems('1. - Rs 100')).toEqual([]);
    });
});

describe('text built to make a parser backtrack (D-109)', () => {
    // The old item pattern took 8 s on the first of these at 3,000 characters.
    it.each([
        ['spaces after an item\'s name', '2 x a' + ' '.repeat(100_000) + 'b'],
        ['a gap after a name', 'Tea' + ' '.repeat(100_000) + 'x'],
        ['digits before no "paid"', '1'.repeat(100_000) + 'x'],
        ['spaces after "paid"', 'paid' + ' '.repeat(100_000) + 'x'],
        ['a dot leader to nowhere', 'Tea' + '.'.repeat(100_000) + 'x'],
        ['a quantity and rate, then spaces', 'Tea 1 20.00' + ' '.repeat(100_000) + 'x'],
        ['a name of spaces before a quantity', 'T' + ' '.repeat(100_000) + '1 20 20x'],
    ])('reads %s in linear time', (_shape, text) => {
        const start = performance.now();
        parseTransactionText(text);
        expect(performance.now() - start).toBeLessThan(1_000);
    });
});

describe('detectCurrency', () => {
    it.each([
        ['€8.50 bezahlt', 'EUR'],
        ['Total £12.00', 'GBP'],
        ['AED 45 paid', 'AED'],
        ['Paid S$15.00', 'SGD'],
        ['Paid US$15.00', 'USD'],
        ['฿120 received', 'THB'],
        ['Total ¥1,200', 'JPY'],
    ])('reads %s as %s', (text, currency) => {
        expect(detectCurrency(text)).toBe(currency);
    });

    it('reads rupees when the text shows no currency, or shows a rupee sign next to another', () => {
        expect(detectCurrency('Total 450.00 paid')).toBe('INR');
        expect(detectCurrency('Rs 450 (about $5.40)')).toBe('INR');
        expect(detectCurrency('Worked 8 hrs 30 min')).toBe('INR');
    });
});

describe('text read from a photo, where a ₹ comes back as something else', () => {
    const photo = (text: string) => parseTransactionText(text, { fromPhoto: true });

    // What the website's reader made of a bill priced in ₹ on 2026-12-20: it was taken for yen, and its total thrown away.
    const MISREAD = ['Zomato Dining', 'Paid at Olive Bistro', 'Margherita Pizza 5: 3 7445 7445', 'Item total 1,190', 'Platform fee %5', 'Grand total ¥1,254.50'].join('\n');

    it('reads the total of a bill in ₹ that came back as ¥, and asks whether it is rupees', () => {
        expect(photo(MISREAD)).toMatchObject({ amount: 125_450, currency: 'INR', currencyUnsure: true, merchant: 'Olive Bistro', rawText: MISREAD });
    });

    it.each(['$', '£', '€', '¥', '%', '?', 'F', 'Z'])('takes %s before an amount for a misread ₹', (sign) => {
        expect(photo(`Sub Total ${sign}400.00\nTotal ${sign}420.00`)).toMatchObject({ amount: 42_000, currency: 'INR' });
    });

    it.each(['GSTIN 19AABCB1234F1Z5', 'CGST 2.5% 10.00', 'FSSAI 12819013000123', 'Ph +91 33 2229 0000', 'UPI: scan to pay', 'Total 420/-'])('is sure of rupees on a bill that says %s', (sign) => {
        expect(photo(`${sign}\nTotal $420.00`)).toMatchObject({ currency: 'INR', currencyUnsure: false });
    });

    it('believes another currency only when it is written out, on a bill with nothing Indian on it', () => {
        expect(photo('Dubai Mall Cafe\nTotal AED 45.00')).toMatchObject({ currency: 'AED', currencyUnsure: false });
        expect(photo('GSTIN 19AABCB1234F1Z5\nTotal USD 45.00').currency).toBe('INR');
    });

    it('puts back amounts the reader broke apart', () => {
        expect(photo('PAYABLE Rs.1, 808/-').amount).toBe(180_800);
        expect(photo('Grand Total 1,823 .00').amount).toBe(182_300);
        expect(photo('Bill Amount 2, 431.00').amount).toBe(243_100);
    });

    it('does not find a shop inside another word', () => {
        expect(parseTransactionText('Zomato Dining').merchant).toBeNull();
        expect(parseTransactionText('Chaat Corner').merchant).toBeNull();
    });

    it('names the bill after its first row of words when it says no more', () => {
        expect(photo('** 12 **\nSAGAR RATNA\nTotal 90.00')).toMatchObject({ merchant: 'SAGAR RATNA' });
        expect(photo('12\n90').merchant).toBeNull();
    });
});
