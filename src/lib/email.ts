import nodemailer, { type Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { siteUrl } from '@/lib/siteUrl';
import { withTimeout } from '@/lib/withTimeout';

/**
 * How SplitIT sends email: password resets and address verification.
 *
 * - **SMTP** — `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` (and `SMTP_PORT`,
 *   465 by default). With a Gmail account and an app password this reaches
 *   any address without owning a domain. The sender is `SMTP_USER`: Gmail
 *   rewrites any other From address.
 * - **Resend** — `RESEND_API_KEY` with `EMAIL_FROM` on a domain verified in
 *   Resend. Resend's shared `onboarding@resend.dev` delivers only to the Resend
 *   account's owner, so it is never used: it made reset emails look sent while
 *   reaching nobody else.
 *
 * With neither, `emailTransport()` is null and `sendEmail` throws
 * EmailNotConfigured; the routes that email say so instead of pretending.
 */

export type EmailTransport = 'smtp' | 'resend';

export class EmailNotConfigured extends Error {
    constructor() {
        super('No email sender is configured: set SMTP_HOST, SMTP_USER and SMTP_PASSWORD, or RESEND_API_KEY with EMAIL_FROM on a verified domain');
    }
}

export function emailTransport(): EmailTransport | null {
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD) return 'smtp';
    const from = process.env.EMAIL_FROM;
    if (process.env.RESEND_API_KEY && from && !from.includes('@resend.dev')) return 'resend';
    return null;
}

const globalForMail = globalThis as typeof globalThis & { __splititSmtp?: Transporter };

function smtpTransport() {
    const port = Number(process.env.SMTP_PORT) || 465;
    globalForMail.__splititSmtp ??= nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        // 465 is encrypted from the first byte; any other port (587) must turn
        // encrypted with STARTTLS before the password is sent, or not send it.
        secure: port === 465,
        requireTLS: port !== 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
        // A request waits on this; a mail server that doesn't answer must not hold it.
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
    });
    return globalForMail.__splititSmtp;
}

export interface OutgoingEmail {
    to: string;
    subject: string;
    html: string;
    text: string;
}

/**
 * Top-level domains reserved so that they never resolve (RFC 2606, RFC 6761).
 * Mail to them can only bounce, back to SplitIT's own sender: the cluster's
 * verifier signs up a `…@example.invalid` account on every AWS day.
 */
const RESERVED_TLD = /\.(?:invalid|test|example|localhost)$/i;

/** False for an address no mail server can receive for. */
export function deliverable(address: string): boolean {
    const domain = address.slice(address.lastIndexOf('@') + 1).trim();
    return !RESERVED_TLD.test(domain);
}

export async function sendEmail(mail: OutgoingEmail) {
    if (!deliverable(mail.to)) return;
    const transport = emailTransport();
    if (transport === 'smtp') {
        await smtpTransport().sendMail({
            from: process.env.EMAIL_FROM || `SplitIT <${process.env.SMTP_USER}>`,
            ...mail,
        });
        return;
    }
    if (transport === 'resend') {
        const { error } = await withTimeout(new Resend(process.env.RESEND_API_KEY).emails.send({
            from: process.env.EMAIL_FROM as string,
            ...mail,
        }), 20_000);
        if (error) throw new Error(`Resend refused the email: ${error.message}`);
        return;
    }
    throw new EmailNotConfigured();
}

/** The site's own address, for links in emails (lib/siteUrl.ts); there is no request to fall back on. */
function appUrl() {
    const url = siteUrl();
    if (!url) throw new Error('NEXTAUTH_URL is not set, so emails cannot link back to the site');
    return url;
}

/**
 * The words of an HTML fragment, for an email's plain-text copy: everything from
 * a "<" to the next ">" is left out, one character at a time. No "<" survives,
 * so the pieces one pass of a tag pattern leaves behind ("<scr<b>ipt>") can't
 * come together into a tag.
 */
export function stripTags(html: string) {
    let text = '';
    let inTag = false;
    for (const char of html) {
        if (char === '<') inTag = true;
        else if (inTag) inTag = char !== '>';
        else text += char;
    }
    return text;
}

/*
 * How every SplitIT email looks: a glass card on a dark page lit with indigo,
 * violet and blue, the same analogous blend as the site.
 *
 * Mail apps are not browsers, so:
 * - Everything is tables and inline styles. Gmail drops <body> styles (that
 *   left the old emails on a white page with white text), so the page colour
 *   sits on the outer table, as both `bgcolor` and a style.
 * - Every gradient sits on top of a plain colour, for apps that draw none.
 * - Text sits only on plain colours, never on a gradient. Gmail on iPhone in
 *   dark mode recolours text and plain colours but not gradients: white text
 *   on a gradient would turn dark on dark. On a plain colour both change
 *   together and stay readable.
 */
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'SF Mono',SFMono-Regular,ui-monospace,Menlo,Consolas,'Liberation Mono',monospace";
const PAGE = '#07071a';
const CARD = '#121231';
/** Glowing light on the page behind the card. */
const AURORA = [
    'radial-gradient(circle at 10% 6%,rgba(99,102,241,0.6) 0%,rgba(99,102,241,0) 42%)',
    'radial-gradient(circle at 94% 32%,rgba(139,92,246,0.5) 0%,rgba(139,92,246,0) 40%)',
    'radial-gradient(circle at 36% 100%,rgba(59,130,246,0.34) 0%,rgba(59,130,246,0) 46%)',
    'linear-gradient(180deg,#0d0d28 0%,#07071a 100%)',
].join(',');
/** The card's rim: lit from the top-left, a violet glint at the bottom-right, the way light catches glass. */
const RIM = 'linear-gradient(160deg,rgba(255,255,255,0.5) 0%,rgba(255,255,255,0.1) 30%,rgba(255,255,255,0.05) 62%,rgba(167,139,250,0.55) 100%)';
const ACCENT = 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)';

interface Frame {
    /** The line an inbox shows under the subject. */
    preview: string;
    icon: string;
    title: string;
    body: string;
    /** The code or the button, as HTML. */
    hero: string;
    /** How long it works, on a small glass chip under the hero. */
    note?: string;
    footnote: string;
}

function frame(f: Frame): string {
    const year = new Date().getFullYear();
    const note = f.note
        ? `<tr><td align="center" style="padding:18px 0 0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                    <td bgcolor="#1b1b42" style="background-color:#1b1b42;border:1px solid #2e2e62;border-radius:999px;padding:7px 14px;font-family:${FONT};font-size:12.5px;line-height:16px;color:#c3c5ea;white-space:nowrap;"><span style="color:#a78bfa;">&#9679;</span>&nbsp; ${f.note}</td>
                </tr></table>
            </td></tr>`
        : '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title>${stripTags(f.title)}</title>
    <style>
        @media (max-width: 480px) {
            .sx-page { padding: 28px 12px !important; }
            .sx-card { padding: 30px 22px 26px !important; }
            .sx-title { font-size: 22px !important; }
            .sx-code { font-size: 32px !important; letter-spacing: 9px !important; padding-left: 9px !important; }
        }
    </style>
</head>
<body style="margin:0;padding:0;background-color:${PAGE};-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${PAGE};">${f.preview}${'&#8199;&#847;'.repeat(60)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background-color:${PAGE};background-image:${AURORA};">
        <tr><td align="center" class="sx-page" style="padding:56px 16px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;">
                <tr><td bgcolor="#2c2c5a" style="background-color:#2c2c5a;background-image:${RIM};border-radius:30px;padding:1px;box-shadow:0 30px 80px rgba(3,3,20,0.6);">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr><td class="sx-card" bgcolor="${CARD}" align="center" style="background-color:${CARD};border-radius:29px;padding:36px 36px 30px;font-family:${FONT};text-align:center;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                <tr><td align="center">
                                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                                        <td width="30" height="30" align="center" valign="middle" bgcolor="#7066f3" style="width:30px;height:30px;background-color:#7066f3;background-image:${ACCENT};border-radius:9px;font-family:${FONT};font-size:16px;line-height:30px;font-weight:800;color:#ffffff;">S</td>
                                        <td style="padding-left:10px;font-family:${FONT};font-size:17px;line-height:30px;font-weight:700;letter-spacing:-0.2px;color:#ffffff;">SplitIT</td>
                                    </tr></table>
                                </td></tr>
                                <tr><td align="center" style="padding:30px 0 18px;">
                                    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                                        <td width="62" height="62" align="center" valign="middle" bgcolor="#1c1c46" style="width:62px;height:62px;background-color:#1c1c46;border:1px solid #33336c;border-radius:31px;font-size:28px;line-height:62px;">${f.icon}</td>
                                    </tr></table>
                                </td></tr>
                                <tr><td align="center" class="sx-title" style="font-family:${FONT};font-size:25px;line-height:1.25;font-weight:700;letter-spacing:-0.4px;color:#ffffff;padding:0 0 10px;">${f.title}</td></tr>
                                <tr><td align="center" style="font-family:${FONT};font-size:15px;line-height:1.6;color:#aeb0d6;padding:0 0 26px;">${f.body}</td></tr>
                                <tr><td align="center">${f.hero}</td></tr>
                                ${note}
                                <tr><td style="padding:28px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="1" bgcolor="#25254f" style="height:1px;background-color:#25254f;font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr>
                                <tr><td align="center" style="font-family:${FONT};font-size:12.5px;line-height:1.6;color:#8487b0;padding:18px 0 0;">${f.footnote}</td></tr>
                            </table>
                        </td></tr>
                    </table>
                </td></tr>
                <tr><td align="center" style="font-family:${FONT};font-size:12px;line-height:1.6;color:#6e72a0;padding:24px 0 0;">&copy; ${year} SplitIT &middot; Expense splitting made easy</td></tr>
            </table>
        </td></tr>
    </table>
</body>
</html>`;
}

/** One layout for every SplitIT email with a link: a heading, a sentence, a button, and a plain-text copy. */
function layout(params: { icon: string; title: string; body: string; note?: string; button: string; url: string; footnote: string }) {
    const hero = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="#6d5ef6" style="background-color:#6d5ef6;background-image:${ACCENT};border-radius:14px;box-shadow:0 12px 32px rgba(99,102,241,0.45);">
            <a href="${params.url.replaceAll('&', '&amp;')}" style="display:inline-block;padding:15px 38px;font-family:${FONT};font-size:15px;line-height:18px;font-weight:700;letter-spacing:0.2px;color:#ffffff;text-decoration:none;border-radius:14px;">${params.button}</a>
        </td>
    </tr></table>`;
    const html = frame({ preview: stripTags(params.body), icon: params.icon, title: params.title, body: params.body, hero, note: params.note, footnote: params.footnote });
    const note = params.note ? `${params.note}.\n\n` : '';
    const text = `${stripTags(params.title)}\n\n${stripTags(params.body)}\n\n${params.button}: ${params.url}\n\n${note}${stripTags(params.footnote.replaceAll('<br>', ' ')).replace(/\s+/g, ' ')}\n`;
    return { html, text };
}

/** A link to choose a new password, valid for one hour. */
export async function sendPasswordResetEmail(email: string, token: string) {
    const url = `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail({
        to: email,
        subject: 'Reset your SplitIT password',
        ...layout({
            icon: '🔒',
            title: 'Reset your password',
            body: 'We received a request to reset your password. Choose a new one with the button below.',
            note: 'The link works for 1 hour',
            button: 'Reset password',
            url,
            footnote: 'If you didn’t ask for this, you can ignore this email.<br>Your password stays the same.',
        }),
    });
}

/**
 * Sent instead of a confirmation when someone signs up with an address that
 * already has an account: the form answers the same either way, and the owner
 * hears about it.
 */
export async function sendAlreadyRegisteredEmail(email: string) {
    const url = `${appUrl()}/login`;
    await sendEmail({
        to: email,
        subject: 'You already have a SplitIT account',
        ...layout({
            icon: '👋',
            title: 'You already have an account',
            body: 'Someone just tried to create a SplitIT account with this address. If it was you, sign in instead, or reset your password from the sign-in page.',
            button: 'Sign in',
            url,
            footnote: 'If it wasn’t you, you can ignore this email.<br>Nothing about your account has changed.',
        }),
    });
}

/**
 * A link that proves this address belongs to the person who signed up, valid for one day. Someone
 * who came by an invite goes on to it from there (lib/returnTo.ts).
 */
export async function sendVerificationEmail(email: string, token: string, invite: string | null = null) {
    const back = invite ? `&callbackUrl=${encodeURIComponent(invite)}` : '';
    const url = `${appUrl()}/verify-email?token=${encodeURIComponent(token)}${back}`;
    await sendEmail({
        to: email,
        subject: 'Confirm your email for SplitIT',
        ...layout({
            icon: '✉️',
            title: 'Confirm your email',
            body: 'Confirm this address to finish setting up your SplitIT account.',
            note: 'The link works for 24 hours',
            button: 'Confirm email',
            url,
            footnote: 'If you didn’t sign up for SplitIT, you can ignore this email.<br>No account will be opened with this address.',
        }),
    });
}

const CODE_WORDING = {
    sign_in: { subject: 'Your SplitIT sign-in code', icon: '🔑', title: 'Your sign-in code', body: 'Type this code in the SplitIT app to sign in.' },
    confirm_sign_up: { subject: 'Confirm your email for SplitIT', icon: '✉️', title: 'Confirm your email', body: 'Type this code in the SplitIT app to finish creating your account.' },
    password_reset: { subject: 'Your SplitIT password reset code', icon: '🔒', title: 'Reset your password', body: 'Type this code in the SplitIT app, then choose a new password.' },
} as const;

/**
 * The code on a glass capsule with a lit rim. One unbroken run of digits,
 * spaced by letter-spacing alone, so a long press copies exactly the code.
 * The left padding matches the spacing the last digit carries on its right,
 * which keeps the digits centred.
 */
function codeCapsule(code: string) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td bgcolor="#8a7ff6" style="background-color:#8a7ff6;background-image:linear-gradient(135deg,#818cf8 0%,#a78bfa 55%,#60a5fa 100%);border-radius:20px;padding:1px;box-shadow:0 14px 40px rgba(124,108,246,0.35);">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td align="center" class="sx-code" bgcolor="#0b0b24" style="background-color:#0b0b24;border-radius:19px;padding:20px 0 20px 10px;font-family:${MONO};font-size:36px;line-height:44px;font-weight:700;letter-spacing:10px;color:#ffffff;">${code}</td>
            </tr></table>
        </td>
    </tr></table>`;
}

/** A 6-digit code for the phone app, valid for 10 minutes (lib/authCodes.ts). No link: the code is typed in the app. */
export async function sendCodeEmail(email: string, code: string, purpose: keyof typeof CODE_WORDING) {
    const words = CODE_WORDING[purpose];
    const html = frame({
        preview: `${code} is your SplitIT code. It works for 10 minutes.`,
        icon: words.icon,
        title: words.title,
        body: words.body,
        hero: codeCapsule(code),
        note: 'Works for 10 minutes',
        footnote: 'Didn’t ask for this code? Ignore this email:<br>nothing changes without it.',
    });
    const text = `${words.title}\n\n${words.body}\n\n${code}\n\nIt works for 10 minutes. If you didn’t ask for it, ignore this email.\n`;
    await sendEmail({ to: email, subject: `${words.subject}: ${code}`, html, text });
}
