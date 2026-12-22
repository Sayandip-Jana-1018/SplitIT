import { cleanMessage, cleanPath } from './clean';

/**
 * Tells SplitIT's own server when a page breaks, and the server passes it on to Sentry
 * (app/api/error-report). The page never contacts Sentry itself: no third party sees a visitor's
 * address, the Content-Security-Policy stays as strict as it was, and no error-reporting library
 * is downloaded. Started from src/instrumentation-client.ts, before the page comes to life.
 */

const REPORT_PATH = '/api/error-report';

/** Past this many from one page load, the page is broken in a loop and more reports say nothing new. */
const MOST_PER_PAGE = 5;

/**
 * Not faults of the page: a request cut off by a lost connection or by leaving, a sheet or a share
 * the visitor closed, and a browser's own notices.
 */
const NOT_A_FAULT = [
    /^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting|The network connection was lost|cancelled|The Internet connection appears)/i,
    /^(AbortError|NotAllowedError)\b/,
    /^Error: Script error\.?$/,
    /ResizeObserver loop/,
];

/**
 * A page left open while a new version went live asks for files that are gone, and error.tsx loads
 * the new version. Worth telling only when that didn't help, which is when a boundary reports it.
 */
const OLD_VERSION = /ChunkLoadError|Loading chunk|Failed to load chunk|dynamically imported module|Importing a module script failed/i;

export interface BrowserReport {
    name: string;
    message: string;
    stack: string;
    page: string;
    build: string;
    /** Opened from the Home Screen, where an iPhone behaves differently from Safari. */
    installed: boolean;
    /** A boundary showed "Something went wrong" (true), or nothing caught it (false). */
    handled: boolean;
}

const seen = new Set<string>();

function describe(thrown: unknown): { name: string; message: string; stack: string } {
    if (thrown instanceof Error) return { name: thrown.name || 'Error', message: thrown.message, stack: thrown.stack ?? '' };
    // A promise can be rejected with anything. An object's contents could be anyone's data, so only its kind is told.
    return { name: 'Error', message: typeof thrown === 'string' ? thrown : `Something that isn’t an error was thrown (${typeof thrown})`, stack: '' };
}

/** Reports a page's error, once. Never throws: a failing report must not break the page further. */
export function reportPageError(thrown: unknown, { handled = true, at = '' }: { handled?: boolean; at?: string } = {}) {
    try {
        const { name, message, stack } = describe(thrown);
        const said = `${name}: ${message}`;
        if (NOT_A_FAULT.some((pattern) => pattern.test(said) || pattern.test(message))) return;
        if (!handled && OLD_VERSION.test(said)) return;
        // React gives an error from the server a digest instead of its words; the server has reported it itself.
        if (thrown instanceof Error && 'digest' in thrown && thrown.digest) return;

        const key = `${name}|${message}`;
        if (seen.has(key) || seen.size >= MOST_PER_PAGE) return;
        seen.add(key);

        const report: BrowserReport = {
            name: name.slice(0, 80),
            message: cleanMessage(name, message),
            // Only where it happened: the first lines of a stack repeat the message, uncleaned.
            stack: (stack || at).split('\n').filter((line) => /:\d+:\d+\)?\s*$/.test(line)).slice(0, 30).join('\n').slice(0, 8_000),
            page: cleanPath(window.location.pathname),
            build: process.env.NEXT_PUBLIC_BUILD ?? '',
            installed: window.matchMedia?.('(display-mode: standalone)').matches ?? false,
            handled,
        };
        void fetch(REPORT_PATH, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report),
            // Sent even if the visitor leaves the broken page at once.
            keepalive: true,
        }).catch(() => undefined);
    } catch {
        // Nothing more can be done from here.
    }
}

/** Listens for errors nothing caught. */
export function watchPageErrors() {
    window.addEventListener('error', (event) => {
        // Pictures and scripts that fail to load arrive here too, without a message.
        if (!event.message && !event.error) return;
        reportPageError(event.error ?? event.message, { handled: false, at: event.filename ? `at ${event.filename}:${event.lineno}:${event.colno}` : '' });
    });
    window.addEventListener('unhandledrejection', (event) => reportPageError(event.reason, { handled: false }));
}

/** For tests: forget what this page has reported. */
export function forgetReported() {
    seen.clear();
}
