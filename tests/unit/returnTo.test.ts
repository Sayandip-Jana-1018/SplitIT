import { describe, expect, it } from 'vitest';
import { authHref, invitePath, returnPath } from '@/lib/returnTo';

describe('returnPath', () => {
    it('keeps a path on this site, with what follows it', () => {
        for (const path of ['/dashboard', '/join/abc123?by=m1', '/groups/g1?tab=members#top', '/api/v1/auth/handoff/finish?challenge=a%2Bb']) {
            expect(returnPath(path)).toBe(path);
        }
    });

    it('refuses whatever a browser would take to another site, and anything that isn\'t a path', () => {
        for (const value of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '/.//evil.example', 'https://evil.example/join/a', 'javascript:alert(1)', 'join/abc', '', null, undefined, 7]) {
            expect(returnPath(value)).toBeNull();
        }
    });
});

describe('invitePath', () => {
    it('is a group\'s link or a claim link', () => {
        expect(invitePath('/join/abc123?by=m1')).toBe('/join/abc123?by=m1');
        expect(invitePath('/claim/tok_en-1')).toBe('/claim/tok_en-1');
    });

    it('is no other page, however it\'s written', () => {
        for (const value of ['/dashboard', '/join', '/join/', '/joined/abc', '/join/../settings', '/api/v1/auth/handoff/finish?challenge=a', '//evil.example/join/abc', `/join/${'a'.repeat(200)}`, null]) {
            expect(invitePath(value)).toBeNull();
        }
    });
});

describe('authHref', () => {
    it('says where to go back to, and nothing when that\'s the usual place', () => {
        expect(authHref('/register', '/join/abc?by=m1')).toBe('/register?callbackUrl=%2Fjoin%2Fabc%3Fby%3Dm1');
        expect(authHref('/login', '/dashboard')).toBe('/login');
        expect(authHref('/login', null)).toBe('/login');
    });
});
