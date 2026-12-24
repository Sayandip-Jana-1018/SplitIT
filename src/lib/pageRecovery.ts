'use client';

/**
 * What a page that broke should do about it (src/app/error.tsx).
 *
 * - `new_version`: a part of the page is gone from the server, as after a deploy, or an old worker's
 *   cache handed out a mix of two versions. Loading the page afresh fixes it, once.
 * - `no_connection`: a part couldn't be downloaded because there is no connection, or loading afresh
 *   didn't bring it. Nothing is wrong with the page: it needs the connection back.
 * - `broken`: a fault of the page's own.
 */
export type Breakage = 'new_version' | 'no_connection' | 'broken';

const PART_MISSING = /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i;
/** React's words, in a production build, for markup that doesn't match its code. */
const MIXED_VERSIONS = /error #(130|418|421|422|423|425)/i;

/** The page kept for being offline (public/sw.js), which clearing the caches must leave. */
export const OFFLINE_CACHE = 'splitx-offline-v2';

export function partMissing(said: string): boolean {
    return PART_MISSING.test(said);
}

export function breakageOf(error: { name: string; message: string; digest?: string }, { online, reloadedAlready }: { online: boolean; reloadedAlready: boolean }): Breakage {
    const said = `${error.name} ${error.message} ${error.digest ?? ''}`;
    if (partMissing(said)) return online && !reloadedAlready ? 'new_version' : 'no_connection';
    return MIXED_VERSIONS.test(said) && online && !reloadedAlready ? 'new_version' : 'broken';
}
