import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Phase 7's exit test (docs/mobile/ROADMAP.md): every effect has a Static version and a still one,
 * on the website and on the phone. It reads the code, so a new effect is checked the day it's
 * written, not only the ones listed here.
 *
 * - Still: when the phone or browser asks for reduced motion, nothing moves, in either look.
 * - Static: glass and 3D become flat, and motion only answers what you do. Nothing decorative
 *   moves on its own; an endless loop is allowed only to show that work is under way (a spinner,
 *   a shimmer while loading, a pulse while listening, "Drawing…").
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

function filesUnder(dir: string, extensions: readonly string[]): string[] {
    const found: string[] = [];
    const walk = (at: string) => {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
            const path = join(at, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (extensions.some((extension) => entry.name.endsWith(extension)) && !/\.test\.tsx?$/.test(entry.name)) found.push(relative(ROOT, path).replaceAll('\\', '/'));
        }
    };
    walk(join(ROOT, dir));
    return found.sort();
}

/** Keyframes that show work under way, so they may loop in Static too. */
const WORK_UNDER_WAY = new Set(['spin', 'authSpin', 'shimmer', 'sweep', 'breathe', 'voicePulse', 'drawing']);

describe('the website, still', () => {
    it('stops every CSS animation and transition when reduced motion is asked for', () => {
        const block = read('src/styles/animations.css').split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
        expect(block).toContain('animation-duration: 0.01ms !important');
        expect(block).toContain('animation-iteration-count: 1 !important');
        expect(block).toContain('transition-duration: 0.01ms !important');
    });

    it('stops the moving parts of every framer animation too', () => {
        expect(read('src/components/providers/ThemeProvider.tsx')).toMatch(/<MotionConfig reducedMotion=\{[^}]*'user'/);
    });

    it('every animation run frame by frame in code asks first', () => {
        // One requestAnimationFrame waits a frame to measure or focus; more than one is a loop.
        const animated = filesUnder('src', ['.ts', '.tsx']).filter((path) => (read(path).match(/requestAnimationFrame\(/g) ?? []).length > 1);
        expect(animated.length).toBeGreaterThan(2);
        for (const path of animated) expect(read(path), path).toMatch(/prefers-reduced-motion|useReducedMotion|reducedMotion|\bcalm\b/);
    });

    it('an endless framer animation only shows work under way', () => {
        const looping = filesUnder('src', ['.tsx']).filter((path) => /repeat: *Infinity/.test(read(path)));
        expect(looping).toEqual([
            'src/app/(app)/transactions/scan/page.tsx', // reading a receipt
            'src/components/features/AIChatPanel.tsx', // the reply is being written
            'src/components/features/GroupChat.tsx', // sending
            'src/components/features/voice/VoiceOverlayPanels.tsx', // listening
            'src/components/ui/PullToRefreshIndicator.tsx', // refreshing
        ]);
    });
});

describe('the website, Static', () => {
    /** Each innermost CSS rule, as its selector and its body. */
    const rulesOf = (css: string) => [...css.replaceAll(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
    const classesOf = (selector: string) => [...selector.matchAll(/\.([A-Za-z][\w-]*)/g)].map(([, name]) => name);

    it('nothing decorative loops in Static: each endless animation shows work, or rests there', () => {
        const sheets = filesUnder('src', ['.css']);
        const global = rulesOf(read('src/styles/animations.css') + read('src/styles/themes/static.css'));
        let loops = 0;
        for (const path of sheets) {
            const rules = rulesOf(read(path));
            const resting = [...rules, ...global].filter((rule) => rule.selector.includes("data-engine='static'") && /animation: *none|display: *none/.test(rule.body));
            for (const rule of rules) {
                const loop = /animation: *([\w-]+)[^;]*\binfinite\b/.exec(rule.body);
                if (!loop || rule.selector.includes("data-engine='static'")) continue;
                loops += 1;
                if (WORK_UNDER_WAY.has(loop[1])) continue;
                for (const part of rule.selector.split(',')) {
                    const classes = classesOf(part);
                    const rests = resting.some((rest) => classes.every((name) => new RegExp(`\\.${name}\\b`).test(rest.selector)));
                    expect(rests, `${path}: ${part.trim()} (${loop[1]}) still moves in Static`).toBe(true);
                }
            }
        }
        expect(loops).toBeGreaterThan(10);
    });

    it('the coins turn flat: moments, levels and the hero all have their Static rules', () => {
        for (const path of ['src/components/ui/moment.module.css', 'src/components/progress/progress.module.css', 'src/app/(app)/dashboard/dashboard.module.css']) {
            expect(read(path), path).toContain(":global(html[data-engine='static'])");
        }
    });
});

describe('the phone', () => {
    const MOVES = /withRepeat|withTiming|withSpring|withSequence|withDecay|useFrameCallback|Animated\.(timing|loop|spring)/;
    const LOOPS = /withRepeat\([\s\S]*?-1|useFrameCallback|Animated\.loop/;
    const moving = filesUnder('apps/mobile/src', ['.ts', '.tsx']).filter((path) => MOVES.test(read(path)));
    /** The glass's own drawing: it moves only with GlassProvider's clock, which stands still in calm and Static. */
    const WITH_THE_GLASS_CLOCK = ['apps/mobile/src/glass/layer.tsx'];
    /** Loops that show work under way, allowed in Static. */
    const WORK = ['apps/mobile/src/ui/Skeleton.tsx'];

    it('finds the effects it checks', () => {
        expect(moving.length).toBeGreaterThan(15);
        for (const path of [...WITH_THE_GLASS_CLOCK, ...WORK]) expect(moving, path).toContain(path);
    });

    it('everything that moves asks whether the phone wants it still', () => {
        for (const path of moving.filter((path) => !WITH_THE_GLASS_CLOCK.includes(path))) expect(read(path), path).toMatch(/\bcalm\b/);
    });

    it('the glass clock stops for reduced motion and in Static, and Static draws no glass', () => {
        const provider = read('apps/mobile/src/glass/GlassProvider.tsx');
        expect(provider).toContain('clock.setActive(!calm && !solid)');
        const layer = read('apps/mobile/src/glass/layer.tsx');
        expect(layer).toMatch(/if \(solid\) return <View/);
        expect(layer).toContain('useGlass()');
    });

    it('nothing decorative loops in Static', () => {
        const loops = moving.filter((path) => LOOPS.test(read(path)));
        expect(loops.length).toBeGreaterThan(3);
        for (const path of loops.filter((path) => ![...WITH_THE_GLASS_CLOCK, ...WORK].includes(path))) {
            expect(read(path), `${path} loops in Static`).toMatch(/\bsolid\b/);
        }
    });

    it('the coins and the glass have flat Static versions', () => {
        for (const path of ['ui/MomentCoin.tsx', 'ui/LevelCoin.tsx', 'ui/GlassButton.tsx', 'glass/GlassSurface.tsx', 'nav/GlassTabBar.tsx'].map((name) => `apps/mobile/src/${name}`)) {
            expect(read(path), path).toMatch(/\bsolid\b/);
        }
        // Home's 3D coin gives way to the flat balance card.
        expect(read('apps/mobile/src/app/(tabs)/home.tsx')).toMatch(/solid \?[\s\S]{0,200}<BalanceHero/);
    });
});
