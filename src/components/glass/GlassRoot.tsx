'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import type { GlassEngine } from '@/lib/glass/engine';
import { setGlassEngine } from '@/lib/glass/runtime';
import { useThemeContext } from '@/components/providers/ThemeProvider';

/**
 * Starts the one glass engine, once the page is usable: it is a download of its own,
 * and until it arrives glass.css draws everything. Paper gets none of it, and neither does
 * Static (themes/static.css draws its solid cards): switching to Static stops the engine, and
 * back to Liquid starts it again.
 */
export function GlassRoot() {
    const onPaper = usePathname().endsWith('/journey/print');
    const { engine, mounted } = useThemeContext();
    const solid = engine === 'static';

    useEffect(() => {
        if (onPaper || !mounted || solid) return;
        let engine: GlassEngine | null = null;
        let gone = false;
        const start = () => {
            import('@/lib/glass/engine')
                .then(({ createGlassEngine }) => {
                    if (gone) return;
                    engine = createGlassEngine();
                    setGlassEngine(engine);
                })
                // A failed download costs some beauty and nothing else.
                .catch(() => undefined);
        };
        const idle = window.requestIdleCallback?.(start, { timeout: 1200 });
        const timer = idle === undefined ? window.setTimeout(start, 400) : 0;
        return () => {
            gone = true;
            if (idle !== undefined) window.cancelIdleCallback?.(idle);
            window.clearTimeout(timer);
            engine?.destroy();
            setGlassEngine(null);
        };
    }, [onPaper, mounted, solid]);

    return null;
}
