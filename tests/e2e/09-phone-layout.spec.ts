import { expect, type Browser, type Page } from '@playwright/test';
import { addExpense, createGroup, joinGroup, newPerson, newPhone, signUp, test } from './support';

/*
 * The website on an iPhone's home screen (2026-12-20). Two things distorted it there:
 *
 * - iOS zooms a page in when a text field under 16 px is tapped, and leaves it zoomed. SplitIT
 *   changes pages without loading them anew, so the zoom stayed for every page after it.
 * - iOS shrinks a page to fit whatever sticks out past the screen's edge, hidden or not.
 *
 * Neither shows on an Android phone or a laptop, so this measures for both: every page, on the
 * narrowest iPhone and a common one, with long names and large amounts.
 */

const LONG_NAME = 'Krishnamoorthy Venkatasubramanian';
const LONG_GROUP = 'Andaman and Nicobar Islands Reunion 2026';
const LONG_TITLE = 'Houseboat, dinner and the ferry back to Port Blair';

const PHONES = [
    { name: 'iPhone SE', width: 320, height: 568 },
    { name: 'iPhone 15', width: 393, height: 852 },
];

/**
 * What sticks out past either edge of the screen, which text fields would make iOS zoom, which
 * words run out of their own box (under whatever is beside them), which amounts or buttons are
 * cut off, and whether the title at the top runs under a button.
 */
async function faults(page: Page) {
    return page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const label = (el: Element) => {
            const name = el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || '';
            return `<${el.tagName.toLowerCase()} class="${String(el.getAttribute('class') ?? '').slice(0, 60)}"> ${name}`;
        };
        // Faded out still counts: it takes its place, and iOS makes room for it.
        const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true });
        /** Whether something other than the page itself cuts this off before the screen's edge. */
        const cutOff = (el: Element) => {
            let position = getComputedStyle(el).position;
            for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
                const style = getComputedStyle(up);
                const holds = position === 'fixed'
                    ? style.transform !== 'none' || style.filter !== 'none' || style.willChange.includes('transform')
                    : position !== 'absolute' || style.position !== 'static' || style.transform !== 'none';
                if (!holds) continue;
                const box = up.getBoundingClientRect();
                if (style.overflowX !== 'visible' && box.right <= wide + 1 && box.left >= -1) return true;
                position = style.position;
            }
            return false;
        };
        const out: string[] = [];
        for (const el of document.body.querySelectorAll('*')) {
            const box = el.getBoundingClientRect();
            if (box.width === 0 || box.height === 0 || (box.right <= wide + 1 && box.left >= -1)) continue;
            if (!shown(el) || cutOff(el)) continue;
            out.push(`${Math.round(box.left)} to ${Math.round(box.right)} of ${wide}: ${label(el)}`);
        }
        const zooming = [...document.querySelectorAll('input, select, textarea')]
            .filter((el) => !/^(checkbox|radio|range|file|hidden|color)$/.test(el.getAttribute('type') ?? '') && shown(el))
            .filter((el) => Number.parseFloat(getComputedStyle(el).fontSize) < 16)
            .map((el) => `${getComputedStyle(el).fontSize}: ${label(el)} ${el.getAttribute('placeholder') ?? ''}`);
        const spilling: string[] = [];
        const range = document.createRange();
        for (const el of document.body.querySelectorAll('*')) {
            const words = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
            if (words.length === 0 || el.closest('svg, [aria-hidden="true"], .sr-only, .visually-hidden') || !shown(el)) continue;
            const style = getComputedStyle(el);
            if (style.display === 'inline' || style.display === 'contents' || style.overflowX !== 'visible') continue;
            const box = el.getBoundingClientRect();
            if (box.width < 4) continue;
            for (const node of words) {
                range.selectNodeContents(node);
                const text = range.getBoundingClientRect();
                if (text.right > box.right + 3 || text.left < box.left - 3) spilling.push(`${Math.round(text.width)} px of words in ${Math.round(box.width)}: ${label(el)}`);
            }
        }
        const clipped: string[] = [];
        for (const el of document.body.querySelectorAll('*')) {
            const node = [...el.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());
            if (!node || el.closest('svg, [aria-hidden="true"], .sr-only, .visually-hidden') || !shown(el)) continue;
            // Words may end in "…"; an amount may not, so that far must be in view.
            const amount = /^.*₹[\d,.]+/.exec(node.textContent ?? '');
            range.selectNodeContents(amount ? node : el);
            if (amount) range.setEnd(node, amount[0].length);
            const text = range.getBoundingClientRect();
            for (let up: Element | null = el; up && up !== document.body; up = up.parentElement) {
                const style = getComputedStyle(up);
                if (/auto|scroll/.test(style.overflowX)) break; // a row to swipe
                if (style.overflowX === 'visible') continue;
                const box = up.getBoundingClientRect();
                const over = text.right > box.right + 1.5 || text.left < box.left - 1.5;
                if (over && box.height > 4 && (style.textOverflow !== 'ellipsis' || amount)) clipped.push(label(el));
                if (over) break;
            }
        }
        const title = document.querySelector('header [class$="headerTitle"]')?.getBoundingClientRect();
        const under = title && title.width > 0
            ? [...document.querySelectorAll('header button')].filter((el) => {
                const box = el.getBoundingClientRect();
                return shown(el) && !el.closest('[role="dialog"]') && box.width > 0 && box.right > title.left + 1 && box.left < title.right - 1 && box.bottom > title.top && box.top < title.bottom;
            }).map((el) => `the title is under ${label(el)}`)
            : [];
        const cut = [...document.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')]
            .filter((el) => shown(el) && el.scrollWidth > el.clientWidth + 1)
            .map((el) => `${el.value || el.placeholder}: ${label(el)}`);
        return { stickingOut: out.slice(0, 8), zooming, spilling: spilling.slice(0, 8), cut: [...cut, ...clipped.slice(0, 8), ...under] };
    });
}

/** Waits until nothing on the page has moved for a moment (or it never stops: coins that float). */
async function settled(page: Page) {
    await page.evaluate(async () => {
        const places = () => [...document.body.querySelectorAll('button, a, input, h1, h2, h3, p, span')]
            .map((el) => { const box = el.getBoundingClientRect(); return `${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)}`; }).join(' ');
        const until = performance.now() + 1_500;
        let before = places();
        for (let still = 0; still < 3 && performance.now() < until;) {
            await new Promise((done) => setTimeout(done, 60));
            const now = places();
            still = now === before ? still + 1 : 0;
            before = now;
        }
    });
}

/** SplitIT lets a person make 120 requests a minute (D-045). Nobody taps as fast as this test. */
const REQUESTS_A_MINUTE = 80;

/** Opens pages no faster than the limit allows, measures them, and collects what's wrong. */
function measure(page: Page) {
    const problems: string[] = [];
    const asked: number[] = [];
    page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api/')) asked.push(Date.now());
    });
    // A refused page shows an error instead of itself: measuring that proves nothing.
    page.on('response', (response) => {
        if (response.status() === 429) problems.push(`refused, too many requests: ${new URL(response.url()).pathname}`);
    });
    const inTheLastMinute = () => asked.filter((at) => at > Date.now() - 60_000).length;

    return {
        problems,
        async open(path: string) {
            await expect.poll(inTheLastMinute, { timeout: 65_000, intervals: [250] }).toBeLessThan(REQUESTS_A_MINUTE);
            await page.goto(path);
            await page.waitForLoadState('networkidle');
        },
        async check(where: string) {
            for (const phone of PHONES) {
                await page.setViewportSize(phone);
                await settled(page);
                const found = await faults(page);
                for (const line of found.stickingOut) problems.push(`${where}, ${phone.name}, sticks out: ${line}`);
                for (const line of found.zooming) problems.push(`${where}, ${phone.name}, zooms: ${line}`);
                for (const line of found.spilling) problems.push(`${where}, ${phone.name}, spills: ${line}`);
                for (const line of found.cut) problems.push(`${where}, ${phone.name}, cut off: ${line}`);
            }
        },
    };
}

/** Two people with long names, in a group with a long name, who have spent nearly ten lakh. */
async function longNamesAndLargeAmounts(browser: Browser) {
    const page = await newPhone(browser);
    const balaPhone = await newPhone(browser);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const measured = measure(page);
    await signUp(page, { ...newPerson('Asha'), name: LONG_NAME });
    await signUp(balaPhone, { ...newPerson('Bala'), name: `Bala${'subramaniam'.repeat(2)} Iyer` });
    const group = await createGroup(page, LONG_GROUP);
    await joinGroup(balaPhone, group);
    await addExpense(page, group.id, { title: LONG_TITLE, rupees: 987654.32 });
    await addExpense(page, group.id, { title: 'Auto', rupees: 45 });
    return { page, group, ...measured };
}

// A field or button that never comes fails soon, not when the test's own time is up.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });
test.describe.configure({ timeout: 300_000 });

test('every page fits an iPhone, and no field makes it zoom', async ({ browser }) => {
    const { page, group, problems, open, check } = await longNamesAndLargeAmounts(browser);
    for (const path of [
        '/dashboard', '/groups', `/groups/${group.id}`, `/groups/${group.id}/journey`, `/groups/${group.id}/recap`, `/groups/${group.id}/receipts`,
        '/transactions', '/transactions/scan', '/transactions/receipts', '/settlements', '/contacts', '/analytics', '/habits', '/history',
        '/personal', '/recurring', '/settings', '/privacy', '/terms', '/contact', '/delete-account',
    ]) {
        await open(path);
        await check(path);
        for (const tab of await page.getByRole('tab').all()) {
            const name = (await tab.textContent())?.trim() ?? '';
            await tab.click();
            await check(`${path} (${name})`);
        }
    }
    expect(problems).toEqual([]);
});

test('every sheet fits an iPhone, and so does adding a large expense', async ({ browser }) => {
    const { page, group, problems, open, check } = await longNamesAndLargeAmounts(browser);
    const groupPage = `/groups/${group.id}`;
    const composer = `/transactions/new?groupId=${group.id}`;
    // Where each sheet is, and what opens it.
    const sheets: [path: string, opener: RegExp][] = [
        ['/groups', /^New group$/], ['/groups', /^Join/],
        [groupPage, /^Invite people$/], [groupPage, /^Delete group$/],
        ['/contacts', /^Add a contact$/],
        ['/transactions', new RegExp(LONG_TITLE)],
        ['/settings', /^Edit profile$/], ['/settings', /^Sign out of all devices/], ['/settings', /^Delete account/],
        [composer, /^Change group$/], [composer, /^Category/], [composer, /^Paid by/],
        ['/dashboard', /^Notifications/], ['/dashboard', /^Appearance/], ['/dashboard', /^Ask SplitIT AI$/],
    ];
    for (const [path, opener] of sheets) {
        await open(path);
        await page.getByRole('button', { name: opener }).first().click();
        await check(`${path}, ${opener.source}`);
    }

    await open(composer);
    await page.getByLabel('Amount in rupees').fill('987654.32');
    await page.getByLabel('Expense title').fill(LONG_TITLE);
    await page.getByLabel(/^Your amount/).fill('987600.32');
    await check('/transactions/new, with a typed amount');
    await page.getByRole('button', { name: /^More:/ }).click();
    await check('/transactions/new, more options');
    expect(problems).toEqual([]);
});

test('the pages before signing in fit an iPhone', async ({ browser }) => {
    const page = await newPhone(browser);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { problems, open, check } = measure(page);
    for (const path of ['/', '/login', '/register', '/forgot-password']) {
        await open(path);
        await check(path);
    }
    expect(problems).toEqual([]);
});
