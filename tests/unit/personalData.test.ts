import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTACT_EMAIL, LEGAL_PAGES } from '@/lib/legal';

/*
 * The privacy page promises that deleting an account erases what's personal, and that the download
 * has everything. A new table with someone's data in it breaks both quietly, as recurring expenses
 * did until December 2026: so every such table in the schema must be dealt with by name here.
 */

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

/** Tables holding something about a person: linked to a User, or keyed by an email address. */
const personal = [...read('prisma/schema.prisma').matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
    .filter(([, name, body]) => name !== 'User' && (/^\s*\w+\s+User\??\s+@relation/m.test(body) || /^\s*(email|identifier)\s+String/m.test(body)))
    .map(([, name]) => name);

describe('what is kept about a person', () => {
    it('is found in the schema', () => {
        expect(personal).toEqual(expect.arrayContaining(['Transaction', 'RecurringExpense', 'Device', 'AuthCode', 'VerificationToken']));
    });

    it('goes when the account is deleted, unless it belongs to the group too', () => {
        // These stay, under "Deleted user" (the activity log by eraseFromActivityLog): the delete-account page says so.
        const stays = ['Group', 'Transaction', 'TransactionPayer', 'SplitItem', 'Settlement', 'GroupMessage', 'AuditLog'];
        const deletion = read('src/lib/accountDeletion.ts');
        const deleted = personal.filter((table) => deletion.includes(`tx.${lowerFirst(table)}.deleteMany(`));
        expect([...deleted, ...stays].sort()).toEqual([...personal].sort());
    });

    it('is in the download, unless it would let someone sign in', () => {
        // Session and code tables; Account's provider names, and everyone's paid parts, come with other rows.
        const leftOut = ['Session', 'RefreshToken', 'AuthCode', 'VerificationToken', 'PasswordResetToken', 'Account', 'TransactionPayer'];
        const account = read('src/lib/services/account.ts');
        const included = personal.filter((table) => account.includes(`prisma.${lowerFirst(table)}.findMany(`));
        expect([...included, ...leftOut].sort()).toEqual([...personal].sort());
    });
});

describe('the pages about SplitIT', () => {
    it('are all there, with the owner’s address written in one place', () => {
        for (const { href } of LEGAL_PAGES) expect(existsSync(join(process.cwd(), `src/app/(legal)${href}/page.tsx`)), href).toBe(true);
        const pages = LEGAL_PAGES.map(({ href }) => read(`src/app/(legal)${href}/page.tsx`)).join('\n');
        expect(pages).not.toContain(CONTACT_EMAIL);
    });

    it('are linked wherever an account can be made, on the website and the phone', () => {
        for (const page of ['src/app/(auth)/login/page.tsx', 'src/app/(auth)/register/page.tsx', 'apps/mobile/src/app/sign-in.tsx', 'apps/mobile/src/app/sign-up.tsx']) {
            expect(read(page), page).toContain('<AgreeNote />');
        }
    });

    it('have Google named wherever its AI is given something', () => {
        const places = [
            'src/app/(app)/transactions/scan/page.tsx',
            'src/components/features/AIChatPanel.tsx',
            'src/components/features/voice/VoiceOverlayPanels.tsx',
            'apps/mobile/src/app/scan.tsx',
            'apps/mobile/src/ui/VoiceEntry.tsx',
        ];
        for (const place of places) expect(read(place), place).toMatch(/Google’s AI/);
        // The only code that calls Gemini: a new use needs its own words on screen, and a line on the privacy page.
        const callers = (readdirSync(join(process.cwd(), 'src'), { recursive: true }) as string[])
            .filter((file) => /\.tsx?$/.test(file) && read(join('src', file)).includes('await generateWithGemini('))
            .map((file) => file.replace(/\\/g, '/'))
            .sort();
        expect(callers).toEqual(['app/api/ai/chat/route.ts', 'lib/services/receiptScan.ts', 'lib/services/voiceParse.ts']);
    });
});
