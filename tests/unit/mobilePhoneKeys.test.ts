import { describe, expect, it } from 'vitest';
import { countUnsent, forgottenOnLeaving, forgottenOnSignIn, keysOf, unsentKeys } from '../../apps/mobile/src/data/phoneKeys';

const asha = keysOf('asha');
const ravi = keysOf('ravi');
const kept = [...Object.values(asha), 'splitit.mode', 'splitit.look', 'splitit.ledger.v1'];

describe('what the phone keeps for each account', () => {
    it('choosing to sign out forgets all of it, and nothing else on the phone', () => {
        expect(forgottenOnLeaving(kept, true).sort()).toEqual(Object.values(asha).sort());
    });

    it('a session the server ended leaves only what was never sent', () => {
        const gone = forgottenOnLeaving(kept, false);
        expect(Object.values(asha).filter((key) => !gone.includes(key)).sort()).toEqual([asha.changes, asha.receipts, asha.stuck].sort());
    });

    it('the same person finds it again; anyone else clears it', () => {
        expect(forgottenOnSignIn(kept, 'asha')).toEqual([]);
        expect(forgottenOnSignIn([...kept, ...Object.values(ravi)], 'ravi').sort()).toEqual(Object.values(asha).sort());
        // One id that begins with another's is still someone else.
        expect(forgottenOnSignIn(kept, 'ash')).toEqual(Object.values(asha));
    });

    it('counts what is still to be sent, and an unreadable list as none', () => {
        expect(unsentKeys(kept).sort()).toEqual([asha.changes, asha.stuck].sort());
        expect(countUnsent([JSON.stringify([{ id: 'a' }, { id: 'b' }]), JSON.stringify([{ change: {} }]), null, 'not json', '{}'])).toBe(3);
    });
});
