'use client';

import { useEffect, useState } from 'react';
import { reportPageError } from '@/lib/errorReports/browser';
import { breakageOf, OFFLINE_CACHE, type Breakage } from '@/lib/pageRecovery';

/**
 * Root error boundary.
 *
 * After a deploy, or with a stale service-worker cache, the browser can miss a
 * part of the page or hold a mix of two versions. When the failure looks like
 * that, we clear the caches and reload once — silently — instead of showing the
 * user a wall of text. With no connection there is nothing to reload from: the
 * page says so, and loads again by itself when the connection is back
 * (src/lib/pageRecovery.ts). Everything here is inline so the screen still
 * renders even when the app's own chunks are broken.
 */

const RELOAD_FLAG = 'splitit:self-heal';

/** What to do about `error`; loading a new version is tried once per session. */
function whatHappened(error: Error & { digest?: string }): Breakage {
    let reloadedAlready = true;
    try {
        reloadedAlready = sessionStorage.getItem(RELOAD_FLAG) !== null;
    } catch { /* storage blocked: never reload by ourselves, it could go on for ever */ }
    return breakageOf(error, { online: navigator.onLine, reloadedAlready });
}

async function dropCachesAndReload() {
    try {
        sessionStorage.setItem(RELOAD_FLAG, '1');
        const registrations = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
        await Promise.all(registrations.map((registration) => registration.update().catch(() => undefined)));
        if (typeof caches !== 'undefined') {
            const keys = (await caches.keys()).filter((key) => key !== OFFLINE_CACHE);
            await Promise.all(keys.map((key) => caches.delete(key)));
        }
    } catch { /* best effort */ }
    window.location.reload();
}

const WORDS: Record<Breakage, { glyph: string; title: string; text: string }> = {
    new_version: { glyph: '↻', title: 'Updating SplitIT…', text: 'A newer version is available. Loading it now.' },
    no_connection: { glyph: '⚠', title: 'This screen couldn’t load', text: 'Part of it didn’t arrive. Check your connection and try again — your data is safe.' },
    broken: { glyph: '⚠', title: 'Something went wrong', text: 'That screen hit an unexpected error. Try again — your data is safe.' },
};

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    const [breakage] = useState(() => whatHappened(error));
    const healing = breakage === 'new_version';
    const words = WORDS[breakage];

    useEffect(() => {
        console.error(error);
        // Loading a new version, or being offline, is no fault to report; a part still missing after that is.
        if (breakage !== 'new_version' && navigator.onLine) reportPageError(error);
    }, [error, breakage]);

    useEffect(() => {
        if (breakage === 'new_version') void dropCachesAndReload();
        if (breakage !== 'no_connection') return;
        const again = () => window.location.reload();
        window.addEventListener('online', again);
        return () => window.removeEventListener('online', again);
    }, [breakage]);

    return (
        <div style={shell}>
            <div style={card}>
                <div style={{ ...glyph, animation: healing ? 'splitit-spin 1s linear infinite' : undefined }}>
                    {words.glyph}
                </div>
                <h1 style={title}>{words.title}</h1>
                <p style={text}>{words.text}</p>
                {!healing && (
                    <div style={row}>
                        {/* A missing part is asked for again only by loading the page afresh. */}
                        <button type="button" style={primary} onClick={breakage === 'no_connection' ? () => window.location.reload() : reset}>Try again</button>
                        {/* A full reload on purpose: a crashed or outdated client recovers only by loading afresh. */}
                        {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
                        <button type="button" style={ghost} onClick={() => { window.location.href = '/dashboard'; }}>Go home</button>
                    </div>
                )}
            </div>
            <style>{'@keyframes splitit-spin{to{transform:rotate(360deg)}}'}</style>
        </div>
    );
}

const shell: React.CSSProperties = {
    minHeight: '100dvh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    color: 'var(--fg-primary, #f4f5f8)',
};

const card: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    maxWidth: 380,
    padding: '32px 24px 26px',
    borderRadius: 28,
    textAlign: 'center',
    background: 'var(--glass-bg, #121318)',
    border: '1px solid var(--border-default, rgba(255,255,255,0.08))',
    boxShadow: 'var(--shadow-lg, 0 18px 44px rgba(0,0,0,0.55))',
};

const glyph: React.CSSProperties = {
    display: 'grid',
    placeItems: 'center',
    width: 64,
    height: 64,
    marginBottom: 6,
    borderRadius: 22,
    fontSize: 28,
    background: 'var(--accent-soft, rgba(139,92,246,0.14))',
    color: 'var(--accent-strong, #a78bfa)',
};

const title: React.CSSProperties = { fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' };
const text: React.CSSProperties = { maxWidth: 300, fontSize: 14, lineHeight: 1.55, color: 'var(--fg-tertiary, #9aa0ae)' };
const row: React.CSSProperties = { display: 'flex', gap: 10, marginTop: 14, width: '100%' };

const buttonBase: React.CSSProperties = {
    flex: 1,
    height: 48,
    borderRadius: 999,
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
    border: '1px solid transparent',
};

const primary: React.CSSProperties = {
    ...buttonBase,
    background: 'var(--accent-gradient, linear-gradient(135deg,#8b5cf6,#7c3aed))',
    color: 'var(--fg-on-accent, #fff)',
};

const ghost: React.CSSProperties = {
    ...buttonBase,
    background: 'transparent',
    borderColor: 'var(--border-default, rgba(255,255,255,0.08))',
    color: 'var(--fg-primary, #f4f5f8)',
};
