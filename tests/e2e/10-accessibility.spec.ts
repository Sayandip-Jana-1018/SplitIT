import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, type Browser, type Page } from '@playwright/test';
import type { AxeResults, RunOptions } from 'axe-core';
import { addExpense, createGroup, newPerson, newPhone, pathOf, signUp, test } from './support';

/*
 * What someone using a screen reader, a keyboard or larger text relies on (Phase 8, step 5,
 * 2026-12-23): every page says what it is (its own title and one main heading), every control has
 * a name, words stand out from what's behind them, and a panel that opens takes the keyboard,
 * keeps it, and gives it back.
 *
 * Static is measured, light and dark: its colours hold still. axe can't judge words on moving glass.
 */

const AXE = readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8');
const RULES: RunOptions = { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { 'target-size': { enabled: true } } };

/** Everything axe calls a fault on the page, as short lines. */
async function faults(page: Page): Promise<string[]> {
    await page.evaluate(AXE);
    return page.evaluate(async (rules) => {
        const { axe } = globalThis as unknown as { axe: { run: (on: Document, rules: RunOptions) => Promise<AxeResults> } };
        const { violations } = await axe.run(document, rules);
        return violations.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')} ${node.html.slice(0, 120)}`));
    }, RULES);
}

async function stillPhone(browser: Browser, theme: 'light' | 'dark'): Promise<Page> {
    const page = await newPhone(browser);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((mode) => {
        localStorage.setItem('SplitX-engine', 'static');
        localStorage.setItem('SplitX-theme', mode);
    }, theme);
    return page;
}

for (const theme of ['light', 'dark'] as const) {
    test(`every page has its own title, one main heading and no accessibility faults (${theme})`, async ({ browser }) => {
        test.setTimeout(180_000);
        const page = await stillPhone(browser, theme);
        const visitor = await stillPhone(browser, theme);
        await signUp(page, newPerson('Asha'));
        const { id, inviteLink } = await createGroup(page, 'Goa');
        await addExpense(page, id, { title: 'Beach shack dinner', rupees: 4800 });

        const wrong: string[] = [];
        const titles = new Map<string, string>();
        const visit = async (on: Page, path: string) => {
            await on.goto(path);
            await expect(on.getByRole('heading', { level: 1 }).first(), `${path}'s main heading`).toBeVisible();
            await on.waitForLoadState('networkidle');
            const name = path.replace(id, '[id]').replace(/\?.*/, '');
            if ((await on.getByRole('heading', { level: 1 }).count()) !== 1) wrong.push(`${name}: more than one main heading`);
            const title = await on.title();
            const taken = titles.get(title);
            if (taken) wrong.push(`${name}: the same title as ${taken}, "${title}"`);
            titles.set(title, name);
            // Text fading in is faint on purpose; what's measured is where it comes to rest.
            await expect.poll(() => on.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).length)).toBe(0);
            wrong.push(...(await faults(on)).map((fault) => `${name}: ${fault}`));
        };

        for (const path of ['/', '/login', '/register', '/forgot-password', pathOf(inviteLink), '/privacy', '/nowhere']) await visit(visitor, path);
        for (const path of [
            '/dashboard', '/groups', `/groups/${id}`, `/groups/${id}/journey`, `/groups/${id}/recap`, `/groups/${id}/receipts`,
            '/transactions', `/transactions/new?groupId=${id}`, '/transactions/scan', '/settlements', '/contacts', '/analytics',
            '/habits', '/personal', '/recurring', '/settings',
        ]) await visit(page, path);

        expect(wrong).toEqual([]);
    });
}

test('a panel takes the keyboard, keeps it, and gives it back', async ({ browser }) => {
    const page = await stillPhone(browser, 'light');
    await signUp(page, newPerson('Asha'));
    const { id } = await createGroup(page, 'Goa');
    const panel = page.locator('[role="dialog"], [role="alertdialog"]').filter({ visible: true }).last();

    for (const [path, name] of [
        ['/dashboard', /^Notifications/],
        ['/dashboard', /^Ask SplitIT AI$/],
        ['/groups', /^New group$/],
        [`/groups/${id}`, /^Invite people$/],
        [`/transactions/new?groupId=${id}`, /^Category/],
        ['/settings', /^Edit profile$/],
    ] as const) {
        await page.goto(path);
        const opener = page.getByRole('button', { name }).first();
        await opener.focus();
        await page.keyboard.press('Enter');
        await expect(panel, `${name} opens a panel`).toBeVisible();
        const holdsFocus = () => panel.evaluate((el) => el.contains(document.activeElement));
        await expect.poll(holdsFocus, { message: `${name}: the keyboard moves into the panel` }).toBe(true);
        for (let i = 0; i < 12; i += 1) {
            await page.keyboard.press('Tab');
            expect(await holdsFocus(), `${name}: Tab ${i + 1} stays in the panel`).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect(panel, `${name}: Escape closes it`).toBeHidden();
        await expect(opener, `${name}: the keyboard goes back to its button`).toBeFocused();
    }
});

test('a field shows when it has the keyboard', async ({ browser }) => {
    const page = await stillPhone(browser, 'light');
    await signUp(page, newPerson('Asha'));
    const { id } = await createGroup(page, 'Goa');
    // Activity has a search box once there is something to search.
    await addExpense(page, id, { title: 'Beach shack dinner', rupees: 4800 });
    /** How the field and the boxes around it are drawn: something here must change. */
    const drawn = (el: Element) => {
        const styles: string[] = [];
        for (let box: Element | null = el; box && styles.length < 4; box = box.parentElement) {
            const { outlineStyle, outlineColor, boxShadow, borderTopColor, backgroundImage, backgroundColor } = getComputedStyle(box);
            styles.push([outlineStyle, outlineColor, boxShadow, borderTopColor, backgroundImage, backgroundColor].join());
        }
        return styles.join(' | ');
    };
    const silent: string[] = [];
    for (const [path, opener] of [[`/transactions/new?groupId=${id}`], ['/transactions'], ['/contacts', 'Add a contact'], ['/settings', 'Edit profile'], ['/groups', 'New group']] as const) {
        await page.goto(path);
        if (opener) await page.getByRole('button', { name: opener, exact: true }).first().click();
        const fields = page.locator('input:not([type="file"]):not([type="checkbox"]):not([type="radio"]), textarea').filter({ visible: true });
        await expect(fields.first()).toBeVisible();
        for (const field of await fields.all()) {
            await field.focus();
            await field.blur();
            const resting = await field.evaluate(drawn);
            await field.focus();
            if ((await field.evaluate(drawn)) === resting) silent.push(`${path}: ${await field.getAttribute('aria-label') ?? await field.getAttribute('placeholder')}`);
        }
    }
    expect(silent).toEqual([]);
});
