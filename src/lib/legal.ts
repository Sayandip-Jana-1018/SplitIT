/**
 * Who runs SplitIT, how to reach them and where its public pages are: for those pages
 * (src/app/(legal)), the sign-in pages, settings, and the phone app, which opens them in a browser.
 */
export const OWNER_NAME = 'Sayandip Jana';
export const CONTACT_EMAIL = 'sayandip.jana24@gmail.com';

/** The longest a question or complaint waits for an answer. India's rules allow at most 90 days. */
export const REPLY_WITHIN = '30 days';

/** When the words of the privacy or terms page last changed in a way that matters. */
export const LEGAL_UPDATED = '22 December 2026';

/** The least age to use SplitIT: India's rules ask a parent's consent below it, and Google's AI terms don't allow it at all. */
export const MIN_AGE = 18;

export const LEGAL_PAGES = [
    { href: '/privacy', label: 'Privacy' },
    { href: '/terms', label: 'Terms' },
    { href: '/contact', label: 'Contact' },
    { href: '/delete-account', label: 'Delete account' },
] as const;

export type LegalPath = (typeof LEGAL_PAGES)[number]['href'];
