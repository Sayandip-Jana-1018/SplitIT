/**
 * What lies behind every screen. Liquid: the liquid itself, which never scrolls; the glass above it
 * moves. Static: the same colours frozen still in soft pools, drawn once and never again.
 */
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { meshColours } from '@shared/static/look';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useLook } from '~/theme/ThemeProvider';
import { effects } from './effects';
import { useGlass } from './GlassProvider';

export function LiquidWall() {
    const { solid } = useLook();
    return solid ? <StaticWall /> : <Liquid />;
}

function Liquid() {
    const { tokens } = useLook();
    const { liquid: uniforms } = useGlass();
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: tokens.bg }]} pointerEvents="none">
            <Canvas style={StyleSheet.absoluteFill}>
                <Fill>
                    <Shader source={effects().liquid} uniforms={uniforms} />
                </Fill>
            </Canvas>
        </View>
    );
}

/** Where the frozen liquid's three pools sit, how wide, and how strong in light and dark. */
const POOLS = [
    { cx: '12%', cy: '6%', rx: '78%', ry: '40%', light: 0.34, dark: 0.42 },
    { cx: '100%', cy: '42%', rx: '70%', ry: '36%', light: 0.26, dark: 0.32 },
    { cx: '4%', cy: '96%', rx: '82%', ry: '38%', light: 0.24, dark: 0.3 },
] as const;

/**
 * Static's page: the liquid frozen still. The same colours it flows with lie in three soft pools
 * (src/lib/static/look.ts meshColours), drawn once, so switching from Liquid keeps the app's colour
 * and only the motion and the glass go.
 */
function StaticWall() {
    const { tokens, paletteId } = useLook();
    const { width, height } = useWindowDimensions();
    const colours = meshColours(paletteId);
    const dark = tokens.mode === 'dark';
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: tokens.bg }]} pointerEvents="none">
            <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
                <Defs>
                    {POOLS.map((pool, index) => (
                        <RadialGradient key={index} id={`static-pool-${index}`} cx={pool.cx} cy={pool.cy} rx={pool.rx} ry={pool.ry} fx={pool.cx} fy={pool.cy}>
                            <Stop offset="0" stopColor={colours[index]} stopOpacity={dark ? pool.dark : pool.light} />
                            <Stop offset="0.6" stopColor={colours[index]} stopOpacity={(dark ? pool.dark : pool.light) * 0.3} />
                            <Stop offset="1" stopColor={colours[index]} stopOpacity={0} />
                        </RadialGradient>
                    ))}
                </Defs>
                {POOLS.map((_, index) => (
                    <Rect key={index} x="0" y="0" width={width} height={height} fill={`url(#static-pool-${index})`} />
                ))}
            </Svg>
        </View>
    );
}
