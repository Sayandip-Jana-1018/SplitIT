import { expect } from '@playwright/test';
import { createGroup, fillSignUp, newPerson, newPhone, signIn, signUp, test } from './support';

/*
 * When things go wrong (docs/mobile/ROADMAP.md, Phase 8 step 6): a connection
 * lost halfway, one that never answers, a Wi-Fi's own sign-in page in place of
 * SplitIT, and a session ended from somewhere else. The website must say what
 * happened, never show "nothing here" for what it couldn't read, and never
 * save the same thing twice.
 */

test('an expense and a message whose answers got lost are saved once, however often they are sent', async ({ browser }) => {
    const page = await newPhone(browser);
    await signUp(page, newPerson('Asha'));
    const group = await createGroup(page, 'Lost answers');

    // Each reaches the server, and its first answer never gets back.
    const lost = new Set<string>();
    await page.route(/\/api\/(transactions|groups\/[\w-]+\/messages)$/, async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== 'POST' || lost.has(path)) return route.continue();
        lost.add(path);
        await route.fetch();
        return route.abort('connectionreset');
    });

    await page.goto(`/transactions/new?groupId=${group.id}`);
    await page.getByLabel('Amount in rupees').fill('300');
    await page.getByLabel('Expense title').fill('Lunch');
    await page.getByRole('button', { name: /^Add ₹/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t reach SplitIT' })).toBeVisible();
    await page.getByRole('button', { name: /^Add ₹/ }).click();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.getByText(/^1 expense\b/)).toBeVisible();

    await page.goto(`/groups/${group.id}`);
    await page.getByRole('tab', { name: 'Chat' }).click();
    await page.getByLabel('Message', { exact: true }).fill('Reached the villa');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t reach SplitIT' })).toBeVisible();
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Reached the villa');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('');
    await expect(page.getByText('Reached the villa')).toHaveCount(1);
});

test('what couldn’t be read is never shown as nothing there', async ({ browser }) => {
    const page = await newPhone(browser);
    await signUp(page, newPerson('Asha'));
    const group = await createGroup(page, 'Café');

    // A café's Wi-Fi answers everything with its own page, and calls it a success.
    await page.route('**/api/{groups,settlements,transactions}{,?**,/**}', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Sign in to Café Wi-Fi</h1>' }));
    for (const path of ['/groups', `/groups/${group.id}`, '/settlements', '/transactions', '/transactions/new']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { name: 'Out of network' })).toBeVisible();
        await expect(page.getByText(/No groups yet|Group not found|Nothing to settle|No expenses yet|Create a group first/)).toHaveCount(0);
    }

    // On a working network again, the same page carries on.
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByLabel('Amount in rupees')).toBeVisible();
});

test('a page stops waiting for an answer that never comes', async ({ browser }) => {
    const page = await newPhone(browser);
    await signUp(page, newPerson('Asha'));
    await page.route('**/api/groups', () => undefined);
    await page.clock.install();
    await page.goto('/groups');
    await page.clock.runFor(21_000);
    await expect(page.getByRole('heading', { name: 'Taking too long' })).toBeVisible();
});

test('a session ended from another phone leads to sign-in, and back to the same page', async ({ browser }) => {
    const asha = newPerson('Asha');
    const page = await newPhone(browser);
    await signUp(page, asha);
    const group = await createGroup(page, 'Two phones');

    const other = await newPhone(browser);
    await signIn(other, asha);
    await other.goto('/settings');
    await other.getByRole('button', { name: /^Sign out of all devices/ }).click();
    await other.getByRole('dialog').getByRole('button', { name: 'Sign out all' }).click();
    await expect(other).toHaveURL(/\/login/);

    await page.goto(`/groups/${group.id}`);
    await expect(page).toHaveURL(new RegExp(`/login\\?callbackUrl=%2Fgroups%2F${group.id}$`));
    await signIn(page, asha, new RegExp(`/groups/${group.id}$`));
    await expect(page.getByRole('heading', { name: 'Two phones' })).toBeVisible();
});

test('signing in, up and out say so when SplitIT can’t be reached', async ({ browser }) => {
    const asha = newPerson('Asha');
    const page = await newPhone(browser);
    await signUp(page, asha);

    // Out: the session is still open, so no sign-in page to hand the phone over with.
    await page.goto('/settings');
    await expect(page.getByText(asha.email)).toBeVisible();
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'You’re still signed in' })).toBeVisible();
    await expect(page).toHaveURL(/\/settings$/);

    // In: a lost connection is not a wrong password.
    const fresh = await newPhone(browser);
    await fresh.goto('/login');
    await fresh.route('**/api/auth/**', (route) => route.abort('internetdisconnected'));
    await fresh.getByLabel('Email').fill(asha.email);
    await fresh.getByLabel('Password', { exact: true }).fill(asha.password);
    await fresh.getByRole('button', { name: 'Sign in' }).click();
    await expect(fresh.getByText('Couldn’t reach SplitIT')).toBeVisible();
    await expect(fresh).toHaveURL(/\/login$/);

    await fresh.goto('/register');
    await fresh.route('**/api/register', (route) => route.abort('internetdisconnected'));
    await fillSignUp(fresh, newPerson('Bala'));
    await expect(fresh.getByText('Couldn’t reach SplitIT')).toBeVisible();
});

test('a page does without a part that couldn’t be downloaded, and offline keeps its offline page', async ({ browser }) => {
    const page = await newPhone(browser);
    await signUp(page, newPerson('Asha'));
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? 'none'), { timeout: 30_000 }).toBe('activated');

    // Every script but the page's own: the bell, search and the assistant come later, by themselves.
    const html = await (await page.request.get('/groups')).text();
    const own = new Set(html.match(/\/_next\/static\/chunks\/[\w.~-]+\.js/g));
    expect(own.size).toBeGreaterThan(5);
    await page.route('**/_next/static/chunks/*.js', (route) => (own.has(new URL(route.request().url()).pathname) ? route.continue() : route.abort('internetdisconnected')));
    await page.goto('/groups');
    await expect(page.getByRole('button', { name: 'New group' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Ask SplitIT AI' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'didn’t load' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New group' }).first()).toBeVisible();

    await page.context().setOffline(true);
    await page.goto('/groups').catch(() => undefined);
    await expect(page.getByRole('heading', { name: /offline/i })).toBeVisible();
});
