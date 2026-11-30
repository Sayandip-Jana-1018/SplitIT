'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { GLASS_LABELS } from '@/lib/glass/styles';
import { ACCENT_IDS, ACCENTS, STATIC_NEUTRALS, type AccentId } from '@/lib/static/look';
import type { Engine } from '@/hooks/useTheme';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useThemeContext, COLOR_PALETTES } from '@/components/providers/ThemeProvider';
import type { PaletteId, ThemePreference } from '@/components/providers/ThemeProvider';
import { GlassPicker, Segmented } from '@/components/ui/kit';
import Modal from '@/components/ui/Modal';
import styles from './theme.module.css';

/** Four even rows of colour, each a little drop of it. */
function PalettePicker({ value, onChange }: { value: PaletteId; onChange: (id: PaletteId) => void }) {
    return (
        <div className={styles.paletteGrid} role="radiogroup" aria-label="Colour">
            {COLOR_PALETTES.map((palette) => (
                <button
                    key={palette.id}
                    type="button"
                    role="radio"
                    aria-checked={palette.id === value}
                    className={styles.paletteItem}
                    onClick={() => onChange(palette.id)}
                >
                    <span
                        className={styles.swatch}
                        style={{ background: `radial-gradient(circle at 34% 28%, ${palette.swatches[0]}, ${palette.swatches[1]} 52%, ${palette.swatches[2]})` }}
                    />
                    <span className={styles.swatchName}>{palette.name}</span>
                </button>
            ))}
        </div>
    );
}

/** Static's eight accents, each a disc from its fill to its bright, in the mode you're in. */
function AccentPicker({ value, onChange, mode }: { value: AccentId; onChange: (id: AccentId) => void; mode: 'light' | 'dark' }) {
    return (
        <div className={styles.paletteGrid} role="radiogroup" aria-label="Accent">
            {ACCENT_IDS.map((id) => {
                const shades = ACCENTS[id][mode];
                return (
                    <button key={id} type="button" role="radio" aria-checked={id === value} aria-label={ACCENTS[id].name} className={styles.paletteItem} onClick={() => onChange(id)}>
                        <span className={styles.accentDisc} style={{ background: `linear-gradient(45deg, ${shades.fill}, ${shades.bright})`, boxShadow: `0 6px 14px -6px ${shades.fill}` }} />
                        <span className={styles.swatchName}>{ACCENTS[id].short ?? ACCENTS[id].name}</span>
                    </button>
                );
            })}
        </div>
    );
}

const ENGINES: { id: Engine; name: string; hint: string }[] = [
    { id: 'liquid', name: 'Liquid', hint: 'Glass that flows' },
    { id: 'static', name: 'Static', hint: 'Solid and calm' },
];

/** A tiny page in each look, in your mode and colours: the liquid with panes of glass, or the calm page with its hero card. */
function EnginePicture({ engine, palette, accent, mode }: { engine: Engine; palette: (typeof COLOR_PALETTES)[number]; accent: AccentId; mode: 'light' | 'dark' }) {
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
    const n = STATIC_NEUTRALS[mode];
    const a = ACCENTS[accent][mode];
    const card = { background: mode === 'dark' ? n.raised : n.card, border: `1px solid ${n.border}`, boxShadow: mode === 'dark' ? 'none' : '0 1px 2px rgba(23,20,15,0.06), 0 6px 14px rgba(23,20,15,0.06)' };
    return (
        <span className={styles.enginePicture} style={{ background: n.bg }}>
            <span className={styles.pictureHero} style={{ background: `linear-gradient(45deg, ${a.fill}, ${a.bright})`, boxShadow: `0 8px 18px -8px ${a.fill}` }} />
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
 * Everything about how SplitIT looks, in Settings and behind the appearance button alike: the look
 * (Liquid or Static), light or dark, and that look's own colour. There is no Calm switch any more:
 * Static is the calm choice, and the system's reduced motion is still honoured.
 */
export function AppearanceControls() {
    const { palette, setPalette, glass, engine, setEngine, accent, setAccent, theme } = useThemeContext();
    const current = COLOR_PALETTES.find((entry) => entry.id === palette) ?? COLOR_PALETTES[0];
    const solid = engine === 'static';
    const shades = ACCENTS[accent][theme];
    return (
        <div className={styles.stack}>
            <section className={styles.engineArea}>
                <h4 className={styles.stackLabel}>Look</h4>
                <div className={styles.engineRow} role="radiogroup" aria-label="Look">
                    {ENGINES.map((option) => (
                        <button key={option.id} type="button" role="radio" aria-checked={option.id === engine} aria-label={`${option.name}: ${option.hint}`} className={styles.engineCard} data-glass="reg" onClick={() => setEngine(option.id)}>
                            <EnginePicture engine={option.id} palette={current} accent={accent} mode={theme} />
                            <span className={styles.engineName}>{option.name}</span>
                            <span className={styles.engineHint}>{option.hint}</span>
                        </button>
                    ))}
                </div>
            </section>

            <div className={styles.controls}>
                <div className={styles.preview} aria-hidden="true">
                    <i data-drop className={styles.previewDrop} style={solid ? { background: `linear-gradient(45deg, ${shades.fill}, ${shades.bright})` } : undefined} />
                    <span className={styles.previewName}>{solid ? ACCENTS[accent].name : current.name}</span>
                    <span className={styles.previewGlass}>{solid ? 'Static' : `${GLASS_LABELS[glass].name} glass`}</span>
                </div>

                <div className={styles.modeArea}>
                    <ThemeModeSwitch />
                </div>

                {solid ? (
                    <section className={`${styles.colourArea} ${styles.colourAreaFull}`}>
                        <h4 className={styles.stackLabel}>Accent</h4>
                        <div className={styles.paletteCard} data-glass="reg">
                            <AccentPicker value={accent} onChange={setAccent} mode={theme} />
                        </div>
                        <p className={styles.stackHint}>One colour for what you can do, on a calm page. It stays until you change it.</p>
                    </section>
                ) : (
                    <>
                        <section className={styles.glassArea}>
                            <h4 className={styles.stackLabel}>Kind of glass</h4>
                            <GlassPicker />
                            <p className={styles.stackHint}>{GLASS_LABELS[glass].hint}</p>
                        </section>

                        <section className={styles.colourArea}>
                            <h4 className={styles.stackLabel}>Your colour</h4>
                            <div className={styles.paletteCard} data-glass="reg">
                                <PalettePicker value={palette} onChange={setPalette} />
                            </div>
                        </section>
                    </>
                )}
            </div>
        </div>
    );
}

/**
 * One tap opens everything about how SplitIT looks.
 * The button itself previews the palette you're on.
 */
export default function ThemeSelector({ size = 44 }: { size?: number }) {
    const { theme, palette, engine, accent } = useThemeContext();
    const [open, setOpen] = useState(false);
    const current = COLOR_PALETTES.find((entry) => entry.id === palette) ?? COLOR_PALETTES[0];
    const shades = ACCENTS[accent][theme];
    // The button previews the look you're on: your palette's colours, or Static's accent.
    const disc = engine === 'static' ? `conic-gradient(from 210deg, ${shades.fill}, ${shades.bright}, ${shades.fill})` : `conic-gradient(from 210deg, ${current.swatches[0]}, ${current.swatches[1]}, ${current.swatches[2]}, ${current.swatches[0]})`;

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
