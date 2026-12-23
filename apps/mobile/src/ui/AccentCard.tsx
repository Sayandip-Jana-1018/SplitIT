/**
 * The bold card in the palette's accent: Static's hero on Home, and the home-screen widget as the
 * app shows it (modules/home-widget draws the real one the same way). Its colour runs from the
 * accent's fill to its sheen, a pool of the palette's second colour glows in the far corner, a soft
 * light falls from the near one, and fine rings echo the coin.
 *
 * The colour is drawn at the card's measured size: on Android a drawing sized "100%" took the
 * card's size from before its words were laid out, and covered only part of it.
 */
import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { meshColours } from '@shared/static/look';
import { useLook } from '~/theme/ThemeProvider';

export function AccentCard({ children, radius = 30, contentStyle }: { children: ReactNode; radius?: number; contentStyle?: StyleProp<ViewStyle> }) {
    const { tokens, paletteId } = useLook();
    const [box, setBox] = useState({ width: 0, height: 0 });
    const id = useId().replace(/[^\w-]/g, '');
    const [, pool] = meshColours(paletteId);
    const laidOut = (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    return (
        <View style={{ borderRadius: radius, backgroundColor: tokens.accent, boxShadow: tokens.shadowGlow }}>
            <View onLayout={laidOut} style={[{ borderRadius: radius, overflow: 'hidden', alignItems: 'center' }, contentStyle]}>
                {box.width > 0 ? (
                    <Svg style={StyleSheet.absoluteFill} width={box.width} height={box.height}>
                        <Defs>
                            <LinearGradient id={`${id}-fill`} x1="0" y1="1" x2="1" y2="0">
                                <Stop offset="0" stopColor={tokens.accent} />
                                <Stop offset="1" stopColor={tokens.accent2} />
                            </LinearGradient>
                            <RadialGradient id={`${id}-pool`} cx="100%" cy="0%" rx="70%" ry="80%" fx="100%" fy="0%">
                                <Stop offset="0" stopColor={pool} stopOpacity={0.55} />
                                <Stop offset="1" stopColor={pool} stopOpacity={0} />
                            </RadialGradient>
                            <RadialGradient id={`${id}-light`} cx="8%" cy="0%" rx="52%" ry="80%" fx="8%" fy="0%">
                                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.24} />
                                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                            </RadialGradient>
                        </Defs>
                        <Rect width={box.width} height={box.height} fill={`url(#${id}-fill)`} />
                        <Rect width={box.width} height={box.height} fill={`url(#${id}-pool)`} />
                        <Rect width={box.width} height={box.height} fill={`url(#${id}-light)`} />
                        {[46, 84, 122, 160].map((r, index) => (
                            <Circle key={r} cx={box.width * 0.92} cy={box.height * 0.14} r={r} fill="none" stroke={tokens.onAccent} strokeOpacity={0.16 - index * 0.03} strokeWidth={1.2} />
                        ))}
                    </Svg>
                ) : null}
                {children}
            </View>
        </View>
    );
}

/**
 * A button's ground on the card: a wash away from its words, dark under white ones and light under
 * dark ones, so they read better on it than on the card itself (the website's --hero-wash).
 */
export const onCard = (ink: string, pressed = false) => (ink === '#ffffff' ? `rgba(0,0,0,${pressed ? 0.24 : 0.14})` : `rgba(255,255,255,${pressed ? 0.34 : 0.22})`);
