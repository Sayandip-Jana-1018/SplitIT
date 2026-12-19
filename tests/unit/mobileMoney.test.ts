import { describe, expect, it } from 'vitest';
import { balanceLabel, billLine, moneyParts, rupees } from '../../apps/mobile/src/ui/money';

describe('money as the phone sets it', () => {
    it('splits an amount into its sign and ₹, its rupees, and its paise (Static’s big amounts)', () => {
        expect(moneyParts(rupees(4_373_975, { sign: true }))).toEqual({ lead: '+₹', whole: '43,739', paise: '.75' });
        expect(moneyParts(rupees(-26_500, { sign: true }))).toEqual({ lead: '−₹', whole: '265', paise: '.00' });
        expect(moneyParts(rupees(1_234_567_800))).toEqual({ lead: '₹', whole: '1,23,45,678', paise: '.00' });
        expect(moneyParts('All square')).toBeNull();
    });

    it('shows a discount on a bill as taken away', () => {
        expect([45_000, 0, -5_000].map(billLine)).toEqual(['₹450.00', '₹0.00', '−₹50.00']);
    });

    it('says which way a balance goes', () => {
        expect([1, 0, -1].map(balanceLabel)).toEqual(['You are owed', 'All settled up', 'You owe']);
    });
});
