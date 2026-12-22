import { test as base, expect, type Browser, type Page } from '@playwright/test';

/*
 * What every flow does the way a person does it (D-107): opening the app on a
 * phone, signing up, signing in, making a group and adding an expense. Only
 * the page is used, never the API behind it, so a broken screen fails here.
 */

/** What the Content Security Policy refused, or would have, on any of the test's phones (D-108). */
const cspViolations: string[] = [];

/** What the test's pages told the site had gone wrong in them (src/lib/errorReports/browser.ts). */
const pageErrors: string[] = [];

/**
 * The flows' `test`: each also fails if the browser reported a Content Security
 * Policy violation on any page it opened, which is what proves the enforced
 * policy blocks nothing the app itself needs (D-108), or if a page sent an
 * error report, even when the flow got through.
 */
export const test = base.extend<{ nothingWentWrong: void }>({
    nothingWentWrong: [async ({ browserName }, use) => {
        expect(browserName).toBe('chromium');
        cspViolations.length = 0;
        pageErrors.length = 0;
        await use();
        expect(cspViolations, 'what the Content Security Policy refused').toEqual([]);
        expect(pageErrors, 'what the pages reported as errors').toEqual([]);
    }, { auto: true }],
});

export interface Person {
    name: string;
    email: string;
    password: string;
}

const RUN = Date.now().toString(36);
let made = 0;

/**
 * Someone new for this run. The address is unique to the run, on the `.test`
 * domain, which never receives mail, and the database is the run's own.
 */
export function newPerson(first: string): Person {
    made += 1;
    return {
        name: `${first} E2E`,
        email: `e2e-${first.toLowerCase()}-${RUN}-${made}@splitx.test`,
        password: `correct horse ${RUN} ${made}`,
    };
}

/**
 * A phone of its own: separate cookies and storage, so two people can use the
 * app side by side. The guided tour a first visit shows is marked as seen, as
 * it would be after its first dismissal.
 */
export async function newPhone(browser: Browser): Promise<Page> {
    const context = await browser.newContext();
    await context.addInitScript(() => {
        try {
            globalThis.localStorage.setItem('SplitX-tour-v2', 'true');
        } catch {
            // Storage blocked: the tour shows, and the flows dismiss nothing.
        }
        // The browser's own record of each refusal, said where the test can hear it.
        document.addEventListener('securitypolicyviolation', (event) => {
            console.error(`CSP violation (${event.disposition}): ${event.effectiveDirective} refused ${event.blockedURI || 'inline'} on ${location.pathname}`);
        });
    });
    context.on('console', (message) => {
        if (message.text().startsWith('CSP violation (')) cspViolations.push(message.text());
    });
    context.on('request', (request) => {
        if (request.url().endsWith('/api/error-report')) pageErrors.push(request.postData() ?? 'an empty report');
    });
    return context.newPage();
}

/** Fills in the sign-up form the page is on, and sends it. */
export async function fillSignUp(page: Page, person: Person) {
    await page.getByLabel('Full name').fill(person.name);
    await page.getByLabel('Email').fill(person.email);
    await page.getByLabel('Password', { exact: true }).fill(person.password);
    await page.getByRole('button', { name: 'Create account' }).click();
}

/** Signs up through /register and waits for the dashboard, signed in. */
export async function signUp(page: Page, person: Person) {
    await page.goto('/register');
    await fillSignUp(page, person);
    await expect(page).toHaveURL(/\/dashboard$/);
}

/**
 * Signs in through /login, and waits for where it leads. With `lands` given,
 * the page is already the sign-in form a redirect opened, callbackUrl and all.
 */
export async function signIn(page: Page, person: Person, lands?: RegExp) {
    if (!lands) await page.goto('/login');
    await page.getByLabel('Email').fill(person.email);
    await page.getByLabel('Password', { exact: true }).fill(person.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(lands ?? /\/dashboard$/);
}

export interface Group {
    id: string;
    inviteLink: string;
}

/** An invite link as it's shown: its code, and who sent it (src/lib/joinLink.ts). */
const INVITE_LINK = /\/join\/[\w-]+\?by=[\w-]+$/;

/** The invite link on the page, as someone would copy it. */
export async function shownInviteLink(page: Page): Promise<string> {
    const link = (await page.getByText(INVITE_LINK).first().textContent({ timeout: 15_000 }))?.trim() ?? '';
    expect(link).toMatch(INVITE_LINK);
    return link;
}

/** A link's own path, with who sent it: the part after the site's address. */
export function pathOf(link: string): string {
    const { pathname, search } = new URL(link);
    return pathname + search;
}

/** Makes a group from /groups, keeps its invite link, and opens it. */
export async function createGroup(page: Page, name: string): Promise<Group> {
    await page.goto('/groups');
    await page.getByRole('button', { name: 'New group' }).click();
    await page.getByLabel('Group name').fill(name);
    await page.getByRole('button', { name: 'Create group' }).click();
    await expect(page.getByText(`${name} is ready`)).toBeVisible();
    const inviteLink = await shownInviteLink(page);
    await page.getByRole('button', { name: 'Open group' }).click();
    await expect(page).toHaveURL(/\/groups\/[\w-]+$/);
    return { id: new URL(page.url()).pathname.split('/').pop() ?? '', inviteLink };
}

/** Opens someone's invite link and joins the group, then waits for its page. */
export async function joinGroup(page: Page, group: Group) {
    await page.goto(pathOf(group.inviteLink));
    await page.getByRole('button', { name: 'Join group' }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${group.id}$`));
}

/**
 * Two people in one group, each on a phone: the first made it and paid what
 * follows; the second joined from its link.
 */
export async function twoInAGroup(browser: Browser, groupName: string) {
    const asha = newPerson('Asha');
    const bala = newPerson('Bala');
    const ashaPhone = await newPhone(browser);
    const balaPhone = await newPhone(browser);
    await signUp(ashaPhone, asha);
    await signUp(balaPhone, bala);
    const group = await createGroup(ashaPhone, groupName);
    await joinGroup(balaPhone, group);
    return { asha, bala, ashaPhone, balaPhone, group };
}

/**
 * One person's row in a group's member list, which shows what they owe or get
 * back ("−₹450 owes"). The signed-in person's own row carries "(you)".
 */
export async function memberRow(page: Page, groupId: string, name: string) {
    await page.goto(`/groups/${groupId}`);
    await page.getByRole('tab', { name: 'Members' }).click();
    const title = page.getByText(new RegExp(`^${name}( \\(you\\))?$`));
    return page.locator('div').filter({ has: title }).filter({ hasText: /owes|gets back|settled/ }).last();
}

/**
 * A person's amount field in the composer's "Who's in" list: "Your amount" for
 * whoever is signed in, "Bala’s amount" for anyone else (by first name).
 */
export async function amountField(page: Page, name: string) {
    await expect(page.getByRole('button', { name: /^In the split:/ }).first()).toBeVisible();
    const theirs = page.getByLabel(new RegExp(`^${name.split(' ')[0]}’s amount`));
    return (await theirs.count()) > 0 ? theirs : page.getByLabel(/^Your amount/);
}

/**
 * Adds an expense from the composer, paid by whoever is signed in. `custom`
 * types each named person's share in rupees, and `remainder` is what the
 * composer must then work out for the others, shown in their empty fields.
 * Without `custom` the split is equal.
 */
export async function addExpense(
    page: Page,
    groupId: string,
    expense: { title: string; rupees: number; custom?: Record<string, number>; remainder?: Record<string, number> },
) {
    await page.goto(`/transactions/new?groupId=${groupId}`);
    await page.getByLabel('Amount in rupees').fill(String(expense.rupees));
    await page.getByLabel('Expense title').fill(expense.title);
    for (const [name, rupees] of Object.entries(expense.custom ?? {})) {
        await (await amountField(page, name)).fill(String(rupees));
    }
    for (const [name, rupees] of Object.entries(expense.remainder ?? {})) {
        const field = await amountField(page, name);
        await expect(field).toHaveValue('');
        await expect(field).toHaveAttribute('placeholder', String(rupees));
    }
    await page.getByRole('button', { name: /^Add ₹/ }).click();
    await expect(page).toHaveURL(/\/transactions$/);
}
