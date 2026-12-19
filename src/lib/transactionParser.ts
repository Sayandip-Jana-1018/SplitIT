/**
 * Transaction Parser — extracts amount, merchant, date, UPI ref from raw OCR / notification text.
 * Works with GPay, PhonePe, Paytm screenshots and Indian bank SMS formats.
 * Enhanced with line-item extraction for receipt scanning.
 */

export interface ReceiptLineItem {
    name: string;
    quantity: number;
    price: number;      // in paise
    confidence: number; // 0-100
}

export interface ParsedTransaction {
    /** In paise, or the other currency's hundredths when `currency` isn't rupees: never record it as rupees then. */
    amount: number | null;
    merchant: string | null;
    method: string | null;        // gpay | phonepe | paytm | upi_other | card | cash
    upiRef: string | null;
    date: Date | null;
    confidence: number;           // 0-1
    /** ISO 4217 code the text's amounts look to be in; SplitIT records rupees. */
    currency: string;
    /** A photo read as rupees with another currency's sign in it, which may be a ₹ read wrong: worth a question. */
    currencyUnsure: boolean;
    rawText: string;
    items: ReceiptLineItem[];     // extracted line items
}

// ── Amount Patterns ──
// Written so that no two repeats can share the same run of characters (D-109):
// the spaces after a currency belong to it, and an amount is only read from the
// first digit of its run. Each matches what it did before.
const AMOUNT_PATTERNS = [
    /(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/gi,
    /(?:amount|amt|paid|debited|credited)[:\s]*(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)/gi,
    /(?:(?:₹|Rs\.?|INR)\s*)?(?<![\d,])([\d,]+(?:\.\d{1,2})?)\s*(?:paid|debited|sent|received)/gi,
];

// ── Currency ──
// Text counts as rupees unless it shows another currency and no rupee sign.
// S$ is checked before a bare $, which is read as US dollars.
const RUPEE_MARKER = /₹|\bRs\.?\s*\d|\bINR\b/i;
const FOREIGN_MARKERS: [code: string, marker: RegExp][] = [
    ['EUR', /€|\bEUR\b/i],
    ['GBP', /£|\bGBP\b/i],
    ['AED', /\bAED\b/i],
    ['SGD', /\bS\$|\bSGD\b/i],
    ['THB', /฿|\bTHB\b/i],
    ['JPY', /¥|\bJPY\b/i],
    ['USD', /\$|\bUSD\b/i],
];

export function detectCurrency(text: string): string {
    if (RUPEE_MARKER.test(text)) return 'INR';
    return FOREIGN_MARKERS.find(([, marker]) => marker.test(text))?.[0] ?? 'INR';
}

// ── Text read from a photo ──
// The readers on the phone and in the browser don't know the ₹ sign: on a bill in rupees
// (2026-12-20) it came back as ¥, %, F, 7, 2 and 3. So in a photo a sign proves nothing.
// Only a currency written out in letters does, on a bill with nothing Indian on it.
const INDIAN_BILL = /\b(?:GSTIN?|[CSI]GST|FSSAI|UPI|PAYTM|PHONEPE|GPAY|BHIM|RUPAY|RUPEES?)\b|\+91|\/-/i;
const FOREIGN_CODE: [code: string, marker: RegExp][] = [
    ['EUR', /\bEUR\b/],
    ['GBP', /\bGBP\b/],
    ['AED', /\bAED\b/],
    ['SGD', /\bSGD\b/],
    ['THB', /\bTHB\b/],
    ['JPY', /\bJPY\b/],
    ['USD', /\bUSD\b/],
];
const FOREIGN_SIGN = /[$€£¥฿]/;

function currencyInPhoto(text: string): { currency: string; unsure: boolean } {
    if (RUPEE_MARKER.test(text) || INDIAN_BILL.test(text)) return { currency: 'INR', unsure: false };
    const written = FOREIGN_CODE.find(([, marker]) => marker.test(text))?.[0];
    return written ? { currency: written, unsure: false } : { currency: 'INR', unsure: FOREIGN_SIGN.test(text) };
}

/** A photo's text with its amounts whole again: "Rs.1, 808/-" is 1,808, "1,823 .00" is 1,823.00, and a misread ₹ is ₹. */
function mendAmounts(text: string): string {
    return text
        .replace(/(\d),[ \t]{1,2}(?=\d{2,3}(?!\d))/g, '$1,')
        .replace(/(\d)[ \t]{1,2}\.(?=\d{2}(?!\d))/g, '$1.')
        .replace(/(^|[\s:])[$€£¥฿%¢?FZ](?=\d[\d,]*(?:\.\d{1,2})?(?:\s|$|\/))/gm, '$1₹');
}

// ── UPI Ref Patterns ──
const UPI_REF_PATTERNS = [
    /(?:UPI\s*(?:Ref|ref\.?|ID|Transaction\s*ID))[:\s#]*(\d{8,12})/gi,
    /(?:Ref\s*(?:No|Number|#))[:\s]*(\d{8,12})/gi,
    /(?:UTR)[:\s]*(\d{8,12})/gi,
];

// ── Method Detection ──
const METHOD_KEYWORDS: Record<string, string[]> = {
    gpay: ['google pay', 'gpay', 'g pay', 'tez'],
    phonepe: ['phonepe', 'phone pe'],
    paytm: ['paytm', 'pay tm'],
    card: ['credit card', 'debit card', 'card ending', 'visa', 'mastercard', 'rupay'],
};

// ── Merchant Patterns ──
const MERCHANT_PATTERNS = [
    /\b(?:paid to|sent to|transferred to|payment to|to)\s+([A-Za-z][\w\s&'.,-]{2,30})/gi,
    /\b(?:from)\s+([A-Za-z][\w\s&'.,-]{2,30})\s+(?:via|through)/gi,
    /\b(?:at)\s+([A-Za-z][\w\s&'.,-]{2,30})/gi,
];

// ── Line Item Patterns (for receipt scanning) ──
// Pattern: "2 x Coffee ₹240" or "2x Coffee 240.00" or "Coffee x2 ₹240"
// A name starts and ends with a non-space, as the shortest name always did, so
// the spaces around it are read one way only (D-109).
const LINE_ITEM_PATTERNS = [
    // "Paneer Tikka 1 320.00 320.00": item, quantity, rate, amount (the row's total), as Indian bills print them
    /^\s*([A-Za-z][\w\s&'.()/-]{1,40}?)\s+(\d{1,3})\s+([\d,]+(?:\.\d{1,2})?)\s+([\d,]+(?:\.\d{1,2})?)\s*$/,
    // "2 x ItemName ₹120.00" or "2x ItemName 120"
    /^[\s]*(\d+)\s*[xX×]\s+(\S(?:.*?\S)??)\s+(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/,
    // "ItemName x2 ₹120.00"
    /^[\s]*(\S(?:.*?\S)??)\s+[xX×]\s*(\d+)\s+(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/,
    // "ItemName          ₹120.00" (large gap or tabs between name and price)
    /^[\s]*([A-Za-z][\w\s&'.,-]{2,30}?)\s{2,}(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/,
    // "ItemName ... ₹120" (dots between)
    /^[\s]*([A-Za-z][\w\s&'.,-]{2,30}?)\s*\.{2,}\s*(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/,
    // "1. Coffee ₹120" (numbered list)
    /^[\s]*\d+[.)]\s+(\S(?:.*?\S)??)\s+(?:(?:₹|Rs\.?|INR)\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/,
];

// Words indicating summary/total lines (skip these)
const SKIP_KEYWORDS = [
    'total', 'subtotal', 'sub total', 'sub-total', 'grand total',
    'tax', 'gst', 'cgst', 'sgst', 'igst', 'vat', 'service charge',
    'discount', 'tip', 'gratuity', 'round off', 'round-off',
    'balance', 'change', 'cash', 'card', 'upi', 'net amount',
    'amount due', 'amount paid', 'payment', 'bill amount',
];

// ── Receipt totals ──
// A printed bill's bottom line, often with no rupee sign: "TOTAL 300.00",
// "Grand Total: ₹315", "Net Payable Rs. 1,250.50". Only separators and a
// currency may sit between the words and the number, so "Total Items: 3" and
// "Total Tax 15.00" are not totals. Sub-totals don't count.
const TOTAL_LINE = /\b(grand\s+total|net\s+(?:total|payable|amount)|amount\s+(?:payable|due)|total\s+(?:payable|due|amount)|bill\s+(?:total|amount)|payable|to\s+pay|total)[\s:=-]*(?:(?:₹|Rs\.?|INR)\s*)?(\d[\d,]*(?:\.\d{1,2})?)/i;
const SUBTOTAL = /\bsub[\s-]*total\b/i;
/** Words that make a total the one to pay, over any other total line. */
const FINAL_TOTAL = /grand|payable|net|due|to\s+pay|bill/i;

function toPaise(amount: string): number | null {
    const value = Number.parseFloat(amount.replaceAll(',', ''));
    return value > 0 && value < 10_000_000 ? Math.round(value * 100) : null;
}

/**
 * A receipt's total: the grand or payable total when it names one, otherwise
 * its last total line. Taken before any other amount, since a bill's first
 * rupee amount is usually its first item's price (D-108).
 */
function extractTotal(text: string): number | null {
    let last: number | null = null;
    for (const line of text.split(/\r?\n/)) {
        if (SUBTOTAL.test(line)) continue;
        const match = TOTAL_LINE.exec(line);
        const paise = match ? toPaise(match[2]) : null;
        if (paise === null) continue;
        if (FINAL_TOTAL.test(match?.[1] ?? '')) return paise;
        last = paise;
    }
    return last;
}

function extractAmount(text: string): number | null {
    const total = extractTotal(text);
    if (total !== null) return total;
    for (const pattern of AMOUNT_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(text);
        if (match) {
            const cleaned = match[1].replace(/,/g, '');
            const num = Number.parseFloat(cleaned);
            if (num > 0 && num < 10_000_000) {
                return Math.round(num * 100); // to paise
            }
        }
    }
    return null;
}

function extractUpiRef(text: string): string | null {
    for (const pattern of UPI_REF_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(text);
        if (match) return match[1];
    }
    return null;
}

function detectMethod(text: string): string | null {
    const lower = text.toLowerCase();
    for (const [method, keywords] of Object.entries(METHOD_KEYWORDS)) {
        if (keywords.some((kw) => lower.includes(kw))) return method;
    }
    if (lower.includes('upi')) return 'upi_other';
    return null;
}

function extractMerchant(text: string): string | null {
    for (const pattern of MERCHANT_PATTERNS) {
        pattern.lastIndex = 0;
        const match = pattern.exec(text);
        if (match) {
            return match[1].trim().replace(/\s+/g, ' ').slice(0, 40);
        }
    }
    return null;
}

/** The shop on a photographed bill: "paid to …" within one row, else the first row with words in it, where bills print their name. */
function merchantInPhoto(text: string): { merchant: string | null; named: boolean } {
    const rows = text.split(/\r?\n/);
    for (const row of rows) {
        const named = extractMerchant(row);
        if (named) return { merchant: named, named: true };
    }
    const first = rows.find((row) => /[A-Za-z]{3,}/.test(row))?.trim();
    return { merchant: first ? first.slice(0, 40) : null, named: false };
}

function isSkipLine(text: string): boolean {
    const lower = text.toLowerCase().trim();
    return SKIP_KEYWORDS.some(k => lower.includes(k));
}

export function extractLineItems(rawText: string): ReceiptLineItem[] {
    const lines = rawText.split(/\r?\n/);
    const items: ReceiptLineItem[] = [];
    const seenNames = new Set<string>();

    for (const line of lines) {
        if (!line.trim() || isSkipLine(line)) continue;

        for (const pattern of LINE_ITEM_PATTERNS) {
            const match = line.match(pattern);
            if (!match) continue;

            let name: string;
            let quantity = 1;
            let priceStr: string;
            let confidence = 80;

            if (match.length === 5) {
                // Item, quantity, rate, amount: the price is the row's amount, as printed.
                name = match[1].trim();
                quantity = Number.parseInt(match[2], 10) || 1;
                priceStr = match[4];
                const rate = Number.parseFloat(match[3].replace(/,/g, ''));
                const amount = Number.parseFloat(match[4].replace(/,/g, ''));
                confidence = Math.abs(rate * quantity - amount) < 1 ? 92 : 75;
            } else if (match.length === 4) {
                // Patterns with qty: either (qty, name, price) or (name, qty, price)
                const firstIsNum = /^\d+$/.test(match[1]);
                if (firstIsNum) {
                    quantity = Number.parseInt(match[1], 10) || 1;
                    name = match[2].trim();
                    priceStr = match[3];
                    confidence = 90;
                } else {
                    name = match[1].trim();
                    quantity = Number.parseInt(match[2], 10) || 1;
                    priceStr = match[3];
                    confidence = 85;
                }
            } else {
                // Patterns without qty: (name, price)
                name = match[1].trim();
                priceStr = match[2];
                confidence = 70;
            }

            // Clean and validate
            name = name.replace(/\s+/g, ' ').replace(/(?<![.…])[.…]+$/, '').trim();
            if (name.length < 2 || name.length > 40) continue;

            const priceNum = Number.parseFloat(priceStr.replace(/,/g, ''));
            if (Number.isNaN(priceNum) || priceNum <= 0 || priceNum > 1_000_000) continue;

            // Deduplicate
            const key = name.toLowerCase();
            if (seenNames.has(key)) continue;
            seenNames.add(key);

            items.push({
                name,
                quantity,
                price: Math.round(priceNum * 100), // to paise
                confidence,
            });

            break; // matched this line, move to next
        }
    }

    return items;
}

/** `fromPhoto` when the text was read from a picture, where a ₹ often comes back as something else. */
export function parseTransactionText(original: string, { fromPhoto = false } = {}): ParsedTransaction {
    const rawText = fromPhoto ? mendAmounts(original) : original;
    const { currency, unsure } = fromPhoto ? currencyInPhoto(original) : { currency: detectCurrency(original), unsure: false };
    const amount = extractAmount(rawText);
    const upiRef = extractUpiRef(rawText);
    const method = detectMethod(rawText);
    const { merchant, named } = fromPhoto ? merchantInPhoto(rawText) : { merchant: extractMerchant(rawText), named: true };
    const items = extractLineItems(rawText);

    // Confidence scoring
    let confidence = 0;
    if (amount) confidence += 0.4;
    if (merchant && named) confidence += 0.25;
    if (method) confidence += 0.2;
    if (upiRef) confidence += 0.15;

    return {
        amount,
        merchant,
        method,
        upiRef,
        date: new Date(),
        confidence,
        currency,
        currencyUnsure: unsure,
        rawText: original,
        items,
    };
}
