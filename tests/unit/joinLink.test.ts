import { describe, expect, it } from 'vitest';
import { joinPath, readJoinLink } from '@/lib/joinLink';

describe('an invite link', () => {
    it('says who sent it, when that is known', () => {
        expect(joinPath('abc123', 'cmember1')).toBe('/join/abc123?by=cmember1');
        expect(joinPath('abc123')).toBe('/join/abc123');
        expect(joinPath('abc123', null)).toBe('/join/abc123');
    });

    it('reads back as it was made, however it was pasted', () => {
        expect(readJoinLink(`https://splitit.test${joinPath('abc123', 'cmember1')}`)).toEqual({ code: 'abc123', by: 'cmember1' });
        expect(readJoinLink('  Join us: https://splitit.test/join/abc123?utm=x&by=cmember1 see you ')).toEqual({ code: 'abc123', by: 'cmember1' });
        expect(readJoinLink('abc123')).toEqual({ code: 'abc123', by: null });
        expect(readJoinLink('abc123?by=cmember1')).toEqual({ code: 'abc123', by: 'cmember1' });
        expect(readJoinLink('https://splitit.test/join/abc123#top')).toEqual({ code: 'abc123', by: null });
        expect(readJoinLink('')).toEqual({ code: '', by: null });
    });

    it('drops a sender too long to be one', () => {
        expect(readJoinLink(`/join/abc123?by=${'x'.repeat(65)}`)).toEqual({ code: 'abc123', by: null });
    });
});
