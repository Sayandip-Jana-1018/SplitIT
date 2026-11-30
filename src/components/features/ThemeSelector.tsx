'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { isBlend } from '@/lib/glass/palette';
import { GLASS_LABELS } from '@/lib/glass/styles';
import { meshColours, staticNeutrals } from '@/lib/static/look';
import type { Engine } from '@/hooks/useTheme';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useThemeContext, COLOR_PALETTES } from '@/components/providers/ThemeProvider';
import type { PaletteId, ThemePreference } from '@/components/providers/ThemeProvider';
import { GlassPicker, Segmented } from '@/components/ui/kit';
import Modal from '@/components/ui/Modal';
import styles from './theme.module.css';

/** One row of colour drops, centred, the last row too. */
function PaletteRow({ palettes, value, onChange, label }: { palettes: typeof COLOR_PALETTES; value: PaletteId; onChange: (id: PaletteId) => void; label: string }) {
    return (
        <div className={styles.paletteGrid} role="radiogroup" aria-label={label}>
            {palettes.map((palette) => (
                <button key={palette.id} type="button" role="radio" aria-checked={palette.id === value} aria-label={palette.name} className={styles.paletteItem} onClick={() => onChange(palette.id)}>
                    <span className={styles.swatch} style={{ background: `radial-gradient(circle at 34% 28%, ${palette.swatches[0]}, ${palette.swatches[1]} 52%, ${palette.swatches[2]})` }} />
                    <span className={styles.swatchName}>{palette.name}</span>
                </button>
            ))}
        </div>
    );
}

/** The one colour both looks share: the single colours, then the blends, each in centred rows. */
function PalettePicker({ value, onChange }: { value: PaletteId; onChange: (id: PaletteId) => void }) {
    const single = COLOR_PALETTES.filter((palette) => !isBlend(palette.id));
    const blends = COLOR_PALETTES.filter((palette) => isBlend(palette.id));
    return (
        <>
            <PaletteRow palettes={single} value={value} onChange={onChange} label="Colours" />
            <span className={styles.paletteDivider} aria-hidden="true" />
            <span className={styles.paletteGroupLabel}>Blends</span>
            <PaletteRow palettes={blends} value={value} onChange={onChange} label="Blends" />
        </>
    );
}

const ENGINES: { id: Engine; name: string; hint: string }[] = [
    { id: 'liquid', name: 'Liquid', hint: 'Glass that flows' },
    { id: 'static', name: 'Static', hint: 'Solid and calm' },
];

/** A tiny page in each look, in your mode and colour: the liquid with panes of glass, or the same colours frozen still under solid cards. */
function EnginePicture({ engine, palette, mode }: { engine: Engine; palette: (typeof COLOR_PALETTES)[number]; mode: 'light' | 'dark' }) {
    if (engine === 'liquid') {
        const pane = mode === 'dark' ? { background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.42)' } : { background: 'rgba(255,255,255,0.42)', border: '1px solid rgba(255,255,255,0.85)' };
        return (
            <span className={styles.enginePicture} style={{ background: `radial-gradient(circle at 22% 24%, ${palette.swatches[1]}, transparent 62%), radial-gradient(circle at 84% 82%, ${palette.swatches[2]}, transparent 66%), ${palette.swatches[0]}` }}>
                <span className={styles.pictureCoin} style={pane} />
                <span className={styles.pictureRow}>
                    <span style={pane} />
                    <span style={pane} />
                </span>
                <span className={styles.pictureBar} style={pane} />
            </span>
        );
    }
    const n = staticNeutrals(palette.id, mode);
    const [fill, second, third] = meshColours(palette.id);
    const pool = mode === 'dark' ? '6b' : '57';
    const card = { background: mode === 'dark' ? n.raised : n.card, border: `1px solid ${n.border}`, boxShadow: mode === 'dark' ? 'none' : '0 1px 2px rgba(23,20,15,0.06), 0 6px 14px rgba(23,20,15,0.06)' };
    return (
        <span
            className={styles.enginePicture}
            style={{ background: `radial-gradient(70% 60% at 10% 5%, ${fill}${pool}, transparent 70%), radial-gradient(60% 55% at 100% 45%, ${second}${pool}, transparent 70%), radial-gradient(70% 60% at 0% 100%, ${third}${pool}, transparent 70%), ${n.bg}` }}
        >
            <span className={styles.pictureHero} style={{ background: `linear-gradient(45deg, ${palette.swatches[1]}, ${palette.swatches[0]})`, boxShadow: `0 8px 18px -8px ${palette.swatches[1]}` }} />
            <span className={styles.pictureRow}>
                <span style={card} />
                <span style={card} />
            </span>
            <span className={styles.pictureBar} style={card} />
        </span>
    );
}

/** Light / Dark / Auto segmented switch bound to the theme store. */
function ThemeModeSwitch({ size = 'md' }: { size?: 'sm' | 'md' }) {
    const { preference, setTheme } = useThemeContext();
    return (
        <Segmented<ThemePreference>
            size={size}
            ariaLabel="Appearance"
            value={preference}
            onChange={setTheme}
            options={[
                { value: 'light', label: <span className={styles.modeLabel}><Sun size={14} />Light</span> },
                { value: 'dark', label: <span className={styles.modeLabel}><Moon size={14} />Dark</span> },
                { value: 'system', label: <span className={styles.modeLabel}><Monitor size={14} />Auto</span> },
            ]}
        />
    );
}

/**
 * Everything about how SplitIT looks, in Settings and behind the appearance button alike, as one
 * centred column: the look (Liquid or Static, each a small live picture), light or dark, the kind of
 * glass for Liquid, and the one colour both looks share. There is no Calm switch any more: Static is
 * the calm choice, and the system's reduced motion is honoured.
 */
export function AppearanceControls() {
    const { palette, setPalette, glass, engine, setEngine, theme } = useThemeContext();
    const current = COLOR_PALETTES.find((entry) => entry.id === palette) ?? COLOR_PALETTES[0];
    const solid = engine === 'static';
    return (
        <div className={styles.stack}>
            <section className={styles.block}>
                <h4 className={styles.stackLabel}>Look</h4>
                <div className={styles.engineRow} role="radiogroup" aria-label="Look">
                    {ENGINES.map((option) => {
                        const chosen = option.id === engine;
                        return (
                            <button key={option.id} type="button" role="radio" aria-checked={chosen} aria-label={`${option.name}: ${option.hint}`} className={styles.engineCard} data-glass="reg" onClick={() => setEngine(option.id)}>
                                {chosen ? (
                                    <span className={styles.engineTick} aria-hidden="true">
                                        <Check size={14} strokeWidth={3} />
                                    </span>
                                ) : null}
                                <EnginePicture engine={option.id} palette={current} mode={theme} />
                                <span className={styles.engineName}>{option.name}</span>
                                <span className={styles.engineHint}>{option.hint}</span>
                            </button>
                        );
                    })}
                </div>
            </section>

            <section className={styles.block}>
                <h4 className={styles.stackLabel}>Mode</h4>
                <div className={styles.modeRow}>
                    <ThemeModeSwitch />
                </div>
            </section>

            {solid ? null : (
                <section className={styles.block}>
                    <h4 className={styles.stackLabel}>Kind of glass</h4>
                    <GlassPicker />
                    <p className={styles.stackHint}>{GLASS_LABELS[glass].hint}</p>
                </section>
            )}

            <section className={styles.block}>
                <h4 className={styles.stackLabel}>Your colour</h4>
                <div className={styles.paletteCard} data-glass="reg">
                    <PalettePicker value={palette} onChange={setPalette} />
                </div>
                <p className={styles.stackHint}>
                    {current.name}, in both looks: switch between Liquid and Static and it stays.
                </p>
            </section>
        </div>
    );
}

/**
 * One tap opens everything about how SplitIT looks.
 * The button itself previews the palette you're on.
 */
export default function ThemeSelector({ size = 44 }: { size?: number }) {
    const { theme, palette } = useThemeContext();
    const [open, setOpen] = useState(false);
    const current = COLOR_PALETTES.find((entry) => entry.id === palette) ?? COLOR_PALETTES[0];
    const disc = `conic-gradient(from 210deg, ${current.swatches[0]}, ${current.swatches[1]}, ${current.swatches[2]}, ${current.swatches[0]})`;

    return (
        <>
            <motion.button
                type="button"
                className={styles.appearanceButton}
                style={{ width: size, height: size }}
                onClick={() => setOpen(true)}
                whileTap={{ scale: 0.9 }}
                data-glass="thin"
                aria-label="Appearance: Liquid or Static, colour and mode"
                title="Appearance"
            >
                <span
                    className={styles.appearanceDisc}
                    style={{ background: disc }}
                />
                <span className={styles.appearanceGlyph}>
                    {theme === 'dark' ? <Moon size={12} strokeWidth={2.6} /> : <Sun size={12} strokeWidth={2.6} />}
                </span>
            </motion.button>

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Appearance"
                description="Make SplitIT feel like yours."
                size="wide"
            >
                <AppearanceControls />
            </Modal>
        </>
    );
}
