/**
 * Takes what could name a person out of an error before it is reported. An error's own words are
 * written by code, but they can quote data: a database error quotes the row it refused, a parsing
 * error the text it was given. Used in the browser and on the server.
 */

const LONGEST_MESSAGE = 300;

/** The parts of a page's path that are followed by an id, an invite code or a secret link. */
const BEFORE_AN_ID = new Set(['groups', 'join', 'invite', 'claim']);

/** `/groups/cmb3x9…/journey` → `/groups/[id]/journey`. Never keeps a query or a fragment. */
export function cleanPath(path: string): string {
    const segments = path.split(/[?#]/)[0].split('/');
    return segments
        .map((segment, at) => {
            if (!segment) return segment;
            const word = /^[a-z]+(-[a-z]+)*(\.[a-z]+)?$/.test(segment) && segment.length <= 24;
            return word && !BEFORE_AN_ID.has(segments[at - 1]) ? segment : '[id]';
        })
        .join('/');
}

function cleanUrl(url: string): string {
    try {
        const { protocol, origin, pathname } = new URL(url);
        return protocol === 'https:' || protocol === 'http:' ? `${origin}${cleanPath(pathname)}` : '[address]';
    } catch {
        return '[address]';
    }
}

/** An error's words without addresses, phone numbers, UPI ids, amounts, tokens or quoted data. */
export function cleanText(text: string): string {
    return text
        .slice(0, 5_000)
        // "Unexpected token 'H', "Hi Asha"... is not valid JSON" quotes what it was given.
        .replace(/Unexpected token [\s\S]* is not valid JSON/, 'Unexpected token … is not valid JSON')
        // Postgres: Key (email)=(asha@example.com) already exists. A value can hold brackets of its
        // own, so everything goes up to Postgres's next words, or to the end.
        .replace(/\)=\([\s\S]*?(\) (?=already exists|is not present|is still referenced|conflicts with)|$)/g, ')=([value]) ')
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>)]+/gi, cleanUrl)
        .replace(/[^\s@"'`(<=:,]+@[^\s@"'`)>,;]+/g, '[address]')
        .replace(/(₹|\bRs\.?|\bINR)\s?\d[\d,.]*/gi, '[amount]')
        .replace(/\b(?=[\w-]*\d)[\w-]{20,}/g, '[id]')
        .replace(/\+?\d(?:[\s-]?\d){4,}/g, '[number]')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, LONGEST_MESSAGE);
}

/**
 * What an error says, cleaned. Prisma's messages go further: between the call and the reason they
 * print the whole query, names and amounts included, so only the call and the reason are kept.
 */
export function cleanMessage(name: string, message: string): string {
    if (!name.startsWith('PrismaClient')) return cleanText(message);
    const lines = message.split('\n').map((line) => line.trim()).filter(Boolean);
    const call = lines.find((line) => /^Invalid `.*` invocation/.test(line))?.match(/`.*?`/)?.[0];
    // A database that can't be reached is said first, then advice about it; no query is printed.
    const reason = lines.find((line) => /^(Can't reach|Timed out|Authentication failed)/.test(line)) ?? lines.at(-1);
    return cleanText([call, reason].filter(Boolean).join(' '));
}
