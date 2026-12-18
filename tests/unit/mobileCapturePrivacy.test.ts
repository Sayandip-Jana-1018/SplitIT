import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Roadmap section 7: "raw alert text never leaves the phone, and an automated test proves it".
 * Payment capture's code (the native module's bridge and src/capture) never talks to the server,
 * the alerts it keeps are read in one screen only, and the only ways out of that screen are the
 * share sheet you open yourself (with the masked copy) and Add or Pay, opened with an amount, a
 * title and a UPI reference: never an alert's text.
 */
const MOBILE = join(__dirname, '../../apps/mobile');
const read = (path: string) => readFileSync(join(MOBILE, path), 'utf8');
const captureFiles = ['modules/payment-alerts/index.ts', ...readdirSync(join(MOBILE, 'src/capture')).map((file) => `src/capture/${file}`)];

function sourcesUnder(dir: string): string[] {
    return readdirSync(join(MOBILE, dir), { withFileTypes: true }).flatMap((entry) => {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return sourcesUnder(path);
        return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });
}

describe('payment capture keeps alert text on the phone', () => {
    it.each(captureFiles)('%s never calls the server', (file) => {
        const source = read(file);
        expect(source).not.toMatch(/from '~\/api'|from '\.\.\/api|\bfetch\(|XMLHttpRequest|WebSocket|Sentry\.|reportError\(|console\.(log|info|warn|error)\(/);
    });

    it('reads kept alerts in the capture screen only', () => {
        const readers = sourcesUnder('src').filter((file) => /capturedAlerts\(/.test(read(file)));
        expect(readers).toEqual(['src/app/capture.tsx']);
    });

    it('ends with the session: signing out turns capture off and deletes what it kept', () => {
        // Otherwise the next person to sign in on this phone reads the last one's payments.
        const ledger = read('src/data/LedgerProvider.tsx');
        const signedOut = ledger.slice(ledger.indexOf("if (auth.status !== 'signed_out') return;"));
        expect(signedOut.slice(0, signedOut.indexOf('}, [auth.status]);'))).toContain('forgetCapture();');
        const forget = read('src/capture/forget.ts');
        expect(forget).toContain('stopCapture();');
        expect(forget).toContain('AsyncStorage.removeItem(REVIEWED_KEY)');
        const store = read('modules/payment-alerts/android/src/main/java/expo/modules/paymentalerts/AlertStore.kt');
        expect(store).toMatch(/fun stop\(context: Context\) \{\s*prefs\(context\)\.edit\(\)\.clear\(\)\.apply\(\)\s*file\(context\)\.delete\(\)/);
    });

    it('opens Add and Pay with an amount, a title and a reference, never the text', () => {
        const inbox = read('src/capture/ReviewList.tsx');
        const opened = [...inbox.matchAll(/router\.push\((\{[^\n]*\})\)/g)].map((match) => match[1]);
        expect(opened.length).toBeGreaterThan(0);
        for (const call of opened) expect(call).not.toMatch(/\.text\b|\.title\b|alert/);
    });

    it('keeps a payment as Personal with who was paid, the amount, when and the reference, never the text', () => {
        const inbox = read('src/capture/ReviewList.tsx');
        const saved = [...inbox.matchAll(/addPersonal\((\{[^\n]*\})\)/g)].map((match) => match[1]);
        expect(saved).toHaveLength(1);
        expect(saved[0]).not.toMatch(/\.text\b|\.title\b|alert/);
        expect(saved[0]).toMatch(/payment\.amount/);
    });

    it('shares only the masked copy, and only when you tap it', () => {
        const screen = read('src/app/capture.tsx');
        // ownNames only hides your own name in it too.
        expect([...screen.matchAll(/Share\.share\(([^\n]*)\)/g)].map((match) => match[1])).toEqual(['{ message: maskedReport(alerts, sourceName, now, ownNames) }']);
        expect(screen).not.toMatch(/from '~\/api'|\bfetch\(|Sentry\.|reportError\(/);
    });
});
