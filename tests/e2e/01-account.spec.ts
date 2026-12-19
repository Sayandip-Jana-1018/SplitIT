import { expect } from '@playwright/test';
import { newPerson, newPhone, signIn, signUp, test } from './support';

/*
 * Flow 1: an account. With no email sender configured, as on production today,
 * an account opens at once (lib/emailVerification.ts): sign up, then in.
 */

test('a new person signs up, signs out, and signs in again', async ({ browser }) => {
    const asha = newPerson('Asha');
    const page = await newPhone(browser);

    await signUp(page, asha);

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, asha);
});

test('a wrong password is refused, in words that don\'t say whether the address has an account', async ({ browser }) => {
    const bala = newPerson('Bala');
    const page = await newPhone(browser);
    await signUp(page, bala);
    await page.context().clearCookies();

    const refusal = 'That email and password don’t match. Try again, or reset your password.';
    await page.goto('/login');
    await page.getByLabel('Email').fill(bala.email);
    await page.getByLabel('Password', { exact: true }).fill(bala.password + ' but wrong');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(refusal)).toBeVisible();

    await page.getByLabel('Email').fill(newPerson('Nobody').email);
    await page.getByLabel('Password', { exact: true }).fill(bala.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(refusal)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
});

test('a page that needs an account sends a visitor to sign in, and back again after', async ({ browser }) => {
    const chitra = newPerson('Chitra');
    const page = await newPhone(browser);
    await signUp(page, chitra);
    await page.context().clearCookies();

    await page.goto('/settlements');
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fsettlements/);
    await signIn(page, chitra, /\/settlements$/);
});

test('anyone can read what SplitIT keeps and how to leave, before having an account', async ({ browser }) => {
    const page = await newPhone(browser);
    await page.goto('/register');
    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(page.getByRole('heading', { name: 'Your privacy', level: 1 })).toBeVisible();

    const others = page.getByRole('navigation', { name: 'About SplitIT' });
    await others.getByRole('link', { name: 'Terms' }).click();
    await expect(page.getByRole('heading', { name: 'Terms of use', level: 1 })).toBeVisible();
    await others.getByRole('link', { name: 'Contact' }).click();
    await expect(page.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:/);
    await others.getByRole('link', { name: 'Delete account' }).click();
    await expect(page.getByRole('heading', { name: 'What is erased' })).toBeVisible();

    // Its button leads to settings, by way of signing in.
    await page.getByRole('link', { name: 'Open settings' }).click();
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fsettings/);
});
