/**
 * A group's invite link, and who sent it (docs/mobile/ROADMAP.md, Phase 7 step 3), for the website,
 * the server and the phone alike: /join/<code>?by=<the sender's membership of that group>. The
 * membership names the sender only to the server, and only while they're in the group; a link
 * without one (or with one that means nothing) joins just the same.
 */

const BY_MAX = 64;

export function joinPath(code: string, by?: string | null): string {
    return `/join/${code}${by ? `?by=${encodeURIComponent(by)}` : ''}`;
}

/** An invite link (…/join/<code>?by=<sender>) taken apart, or a code on its own. */
export function readJoinLink(text: string): { code: string; by: string | null } {
    const rest = text.trim().split('/join/').pop() ?? '';
    const code = rest.split(/[?#\s]/)[0];
    const by = /[?&]by=([\w-]+)/.exec(rest)?.[1] ?? null;
    return { code, by: by && by.length <= BY_MAX ? by : null };
}
