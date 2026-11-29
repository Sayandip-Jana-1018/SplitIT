/**
 * Whether to offer a new build of the app (an APK), from what its GitHub release says.
 *
 * Code changes reach phones over the air (AppUpdates.tsx). A change to the app's native parts
 * can't: its code needs a new APK. The APK workflow (.github/workflows/app-apk.yml) publishes every
 * such build as a GitHub release, with a latest.json beside the APK naming the build number, the
 * runtime it was built for, and where the APK is. This reads that file and decides.
 */

/** This repository's releases: the only place an APK is taken from. */
export const RELEASES = 'https://github.com/Sayandip-Jana-1018/SplitIT/releases';

/** The newest app release's latest.json. GitHub redirects to it, with none of its API's rate limits. */
export const LATEST_URL = `${RELEASES}/latest/download/latest.json`;

export interface NewBuild {
    /** The APK's versionCode: the workflow's run number. */
    versionCode: number;
    /** The runtime (a fingerprint of the native parts) its code was built for. */
    runtimeVersion: string;
    /** The APK, on this repository's releases. */
    apk: string;
    /** What changed, in a line, for the sheet. */
    notes: string;
    sizeBytes: number | null;
}

export interface Snooze {
    versionCode: number;
    until: number;
}

/** A commit's first line in plain words: "fix(app): tapping …" → "Tapping …". */
function plainNotes(notes: string): string {
    const line = notes.split('\n')[0].replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '').trim();
    return (line.charAt(0).toUpperCase() + line.slice(1)).slice(0, 140);
}

/** latest.json as the workflow writes it; null for anything else, including an APK from anywhere but this repository's releases. */
export function readLatest(value: unknown): NewBuild | null {
    if (!value || typeof value !== 'object') return null;
    const entry = value as Record<string, unknown>;
    const { versionCode, runtimeVersion, apk, notes, sizeBytes } = entry;
    if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode <= 0) return null;
    if (typeof runtimeVersion !== 'string' || runtimeVersion.length === 0) return null;
    if (typeof apk !== 'string' || !apk.startsWith(`${RELEASES}/download/`) || !apk.endsWith('.apk')) return null;
    return {
        versionCode,
        runtimeVersion,
        apk,
        notes: typeof notes === 'string' ? plainNotes(notes) : '',
        sizeBytes: typeof sizeBytes === 'number' && sizeBytes > 0 ? sizeBytes : null,
    };
}

/**
 * Offer it when it is a newer build for a different runtime: a newer build for the same runtime
 * brings nothing the over-the-air update hasn't already. "Later" puts that one build off for a day;
 * asking from Profile (`ignoreSnooze`) shows it anyway.
 */
export function shouldOffer(
    latest: NewBuild,
    mine: { build: number; runtime: string | null },
    snooze: Snooze | null,
    now: number,
    ignoreSnooze = false,
): boolean {
    if (latest.versionCode <= mine.build) return false;
    if (mine.runtime !== null && latest.runtimeVersion === mine.runtime) return false;
    if (!ignoreSnooze && snooze && snooze.versionCode === latest.versionCode && snooze.until > now) return false;
    return true;
}

/** "62 MB", for the sheet. */
export function megabytes(bytes: number | null): string | null {
    return bytes ? `${Math.max(1, Math.round(bytes / 1_000_000))} MB` : null;
}
