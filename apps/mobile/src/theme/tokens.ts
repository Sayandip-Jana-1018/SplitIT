/**
 * Every colour the app uses. In Liquid, from one palette's hue, the same way the website's
 * stylesheets do (src/styles/themes/dark.css, light.css): each palette is one hue run at different
 * depths. In Static, the same palette: its accent as it is, its page as tinted neutrals (src/lib/static/look.ts).
 */
import { GLASS_THEMES, oklchToSrgb, type GlassMode, type PaletteId, type Rgb } from '@shared/glass/palette';
import { staticNeutrals, withAlpha } from '@shared/static/look';

/** How the app is drawn: liquid glass, or solid cards on a calm page. */
export type Engine = 'liquid' | 'static';

export interface Tokens {
    engine: Engine;
    mode: GlassMode;
    bg: string;
    fg: string;
    fg2: string;
    fg3: string;
    muted: string;
    border: string;
    borderStrong: string;
    /** Words and icons that should read as the palette's colour. */
    accentText: string;
    /** Quiet words, and words in your colour, that sit straight on the liquid: strong enough for its colours to pass under them. */
    onLiquid: string;
    accentOnLiquid: string;
    /** A chat bubble's ground: the liquid flows right behind it, with no pane of glass between. */
    bubble: string;
    /** A filled button's colour, and the words on it. */
    accent: string;
    /** Where a filled button's colour runs to: the accent itself, or a blend's second hue. */
    accent2: string;
    onAccent: string;
    moneyIn: string;
    moneyOut: string;
    danger: string;
    chip: string;
    /** A soft shadow behind words that sit straight on the liquid. */
    inkShadow: string;
    /** Static's surfaces: a card, one floating above the rest, and a control inside a card. */
    card: string;
    raised: string;
    inset: string;
    /** A soft wash of the accent: a chosen chip's ground, an icon's tile, a glow. */
    accentSoft: string;
    /** Static's shadows, as CSS box shadows: a card's, a floating surface's, a filled button's glow. */
    shadowCard: string;
    shadowRaised: string;
    shadowGlow: string;
    swatch: (paletteId: PaletteId) => string;
    /** A swatch's colours: one, or a blend's three. */
    swatchStops: (paletteId: PaletteId) => string[];
    /** A tick that shows on that swatch. */
    swatchInk: (paletteId: PaletteId) => string;
}

export function rgbString([r, g, b]: Rgb, alpha = 1): string {
    const to255 = (v: number) => Math.round(v * 255);
    return alpha >= 1 ? `rgb(${to255(r)},${to255(g)},${to255(b)})` : `rgba(${to255(r)},${to255(g)},${to255(b)},${alpha})`;
}

function luminance([r, g, b]: Rgb): number {
    const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function tokensFor(paletteId: PaletteId, mode: GlassMode): Tokens {
    const { h, c, l } = GLASS_THEMES[paletteId];
    const ok = (L: number, C: number, alpha = 1) => rgbString(oklchToSrgb(L, C * c, h), alpha);
    const fill = oklchToSrgb(l, 0.2 * c, h);
    // Light fills (Sky, Lagoon, Lime…) carry dark words, as on the web.
    const onAccent = luminance(fill) > 0.36 ? ok(0.2, 0.05) : '#ffffff';
    const swatch = (id: PaletteId) => {
        const theme = GLASS_THEMES[id];
        return rgbString(oklchToSrgb(theme.l, 0.2 * theme.c, theme.h));
    };
    const swatchStops = (id: PaletteId) => {
        const theme = GLASS_THEMES[id];
        if (!theme.blend) return [swatch(id)];
        const { base, blobs } = theme.blend;
        return [rgbString(oklchToSrgb(0.3, base.c, base.h)), swatch(id), rgbString(oklchToSrgb(blobs[0].l, blobs[0].c, blobs[0].h))];
    };
    const swatchInk = (id: PaletteId) => {
        const theme = GLASS_THEMES[id];
        return luminance(oklchToSrgb(theme.l, 0.2 * theme.c, theme.h)) > 0.36 ? '#1b1b22' : '#ffffff';
    };
    // The same sheen the glass gives a blend's filled buttons (glassPalette's acc2).
    const accent2 = GLASS_THEMES[paletteId].blend ? rgbString(oklchToSrgb(l - 0.07, 0.2 * c, h - 14)) : rgbString(fill);

    // Static's own fields, unused by the glass but kept sensible.
    const liquidExtras = {
        engine: 'liquid' as const,
        card: mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)',
        raised: mode === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.7)',
        inset: mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.42)',
        accentSoft: rgbString(fill, mode === 'dark' ? 0.22 : 0.16),
        shadowCard: 'none',
        shadowRaised: 'none',
        shadowGlow: 'none',
    };

    if (mode === 'dark') {
        return {
            ...liquidExtras,
            mode,
            bg: ok(0.13, 0.04),
            fg: '#ffffff',
            fg2: 'rgba(255,255,255,0.86)',
            fg3: 'rgba(255,255,255,0.82)',
            muted: 'rgba(255,255,255,0.78)',
            border: 'rgba(255,255,255,0.14)',
            borderStrong: 'rgba(255,255,255,0.24)',
            accentText: ok(0.86, 0.1),
            onLiquid: '#ffffff',
            accentOnLiquid: ok(0.985, 0.014),
            bubble: ok(0.19, 0.055, 0.78),
            accent: rgbString(fill),
            accent2,
            onAccent,
            moneyIn: ok(0.92, 0.09),
            moneyOut: 'rgba(255,255,255,0.88)',
            // Lighter than the website's rose, so it still reads on violet glass.
            danger: 'rgb(255,128,148)',
            chip: 'rgba(255,255,255,0.08)',
            inkShadow: 'rgba(0,0,0,0.6)',
            swatch,
            swatchStops,
            swatchInk,
        };
    }
    return {
        ...liquidExtras,
        mode,
        bg: ok(0.955, 0.022),
        fg: ok(0.2, 0.05),
        fg2: ok(0.28, 0.05, 0.9),
        fg3: ok(0.29, 0.05, 0.9),
        muted: ok(0.31, 0.05, 0.88),
        border: ok(0.25, 0.04, 0.16),
        borderStrong: ok(0.25, 0.04, 0.26),
        accentText: ok(0.42, 0.19),
        onLiquid: ok(0.22, 0.05),
        accentOnLiquid: ok(0.27, 0.14),
        bubble: 'rgba(255,255,255,0.66)',
        accent: rgbString(fill),
        accent2,
        onAccent,
        moneyIn: ok(0.42, 0.17),
        moneyOut: ok(0.3, 0.05, 0.88),
        danger: 'rgb(225,29,72)',
        chip: 'rgba(255,255,255,0.42)',
        inkShadow: 'rgba(255,255,255,0.0)',
        swatch,
        swatchStops,
        swatchInk,
    };
}

/**
 * Static: solid cards over the liquid frozen still, in exactly Liquid's colours. The page, cards
 * and words are neutrals with a whisper of the palette's hue (src/lib/static/look.ts); the accent,
 * its words and the words on it are Liquid's own, so switching looks never changes the colour.
 */
export function staticTokensFor(paletteId: PaletteId, mode: GlassMode): Tokens {
    const n = staticNeutrals(paletteId, mode);
    const liquid = tokensFor(paletteId, mode);
    const { h, c, l } = GLASS_THEMES[paletteId];
    const fill = oklchToSrgb(l, 0.2 * c, h);
    const dark = mode === 'dark';
    return {
        ...liquid,
        engine: 'static',
        bg: n.bg,
        fg: n.fg,
        fg2: n.fg2,
        fg3: n.fg3,
        muted: n.muted,
        border: n.border,
        borderStrong: n.borderStrong,
        moneyIn: n.moneyIn,
        moneyOut: n.moneyOut,
        danger: n.danger,
        chip: n.inset,
        onLiquid: n.fg2,
        accentOnLiquid: liquid.accentText,
        bubble: n.inset,
        inkShadow: 'transparent',
        card: n.card,
        raised: n.raised,
        inset: n.inset,
        accentSoft: rgbString(fill, dark ? 0.22 : 0.14),
        // Light: a crisp contact shadow under a wide soft one, tinted with the page. Dark: depth comes
        // from lighter surfaces and a hairline of light along the top, as shadows vanish on black.
        shadowCard: dark ? 'inset 0px 1px 0px rgba(255,255,255,0.06)' : `0px 1px 2px ${withAlpha(n.fg, 0.06)}, 0px 10px 26px ${withAlpha(n.fg, 0.07)}`,
        shadowRaised: dark ? 'inset 0px 1px 0px rgba(255,255,255,0.08), 0px 18px 40px rgba(0,0,0,0.5)' : `0px 2px 4px ${withAlpha(n.fg, 0.05)}, 0px 18px 44px ${withAlpha(n.fg, 0.13)}`,
        shadowGlow: `0px 10px 24px ${rgbString(fill, dark ? 0.4 : 0.34)}`,
    };
}
