/**
 * Appearance: the look of the whole app. First the engine, Liquid or Static, each shown as a
 * small live picture of Home in your mode and colour; then light or dark; then that engine's own
 * colour: 16 palettes and a kind of glass for Liquid, 8 accents for Static. Every choice is saved
 * and stays until it is changed. Changing engine spreads from your finger (Reveal).
 */
import { router } from 'expo-router';
import { Check, X } from 'lucide-react-native';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { GLASS_THEMES, isBlend, PALETTE_NAMES, type PaletteId } from '@shared/glass/palette';
import { GLASS_LABELS, GLASS_STYLE_IDS } from '@shared/glass/styles';
import { ACCENT_IDS, ACCENTS, STATIC_NEUTRALS, type AccentId } from '@shared/static/look';
import { useGlass } from '~/glass/GlassProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook, type Engine, type ModePreference } from '~/theme/ThemeProvider';
import { staticTokensFor, tokensFor } from '~/theme/tokens';
import { GlassButton, tap } from '~/ui/GlassButton';
import { useReveal } from '~/ui/Reveal';
import { Screen } from '~/ui/Screen';
import { Segmented } from '~/ui/Segmented';
import { Text } from '~/ui/Text';

const MODES: { id: ModePreference; label: string }[] = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
];

const ENGINES: { id: Engine; name: string; hint: string }[] = [
    { id: 'liquid', name: 'Liquid', hint: 'Glass that flows' },
    { id: 'static', name: 'Static', hint: 'Solid and calm' },
];

/** One colour's circle: flat, or a blend's three hues running into each other. */
function Swatch({ id, selected }: { id: PaletteId; selected: boolean }) {
    const { tokens } = useLook();
    const stops = tokens.swatchStops(id);
    return (
        <View
            style={{
                width: 46,
                height: 46,
                borderRadius: 23,
                backgroundColor: stops[0],
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: selected ? 3 : 1,
                borderColor: selected ? tokens.fg : tokens.border,
                overflow: 'hidden',
            }}
        >
            {stops.length > 1 ? (
                <Svg width={46} height={46} style={{ position: 'absolute', left: -1, top: -1 }}>
                    <Defs>
                        <LinearGradient id={`swatch-${id}`} x1="0" y1="0" x2="1" y2="1">
                            {stops.map((colour, index) => (
                                <Stop key={index} offset={index / (stops.length - 1)} stopColor={colour} />
                            ))}
                        </LinearGradient>
                    </Defs>
                    <Circle cx={23} cy={23} r={23} fill={`url(#swatch-${id})`} />
                </Svg>
            ) : null}
            {selected ? <Check size={20} color={tokens.swatchInk(id)} strokeWidth={3} /> : null}
        </View>
    );
}

function Palettes({ ids }: { ids: PaletteId[] }) {
    const look = useLook();
    return (
        <GlassSurface style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingVertical: 14, paddingHorizontal: 6, rowGap: 14 }}>
            {ids.map((id) => {
                const selected = id === look.paletteId;
                return (
                    <Pressable
                        key={id}
                        accessibilityRole="radio"
                        accessibilityLabel={PALETTE_NAMES[id]}
                        accessibilityState={{ selected }}
                        onPress={() => {
                            tap();
                            look.setPalette(id);
                        }}
                        style={{ width: '25%', alignItems: 'center', gap: 6 }}
                    >
                        <Swatch id={id} selected={selected} />
                        <Text variant="caption" weight={selected ? 'bold' : 'medium'} tone={selected ? 'primary' : 'secondary'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ paddingHorizontal: 2 }}>
                            {PALETTE_NAMES[id]}
                        </Text>
                    </Pressable>
                );
            })}
        </GlassSurface>
    );
}

/** Static's eight accents: each a disc running from its fill to its bright, named beneath. */
function Accents() {
    const look = useLook();
    const { tokens, mode } = look;
    return (
        <GlassSurface style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingVertical: 16, paddingHorizontal: 6, rowGap: 16 }}>
            {ACCENT_IDS.map((id: AccentId) => {
                const selected = id === look.accentId;
                const shades = ACCENTS[id][mode];
                return (
                    <Pressable
                        key={id}
                        accessibilityRole="radio"
                        accessibilityLabel={ACCENTS[id].name}
                        accessibilityState={{ selected }}
                        onPress={() => {
                            tap();
                            look.setAccent(id);
                        }}
                        style={{ width: '25%', alignItems: 'center', gap: 7 }}
                    >
                        <View style={{ width: 52, height: 52, borderRadius: 26, padding: 3, borderWidth: 2, borderColor: selected ? tokens.fg : 'transparent' }}>
                            <View style={{ flex: 1, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: `0px 4px 10px ${shades.fill}55` }}>
                                <Svg width={42} height={42} style={{ position: 'absolute' }}>
                                    <Defs>
                                        <LinearGradient id={`accent-${id}`} x1="0" y1="1" x2="1" y2="0">
                                            <Stop offset="0" stopColor={shades.fill} />
                                            <Stop offset="1" stopColor={shades.bright} />
                                        </LinearGradient>
                                    </Defs>
                                    <Circle cx={21} cy={21} r={21} fill={`url(#accent-${id})`} />
                                </Svg>
                                {selected ? <Check size={19} color={shades.onFill} strokeWidth={3} /> : null}
                            </View>
                        </View>
                        <Text variant="caption" weight={selected ? 'bold' : 'medium'} tone={selected ? 'primary' : 'secondary'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ paddingHorizontal: 2 }}>
                            {ACCENTS[id].short ?? ACCENTS[id].name}
                        </Text>
                    </Pressable>
                );
            })}
        </GlassSurface>
    );
}

/** A tiny Home in Liquid: your palette's liquid, panes of glass, a coin and the tab bar. */
function LiquidPicture() {
    const { paletteId, mode } = useLook();
    const t = tokensFor(paletteId, mode);
    const pane = mode === 'dark' ? { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.42)' } : { backgroundColor: 'rgba(255,255,255,0.42)', borderColor: 'rgba(255,255,255,0.85)' };
    const line = mode === 'dark' ? 'rgba(255,255,255,0.85)' : t.fg;
    return (
        <View style={{ flex: 1 }}>
            <Svg style={{ position: 'absolute', left: 0, top: 0 }} width="100%" height="100%">
                <Defs>
                    <LinearGradient id="liquid-base" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={t.bg} />
                        <Stop offset="1" stopColor={t.bg} />
                    </LinearGradient>
                    <RadialGradient id="liquid-a" cx="20%" cy="25%" r="60%">
                        <Stop offset="0" stopColor={t.accent} stopOpacity={0.95} />
                        <Stop offset="1" stopColor={t.accent} stopOpacity={0} />
                    </RadialGradient>
                    <RadialGradient id="liquid-b" cx="85%" cy="80%" r="65%">
                        <Stop offset="0" stopColor={t.accent2} stopOpacity={0.9} />
                        <Stop offset="1" stopColor={t.accent2} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#liquid-base)" />
                <Rect width="100%" height="100%" fill="url(#liquid-a)" />
                <Rect width="100%" height="100%" fill="url(#liquid-b)" />
            </Svg>
            <View style={{ alignItems: 'center', paddingTop: 14, gap: 9 }}>
                <View style={[{ width: 58, height: 58, borderRadius: 29, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }, pane]}>
                    <View style={{ width: 22, height: 3, borderRadius: 2, backgroundColor: line, opacity: 0.6 }} />
                    <View style={{ width: 30, height: 5, borderRadius: 3, backgroundColor: line }} />
                </View>
                <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, alignSelf: 'stretch' }}>
                    <View style={[{ flex: 1, height: 24, borderRadius: 9, borderWidth: 1 }, pane]} />
                    <View style={[{ flex: 1, height: 24, borderRadius: 9, borderWidth: 1 }, pane]} />
                </View>
            </View>
            <View style={[{ position: 'absolute', left: 16, right: 16, bottom: 10, height: 18, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, pane]}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.accent }} />
            </View>
        </View>
    );
}

/** A tiny Home in Static: the calm page, the hero card in your accent, cards and the tab bar. */
function StaticPicture() {
    const { accentId, paletteId, mode } = useLook();
    const t = staticTokensFor(accentId, paletteId, mode);
    const card = { backgroundColor: mode === 'dark' ? t.raised : t.card, borderColor: t.border, borderWidth: 1, boxShadow: t.shadowCard };
    return (
        <View style={{ flex: 1, backgroundColor: STATIC_NEUTRALS[mode].bg }}>
            <View style={{ paddingTop: 14, paddingHorizontal: 12, gap: 8 }}>
                <View style={{ width: 46, height: 5, borderRadius: 3, backgroundColor: t.fg, alignSelf: 'center' }} />
                <View style={{ height: 50, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 4, boxShadow: t.shadowGlow }}>
                    <Svg style={{ position: 'absolute' }} width="100%" height="100%">
                        <Defs>
                            <LinearGradient id="static-hero" x1="0" y1="1" x2="1" y2="0">
                                <Stop offset="0" stopColor={t.accent} />
                                <Stop offset="1" stopColor={t.accent2} />
                            </LinearGradient>
                        </Defs>
                        <Rect width="100%" height="100%" fill="url(#static-hero)" />
                    </Svg>
                    <View style={{ width: 20, height: 3, borderRadius: 2, backgroundColor: t.onAccent, opacity: 0.6 }} />
                    <View style={{ width: 40, height: 6, borderRadius: 3, backgroundColor: t.onAccent }} />
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                    <View style={[{ flex: 1, height: 24, borderRadius: 9 }, card]} />
                    <View style={[{ flex: 1, height: 24, borderRadius: 9 }, card]} />
                </View>
            </View>
            <View style={[{ position: 'absolute', left: 16, right: 16, bottom: 10, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, card]}>
                <View style={{ width: 18, height: 9, borderRadius: 5, backgroundColor: t.accentSoft }} />
            </View>
        </View>
    );
}

function EngineCard({ engine, onChoose }: { engine: (typeof ENGINES)[number]; onChoose: (next: Engine, event: GestureResponderEvent) => void }) {
    const look = useLook();
    const { tokens } = look;
    const selected = look.engine === engine.id;
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={`${engine.name}: ${engine.hint}`}
            accessibilityState={{ selected }}
            onPress={(event) => onChoose(engine.id, event)}
            style={{ flex: 1 }}
        >
            <GlassSurface radius={26} style={{ padding: 6, gap: 10, borderWidth: 2, borderColor: selected ? tokens.accentText : 'transparent' }}>
                <View style={{ height: 150, borderRadius: 20, overflow: 'hidden' }}>{engine.id === 'liquid' ? <LiquidPicture /> : <StaticPicture />}</View>
                <View style={{ alignItems: 'center', gap: 2, paddingBottom: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {selected ? (
                            <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: tokens.accent, alignItems: 'center', justifyContent: 'center' }}>
                                <Check size={12} color={tokens.onAccent} strokeWidth={3.2} />
                            </View>
                        ) : null}
                        <Text variant="heading">{engine.name}</Text>
                    </View>
                    <Text variant="caption" tone="secondary" numberOfLines={1}>
                        {engine.hint}
                    </Text>
                </View>
            </GlassSurface>
        </Pressable>
    );
}

export default function Appearance() {
    const look = useLook();
    const { fps } = useGlass();
    const reveal = useReveal();
    const { tokens } = look;
    const palettes = Object.keys(GLASS_THEMES) as PaletteId[];

    /** The page colour a look would have, for the circle that spreads it. */
    const pageOf = (engine: Engine, mode: 'light' | 'dark') => (engine === 'static' ? STATIC_NEUTRALS[mode].bg : tokensFor(look.paletteId, mode).bg);

    const chooseEngine = (next: Engine, event: GestureResponderEvent) => {
        if (next === look.engine) return;
        tap();
        reveal(event.nativeEvent.pageX, event.nativeEvent.pageY, pageOf(next, look.mode), () => look.setEngine(next));
    };

    return (
        <Screen tabBar={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="title" onLiquid accessibilityRole="header" accessibilityLabel="Appearance">
                    Your{' '}
                    <Text variant="title" tone="accent">
                        look
                    </Text>
                </Text>
                <View style={{ position: 'absolute', right: 0 }}>
                    <GlassButton kind="thin" contentStyle={{ width: 42, height: 42 }} accessibilityLabel="Close" onPress={() => router.back()}>
                        <X size={20} color={tokens.fg} />
                    </GlassButton>
                </View>
            </View>

            <View style={{ gap: 10 }}>
                <Text variant="eyebrow" tone="secondary" onLiquid>
                    Look
                </Text>
                <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 12 }}>
                    {ENGINES.map((engine) => (
                        <EngineCard key={engine.id} engine={engine} onChoose={chooseEngine} />
                    ))}
                </View>
            </View>

            <View style={{ gap: 10 }}>
                <Text variant="eyebrow" tone="secondary" onLiquid>
                    Mode
                </Text>
                <Segmented options={MODES} value={look.preference} onChange={look.setPreference} />
            </View>

            {look.solid ? (
                <View style={{ gap: 10 }}>
                    <Text variant="eyebrow" tone="secondary">
                        Accent
                    </Text>
                    <Accents />
                    <Text variant="caption" tone="secondary" style={{ maxWidth: 300, alignSelf: 'center' }}>
                        One colour for what you can do, on a calm page. It stays until you change it.
                    </Text>
                </View>
            ) : (
                <>
                    <View style={{ gap: 10 }}>
                        <Text variant="eyebrow" tone="secondary" onLiquid>
                            Colour
                        </Text>
                        <Palettes ids={palettes.filter((id) => !isBlend(id))} />
                    </View>

                    <View style={{ gap: 10 }}>
                        <Text variant="eyebrow" tone="secondary" onLiquid>
                            Blends
                        </Text>
                        <Text variant="caption" tone="secondary" onLiquid style={{ maxWidth: 300, alignSelf: 'center' }}>
                            Two or three colours drifting into each other behind the glass. Words stay in one colour, so everything still reads.
                        </Text>
                        <Palettes ids={palettes.filter((id) => isBlend(id))} />
                    </View>

                    <View style={{ gap: 10 }}>
                        <Text variant="eyebrow" tone="secondary" onLiquid>
                            Glass
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
                            {GLASS_STYLE_IDS.map((id) => {
                                const selected = id === look.glassStyle;
                                return (
                                    <Pressable
                                        key={id}
                                        accessibilityRole="radio"
                                        accessibilityState={{ selected }}
                                        onPress={() => {
                                            tap();
                                            look.setGlassStyle(id);
                                        }}
                                        style={{ width: '47%' }}
                                    >
                                        {/* One size for every card, whatever its hint's length: two lines are kept for each. */}
                                        <GlassSurface glassStyle={id} radius={22} style={{ height: 108, paddingHorizontal: 12, gap: 4, alignItems: 'center', justifyContent: 'center', borderWidth: selected ? 2 : 0, borderColor: tokens.accentText }}>
                                            <Text variant="heading" numberOfLines={1}>
                                                {GLASS_LABELS[id].name}
                                            </Text>
                                            <Text variant="caption" tone="secondary" numberOfLines={2} style={{ minHeight: 32 }}>
                                                {GLASS_LABELS[id].hint}
                                            </Text>
                                        </GlassSurface>
                                    </Pressable>
                                );
                            })}
                        </View>
                        {look.calm ? null : (
                            <Text variant="caption" tone="muted" onLiquid tabular>
                                The liquid moves {fps} times a second now, fewer if your phone gets busy, and rests while you read.
                            </Text>
                        )}
                    </View>
                </>
            )}
        </Screen>
    );
}
