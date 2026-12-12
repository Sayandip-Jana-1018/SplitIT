import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CSSProperties, ReactNode } from 'react';
import { ImageResponse } from 'next/og';
import { LOGO_GOLD, LOGO_RUPEE, LOGO_VIEWBOX } from '@/lib/brand';
import { GLASS_THEMES, glassPalette, isGlassPalette, oklchToSrgb, DEFAULT_GLASS_PALETTE, type Rgb } from '@/lib/glass/palette';
import { dayRange, percentWords, recapCategoryName, recapCounts, recapFacts, shortCategories, type TripRecap } from '@/lib/recap';
import { groupSymbol } from '@/lib/recapIcons';

/**
 * The trip recap's picture to share (docs/mobile/ROADMAP.md, Phase 7 step 2): one portrait card,
 * drawn on the server in the sharer's own palette. It tells the trip and not the person, so your
 * own share is never in it; with amounts hidden, no rupee figure is drawn at all, rather than drawn
 * and covered.
 *
 * Nothing leaves the server to draw it. The library fetches a font from Google for any letter its
 * own fonts lack (sending the letters), and emoji from another server, so every word goes through
 * `drawable` first, and a group's emoji is drawn as a shape (recapIcons.ts).
 */
export const PICTURE = { width: 1080, height: 1440 } as const;

const FONT = 'Plus Jakarta Sans';
const fontFile = (name: string) => readFile(join(process.cwd(), 'src/app/fonts', name));
let fonts: Promise<{ name: string; data: Buffer; weight: 500 | 800; style: 'normal' }[]> | null = null;
/** Read once; a failed read is tried again next time. */
function pictureFonts() {
    fonts ??= Promise.all([fontFile('PlusJakartaSans-Medium.ttf'), fontFile('PlusJakartaSans-ExtraBold.ttf')])
        .then(([medium, bold]) => [
            { name: FONT, data: medium, weight: 500 as const, style: 'normal' as const },
            { name: FONT, data: bold, weight: 800 as const, style: 'normal' as const },
        ])
        .catch((error: unknown) => {
            fonts = null;
            throw error;
        });
    return fonts;
}

/** Emoji, skin tones and flags, and the marks that join them into one. */
const NOT_LETTERS = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}|\u{20E3}/gu;
/** What the two fonts can draw, as far as the picture needs: Latin letters of every kind, marks, ₹ and −. */
const IN_THE_FONT = /^[ -~ -¬®-ňŊ-žƠơƯưẠ-ỹ‐‒-―‘-‚“-„•…₹−]+$/;

/** The words without their emoji, if the picture can draw them; null for another script, or nothing left. */
export function drawable(text: string): string | null {
    const words = text.normalize('NFC').replace(NOT_LETTERS, '').replace(/\s+/g, ' ').trim();
    return IN_THE_FONT.test(words) ? words : null;
}

const css = ([r, g, b]: Rgb, alpha = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;

/** The logo's gold coin with the trip's symbol in place of the rupee. */
function Coin({ symbol, size, face }: { symbol: string | null; size: number; face: string }) {
    return (
        <svg width={size} height={size} viewBox={LOGO_VIEWBOX}>
            <defs>
                <linearGradient id="rim" x1="0.1" y1="0" x2="0.9" y2="1">
                    <stop offset="0" stopColor={LOGO_GOLD[0]} />
                    <stop offset="0.4" stopColor={LOGO_GOLD[1]} />
                    <stop offset="0.72" stopColor={LOGO_GOLD[2]} />
                    <stop offset="1" stopColor={LOGO_GOLD[3]} />
                </linearGradient>
            </defs>
            <circle cx="256" cy="256" r="186" fill="url(#rim)" />
            <circle cx="256" cy="256" r="150" fill={face} />
            {symbol ? <path d={symbol} fill={LOGO_GOLD[1]} transform="translate(158 158) scale(8.17)" /> : <path d={LOGO_RUPEE} fill="none" stroke={LOGO_GOLD[1]} strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
    );
}

/** As large as `most`, smaller the longer the words are so they fit the room, and never under `least`: past that they end in "…". */
const fitted = (text: string, most: number, least: number, room: number) => Math.max(least, Math.min(most, Math.floor(room / (text.length * 0.58))));

const column: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center' };
const oneLine: CSSProperties = { display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function Panel({ children, style }: { children: ReactNode; style?: CSSProperties }) {
    return <div style={{ ...column, width: '100%', borderRadius: 44, border: '2px solid rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.07)', ...style }}>{children}</div>;
}

export interface PictureOf {
    title: string;
    emoji: string;
    recap: TripRecap;
    /** Full names by id: the picture shows first names. */
    names: Record<string, string>;
    hideAmounts: boolean;
    palette?: string | null;
    money: (paise: number) => string;
}

export async function recapPicture({ title, emoji, recap, names, hideAmounts, palette, money }: PictureOf): Promise<ImageResponse> {
    const id = isGlassPalette(palette) ? palette : DEFAULT_GLASS_PALETTE;
    const pal = glassPalette(id, 'dark');
    const { h, c } = GLASS_THEMES[id];
    // The one colour for words and bars: the palette's accent, light enough to read on its dark page.
    const accent = css(oklchToSrgb(0.86, 0.11 * c, h));
    const soft = 'rgba(255,255,255,0.74)';

    const heading = drawable(title) ?? 'Our trip';
    const nameOf = (userId: string) => drawable((names[userId] ?? '').trim().split(/\s+/)[0] ?? '') ?? 'A friend';
    const facts = recapFacts({ ...recap, biggest: { ...recap.biggest, title: drawable(recap.biggest.title) ?? recapCategoryName(recap.biggest.category) } }, { nameOf, money, hideAmounts });
    const figure = hideAmounts ? `${recap.days} ${recap.days === 1 ? 'day' : 'days'}` : money(recap.total);
    const categories = shortCategories(recap);

    return new ImageResponse(
        (
            <div
                style={{
                    ...column,
                    width: '100%',
                    height: '100%',
                    justifyContent: 'space-between',
                    padding: '52px 64px 46px',
                    color: 'white',
                    fontFamily: FONT,
                    fontWeight: 500,
                    backgroundColor: css(pal.a0),
                    backgroundImage: `radial-gradient(circle at 8% 4%, ${css(pal.c1, 0.6)}, ${css(pal.c1, 0)} 52%), radial-gradient(circle at 96% 92%, ${css(pal.c2, 0.75)}, ${css(pal.c2, 0)} 56%), linear-gradient(160deg, ${css(pal.a1)}, ${css(pal.a0)})`,
                }}
            >
                <div style={{ ...column, width: '100%' }}>
                    <Coin symbol={groupSymbol(emoji)} size={136} face={css(oklchToSrgb(0.26, 0.11 * c, h))} />
                    <div style={{ ...oneLine, marginTop: 8, fontSize: fitted(heading, 82, 50, 952), fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.3 }}>{heading}</div>
                    <div style={{ display: 'flex', fontSize: 32, color: soft }}>{dayRange(recap.firstDay, recap.lastDay)}</div>
                </div>

                <Panel style={{ padding: '24px 32px 28px' }}>
                    <div style={{ display: 'flex', fontSize: 32, color: soft }}>{hideAmounts ? 'Together for' : 'Together we spent'}</div>
                    <div style={{ display: 'flex', fontSize: fitted(figure, 124, 60, 880), fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.24 }}>{figure}</div>
                    <div style={{ display: 'flex', fontSize: 32, fontWeight: 800, color: accent }}>{hideAmounts ? recapCounts(recap).split(' · ').slice(1).join(' · ') : recapCounts(recap)}</div>
                </Panel>

                <Panel style={{ padding: '26px 40px 34px', gap: 18 }}>
                    <div style={{ display: 'flex', fontSize: 32, color: soft }}>Where it went</div>
                    {categories.map((category) => (
                        <div key={category.id} style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: 10 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 32, fontWeight: 800 }}>
                                <span>{recapCategoryName(category.id)}</span>
                                <span>{percentWords(category.percent)}</span>
                            </div>
                            <div style={{ display: 'flex', width: '100%', height: 14, borderRadius: 7, background: 'rgba(255,255,255,0.12)' }}>
                                <div style={{ display: 'flex', width: `${Math.max(2, category.percent)}%`, height: 14, borderRadius: 7, background: accent }} />
                            </div>
                        </div>
                    ))}
                </Panel>

                <div style={{ display: 'flex', width: '100%', gap: 20 }}>
                    {facts.map((fact) => (
                        <Panel key={fact.label} style={{ flex: 1, width: 'auto', padding: '24px 18px 26px', borderRadius: 36, gap: 6, textAlign: 'center' }}>
                            <div style={{ ...oneLine, fontSize: 26, color: soft }}>{fact.label}</div>
                            <div style={{ ...oneLine, height: 44, lineHeight: '44px', fontSize: fitted(fact.value, 34, 25, facts.length > 2 ? 262 : 424), fontWeight: 800 }}>{fact.value}</div>
                            <div style={{ ...oneLine, fontSize: 26, fontWeight: 800, color: accent }}>{fact.note}</div>
                        </Panel>
                    ))}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 32, fontWeight: 800, letterSpacing: '-0.03em' }}>
                    <Coin symbol={null} size={44} face={css(oklchToSrgb(0.26, 0.11 * c, h))} />
                    <div style={{ display: 'flex' }}>
                        <span>Split</span>
                        <span style={{ color: accent }}>IT</span>
                    </div>
                </div>
            </div>
        ),
        { ...PICTURE, fonts: await pictureFonts(), headers: { 'Cache-Control': 'private, no-store' } },
    );
}
