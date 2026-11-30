/**
 * What lies behind every screen. Liquid: the liquid itself, which never scrolls; the glass above it
 * moves. Static: a calm page with a faint glow of the accent from the top, drawn once and never again.
 */
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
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

function StaticWall() {
    const { tokens } = useLook();
    const dark = tokens.mode === 'dark';
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: tokens.bg }]} pointerEvents="none">
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
                <Defs>
                    <RadialGradient id="static-glow" cx="50%" cy="0%" rx="85%" ry="42%" fx="50%" fy="0%">
                        <Stop offset="0" stopColor={tokens.accent2} stopOpacity={dark ? 0.2 : 0.14} />
                        <Stop offset="0.55" stopColor={tokens.accent2} stopOpacity={dark ? 0.06 : 0.04} />
                        <Stop offset="1" stopColor={tokens.accent2} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#static-glow)" />
            </Svg>
        </View>
    );
}
