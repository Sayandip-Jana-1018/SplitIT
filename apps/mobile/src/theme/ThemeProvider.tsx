/**
 * The person's look: Liquid (glass over moving colour) or Static (solid cards on a calm page),
 * light or dark, and each engine's own colour: one of 16 palettes and a kind of glass for Liquid,
 * one of 8 accents for Static. Saved on the phone, so a choice stays until it is changed.
 *
 * There is no Calm switch: Static is the calm choice. `calm` is true only when the phone itself
 * asks for reduced motion (Android's "Remove animations"), and then nothing moves in either engine.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import { DEFAULT_GLASS_PALETTE, glassPalette, isGlassPalette, type GlassMode, type GlassPalette, type PaletteId } from '@shared/glass/palette';
import { GLASS_STYLE_IDS, type GlassStyleId } from '@shared/glass/styles';
import { accentNear, DEFAULT_ACCENT, isAccent, type AccentId } from '@shared/static/look';
import { staticTokensFor, tokensFor, type Engine, type Tokens } from './tokens';

export type ModePreference = 'system' | 'light' | 'dark';
export type { Engine } from './tokens';

interface Look {
    engine: Engine;
    /** Static, said shortly: no glass is drawn at all. */
    solid: boolean;
    preference: ModePreference;
    mode: GlassMode;
    paletteId: PaletteId;
    glassStyle: GlassStyleId;
    accentId: AccentId;
    /** The phone asks for reduced motion: nothing moves. */
    calm: boolean;
    tokens: Tokens;
    /** What the shaders paint with. */
    pal: GlassPalette;
    /** The saved look has been read: until then it is the default, and the change to the saved one is no choice of yours. */
    restored: boolean;
    setEngine: (value: Engine) => void;
    setPreference: (value: ModePreference) => void;
    setPalette: (value: PaletteId) => void;
    setGlassStyle: (value: GlassStyleId) => void;
    setAccent: (value: AccentId) => void;
}

const KEYS = {
    engine: 'splitit:engine',
    preference: 'splitit:theme',
    palette: 'splitit:palette',
    glass: 'splitit:glass',
    accent: 'splitit:accent',
} as const;

/** The old Calm switch's key: read once, so those who had Calm on open in Static, then removed. */
const OLD_MOTION_KEY = 'splitit:motion';

const LookContext = createContext<Look | null>(null);

function remember(key: string, value: string) {
    AsyncStorage.setItem(key, value).catch(() => undefined);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
    const system = useColorScheme();
    // New people start on Liquid.
    const [engine, setEngineState] = useState<Engine>('liquid');
    const [preference, setPreferenceState] = useState<ModePreference>('system');
    const [paletteId, setPaletteState] = useState<PaletteId>(DEFAULT_GLASS_PALETTE);
    const [glassStyle, setGlassState] = useState<GlassStyleId>('liquid');
    const [accentId, setAccentState] = useState<AccentId>(DEFAULT_ACCENT);
    /** Whether an accent was ever chosen (or given): until then, Static opens near your Liquid colour. */
    const accentChosen = useRef(false);
    const [reduceMotion, setReduceMotion] = useState(false);
    const [restored, setRestored] = useState(false);

    useEffect(() => {
        AsyncStorage.multiGet([...Object.values(KEYS), OLD_MOTION_KEY])
            .then((pairs) => {
                const saved = Object.fromEntries(pairs);
                const savedEngine = saved[KEYS.engine];
                if (savedEngine === 'liquid' || savedEngine === 'static') setEngineState(savedEngine);
                else if (saved[OLD_MOTION_KEY] === 'calm') {
                    // Calm asked for a quieter app: Static is that now.
                    setEngineState('static');
                    remember(KEYS.engine, 'static');
                }
                if (saved[OLD_MOTION_KEY] !== null && saved[OLD_MOTION_KEY] !== undefined) AsyncStorage.removeItem(OLD_MOTION_KEY).catch(() => undefined);
                const savedMode = saved[KEYS.preference];
                if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'system') setPreferenceState(savedMode);
                const savedPalette = saved[KEYS.palette];
                if (isGlassPalette(savedPalette)) setPaletteState(savedPalette as PaletteId);
                const savedGlass = saved[KEYS.glass];
                if (savedGlass && (GLASS_STYLE_IDS as readonly string[]).includes(savedGlass)) setGlassState(savedGlass as GlassStyleId);
                const savedAccent = saved[KEYS.accent];
                if (isAccent(savedAccent)) {
                    setAccentState(savedAccent);
                    accentChosen.current = true;
                } else if (isGlassPalette(savedPalette)) setAccentState(accentNear(savedPalette as PaletteId));
            })
            .catch(() => undefined)
            .finally(() => setRestored(true));
        AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
        const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => subscription.remove();
    }, []);

    const mode: GlassMode = preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference;
    const value = useMemo<Look>(
        () => ({
            engine,
            solid: engine === 'static',
            preference,
            mode,
            paletteId,
            glassStyle,
            accentId,
            calm: reduceMotion,
            tokens: engine === 'static' ? staticTokensFor(accentId, paletteId, mode) : tokensFor(paletteId, mode),
            pal: glassPalette(paletteId, mode),
            restored,
            setEngine: (next) => {
                // The first visit to Static keeps your colour: the accent nearest your palette.
                if (next === 'static' && !accentChosen.current) {
                    accentChosen.current = true;
                    const near = accentNear(paletteId);
                    setAccentState(near);
                    remember(KEYS.accent, near);
                }
                setEngineState(next);
                remember(KEYS.engine, next);
            },
            setPreference: (next) => {
                setPreferenceState(next);
                remember(KEYS.preference, next);
            },
            setPalette: (next) => {
                setPaletteState(next);
                remember(KEYS.palette, next);
            },
            setGlassStyle: (next) => {
                setGlassState(next);
                remember(KEYS.glass, next);
            },
            setAccent: (next) => {
                accentChosen.current = true;
                setAccentState(next);
                remember(KEYS.accent, next);
            },
        }),
        [engine, preference, mode, paletteId, glassStyle, accentId, reduceMotion, restored],
    );
    return <LookContext.Provider value={value}>{children}</LookContext.Provider>;
}

export function useLook(): Look {
    const look = useContext(LookContext);
    if (!look) throw new Error('useLook needs ThemeProvider above it');
    return look;
}
