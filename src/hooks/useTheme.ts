'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { GLASS_THEMES, glassPalette, PALETTE_NAMES, type PaletteId } from '@/lib/glass/palette';
import { GLASS_STYLE_IDS, type GlassStyleId } from '@/lib/glass/styles';
import { accentNear, DEFAULT_ACCENT, isAccent, STATIC_NEUTRALS, type AccentId } from '@/lib/static/look';

export type ThemePreference = 'light' | 'dark' | 'system';
export type MotionPreference = 'full' | 'calm';
/** How SplitIT is drawn: liquid glass, or solid cards on a calm page (docs/mobile/DESIGN-ENGINES.md). */
export type Engine = 'liquid' | 'static';
export type { AccentId };
export type ResolvedTheme = 'light' | 'dark';

export type { PaletteId };

export interface ColorPalette {
    id: PaletteId;
    name: string;
    /** Three depths of the palette's one hue (a blend's page, accent and floating colour), for its swatch. */
    swatches: string[];
}

const THEME_STORAGE_KEY = 'SplitX-theme';
const PALETTE_STORAGE_KEY = 'SplitX-palette';
const GLASS_STORAGE_KEY = 'SplitX-glass';
const MOTION_STORAGE_KEY = 'SplitX-motion';
const ENGINE_STORAGE_KEY = 'SplitX-engine';
const ACCENT_STORAGE_KEY = 'SplitX-accent';
const DEFAULT_PALETTE: PaletteId = 'amethyst-haze';

/** The palettes on offer. The colours themselves come from one hue each (lib/glass/palette.ts). */
export const COLOR_PALETTES: ColorPalette[] = (Object.keys(PALETTE_NAMES) as PaletteId[]).map((id) => {
    const { h, c, l, blend } = GLASS_THEMES[id];
    return {
        id,
        name: PALETTE_NAMES[id],
        // A blend shows its page, its accent and a floating colour; a single colour, three depths of its one.
        swatches: blend
            ? [`oklch(0.3 ${blend.base.c} ${blend.base.h})`, `oklch(${l} ${0.2 * c} ${h})`, `oklch(${blend.blobs[0].l} ${blend.blobs[0].c} ${blend.blobs[0].h})`]
            : [`oklch(0.8 ${0.13 * c} ${h})`, `oklch(${l} ${0.2 * c} ${h})`, `oklch(0.5 ${0.2 * c} ${h})`],
    };
});

const LEGACY_PALETTES: Record<string, PaletteId> = {
    'pastel-dreams': 'amethyst-haze',
    'lavender-mist': 'amethyst-haze',
    'midnight-indigo': 'cosmic-night',
    tangerine: 'solar-dusk',
    'warm-coral': 'cherry-blossom',
};

function normalizePalette(value: string | null): PaletteId {
    if (!value) return DEFAULT_PALETTE;
    if (COLOR_PALETTES.some((palette) => palette.id === value)) return value as PaletteId;
    return LEGACY_PALETTES[value] ?? DEFAULT_PALETTE;
}

function normalizeGlass(value: string | null): GlassStyleId {
    return (GLASS_STYLE_IDS as readonly string[]).includes(value ?? '') ? (value as GlassStyleId) : 'liquid';
}

function normalizePreference(value: string | null): ThemePreference {
    return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

/* ─────────────────────────────────────────────────────────────
   External store — keeps every consumer in sync, survives
   re-mounts and reacts to OS theme + other tabs.
   ───────────────────────────────────────────────────────────── */

interface ThemeState {
    preference: ThemePreference;
    palette: PaletteId;
    glass: GlassStyleId;
    motion: MotionPreference;
    engine: Engine;
    accent: AccentId;
    /** Whether an accent was ever chosen: until then, Static opens in the one nearest your palette. */
    accentChosen: boolean;
    systemDark: boolean;
}

const SERVER_STATE: ThemeState = { preference: 'system', palette: DEFAULT_PALETTE, glass: 'liquid', motion: 'full', engine: 'liquid', accent: DEFAULT_ACCENT, accentChosen: false, systemDark: true };
const listeners = new Set<() => void>();
let current: ThemeState | null = null;

function readState(): ThemeState {
    let preference: ThemePreference = 'system';
    let palette: PaletteId = DEFAULT_PALETTE;
    let glass: GlassStyleId = 'liquid';
    let motion: MotionPreference = 'full';
    let engine: Engine = 'liquid';
    let accent: AccentId = DEFAULT_ACCENT;
    let accentChosen = false;
    try {
        preference = normalizePreference(localStorage.getItem(THEME_STORAGE_KEY));
        palette = normalizePalette(localStorage.getItem(PALETTE_STORAGE_KEY));
        glass = normalizeGlass(localStorage.getItem(GLASS_STORAGE_KEY));
        motion = localStorage.getItem(MOTION_STORAGE_KEY) === 'calm' ? 'calm' : 'full';
        const savedEngine = localStorage.getItem(ENGINE_STORAGE_KEY);
        if (savedEngine === 'liquid' || savedEngine === 'static') engine = savedEngine;
        else if (motion === 'calm') {
            // Calm asked for a quieter SplitIT: Static is that now, and Calm is gone from Appearance.
            engine = 'static';
            motion = 'full';
            localStorage.setItem(ENGINE_STORAGE_KEY, engine);
            localStorage.setItem(MOTION_STORAGE_KEY, motion);
        }
        const savedAccent = localStorage.getItem(ACCENT_STORAGE_KEY);
        accentChosen = isAccent(savedAccent);
        accent = isAccent(savedAccent) ? savedAccent : accentNear(palette);
    } catch {
        // storage unavailable (private mode) — fall back to defaults
    }
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    return { preference, palette, glass, motion, engine, accent, accentChosen, systemDark };
}

function resolveTheme(state: ThemeState): ResolvedTheme {
    if (state.preference === 'system') return state.systemDark ? 'dark' : 'light';
    return state.preference;
}

function applyToDocument(state: ThemeState) {
    const root = document.documentElement;
    const resolved = resolveTheme(state);
    root.setAttribute('data-theme', resolved);
    root.setAttribute('data-palette', state.palette);
    root.setAttribute('data-glass-style', state.glass);
    root.setAttribute('data-motion', state.motion);
    root.setAttribute('data-engine', state.engine);
    root.setAttribute('data-accent', state.accent);
    root.style.colorScheme = resolved;

    // Clean up inline overrides written by older builds
    for (const prop of ['--accent-300', '--accent-400', '--accent-500', '--accent-600', '--accent-500-rgb']) {
        root.style.removeProperty(prop);
    }

    // The phone's status bar follows the page: the liquid's deepest colour, or Static's own page.
    const [r, g, b] = glassPalette(state.palette, resolved).a0.map((x) => Math.round(x * 255));
    const bar = state.engine === 'static' ? STATIC_NEUTRALS[resolved].bg : `rgb(${r}, ${g}, ${b})`;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        meta.setAttribute('content', bar);
    });

    document.cookie = `theme=${resolved};path=/;max-age=31536000;samesite=lax`;
    document.cookie = `palette=${state.palette};path=/;max-age=31536000;samesite=lax`;
}

function getSnapshot(): ThemeState {
    if (!current) current = readState();
    return current;
}

function getServerSnapshot(): ThemeState {
    return SERVER_STATE;
}

function emit() {
    listeners.forEach((listener) => listener());
}

function update(partial: Partial<ThemeState>) {
    current = { ...getSnapshot(), ...partial };
    try {
        localStorage.setItem(THEME_STORAGE_KEY, current.preference);
        localStorage.setItem(PALETTE_STORAGE_KEY, current.palette);
        localStorage.setItem(GLASS_STORAGE_KEY, current.glass);
        localStorage.setItem(MOTION_STORAGE_KEY, current.motion);
        localStorage.setItem(ENGINE_STORAGE_KEY, current.engine);
        if (current.accentChosen) localStorage.setItem(ACCENT_STORAGE_KEY, current.accent);
    } catch {
        // ignore
    }
    applyToDocument(current);
    emit();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
        current = { ...getSnapshot(), systemDark: media.matches };
        applyToDocument(current);
        emit();
    };
    const onStorage = (event: StorageEvent) => {
        if (event.key === null || ![THEME_STORAGE_KEY, PALETTE_STORAGE_KEY, GLASS_STORAGE_KEY, MOTION_STORAGE_KEY, ENGINE_STORAGE_KEY, ACCENT_STORAGE_KEY].includes(event.key)) return;
        current = readState();
        applyToDocument(current);
        emit();
    };
    media.addEventListener('change', onSystemChange);
    window.addEventListener('storage', onStorage);
    return () => {
        listeners.delete(listener);
        media.removeEventListener('change', onSystemChange);
        window.removeEventListener('storage', onStorage);
    };
}

const subscribeNoop = () => () => undefined;

export function useTheme() {
    const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
    const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
    const theme = resolveTheme(state);

    const setTheme = useCallback((preference: ThemePreference) => update({ preference }), []);
    const toggleTheme = useCallback(() => {
        update({ preference: resolveTheme(getSnapshot()) === 'dark' ? 'light' : 'dark' });
    }, []);
    const setPalette = useCallback((palette: PaletteId) => update({ palette }), []);
    const setGlass = useCallback((glass: GlassStyleId) => update({ glass }), []);
    const setMotion = useCallback((motion: MotionPreference) => update({ motion }), []);
    const setEngine = useCallback((engine: Engine) => {
        const now = getSnapshot();
        // The first visit to Static keeps your colour: the accent nearest your palette.
        update(engine === 'static' && !now.accentChosen ? { engine, accent: accentNear(now.palette), accentChosen: true } : { engine });
    }, []);
    const setAccent = useCallback((accent: AccentId) => update({ accent, accentChosen: true }), []);

    return {
        theme,
        preference: state.preference,
        palette: state.palette,
        glass: state.glass,
        motion: state.motion,
        engine: state.engine,
        accent: state.accent,
        mounted,
        setTheme,
        toggleTheme,
        setPalette,
        setGlass,
        setMotion,
        setEngine,
        setAccent,
    };
}
