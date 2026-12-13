/**
 * A coin of glass and metal, the palette's own or the finish you wear (theme/finish.ts): the website's coin shader, turning by the same rules
 * (src/lib/glass/coins.ts). Whatever is put inside it sits on its face. Inside a glass layer the
 * layer draws it; outside one it draws its own canvas.
 */
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import { useEffect, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { blendPose, coinCode, coinPose, coinReach, restingPose, type CoinKind } from '@shared/glass/coins';
import { useFinish, useFinishColours, useFinishMetal } from '~/theme/finish';
import { useLook } from '~/theme/ThemeProvider';
import { webDeps } from './deps';
import { effects } from './effects';
import { useGlass } from './GlassProvider';
import { nextOrder, useLayer } from './layer';
import { useScreenOrigin, useScreenPlace } from './origin';

interface Props {
    kind: CoinKind;
    /** The coin's diameter. */
    size: number;
    /** Keeps two coins out of step. */
    seed?: number;
    style?: StyleProp<ViewStyle>;
    children?: ReactNode;
}

export function Coin(props: Props) {
    const { solid } = useLook();
    const layer = useLayer();
    if (solid) return <Medallion {...props} />;
    return layer ? <LayeredCoin {...props} /> : <StandaloneCoin {...props} />;
}

/**
 * Static's coin: a still medallion, a solid disc ringed in the accent, or in your finish, with a fine
 * inner line, like a minted coin seen face on. Whatever is put inside sits on its face, as on the glass coin.
 */
function Medallion({ size, style, children }: Props) {
    const { tokens } = useLook();
    const finish = useFinish();
    const { flat, line } = useFinishColours(finish);
    const ring = Math.max(5, Math.round(size * 0.028));
    const inner = Math.round(size * 0.075);
    return (
        <View
            style={[
                { width: size, height: size, borderRadius: size / 2, backgroundColor: tokens.card, borderWidth: ring, borderColor: flat, boxShadow: tokens.shadowRaised, alignItems: 'center', justifyContent: 'center' },
                style,
            ]}
        >
            <View pointerEvents="none" style={{ position: 'absolute', left: inner, top: inner, right: inner, bottom: inner, borderRadius: size, borderWidth: 1, borderColor: finish === 'classic' ? tokens.border : line }} />
            {children}
        </View>
    );
}

/** Room for a slice at its furthest, a tall bill, and the shadow. */
const reachOf = (kind: CoinKind, radius: number) => radius * (coinReach(kind) + 0.24) + 14;

function LayeredCoin({ kind, size, seed = 0, style, children }: Props) {
    const layer = useLayer()!;
    const { pal, calm } = useLook();
    const metal = useFinishMetal();
    const { ref, measure, place } = useScreenPlace();
    const [order] = useState(nextOrder);
    const opacity = useSharedValue(calm ? 1 : 0);
    const radius = size / 2;

    useEffect(() => {
        opacity.set(calm ? 1 : withTiming(1, { duration: 420 }));
    }, [calm, opacity]);

    useEffect(
        () => layer.add({ kind: 'coin', order, place, measure, opacity, coin: kind, code: coinCode(kind), seed, radius, reach: reachOf(kind, radius), light: pal.light, rim: pal.rim, metal }),
        [layer, order, place, measure, opacity, kind, seed, radius, pal, metal],
    );

    return (
        <View ref={ref} onLayout={measure} style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
            {children}
        </View>
    );
}

function StandaloneCoin({ kind, size, seed = 0, style, children }: Props) {
    const { pal } = useLook();
    const metal = useFinishMetal();
    const { time, liquid, still } = useGlass();
    const { ref, measure, origin } = useScreenOrigin();
    const radius = size / 2;
    const reach = reachOf(kind, radius);
    const code = coinCode(kind);

    const uniforms = useDerivedValue(() => {
        const t = time.value;
        const [x, y] = origin.value;
        const moving = coinPose(kind, seed, t);
        const pose = still.value > 0 ? blendPose(moving, restingPose(kind, seed), still.value) : moving;
        const cx = x + radius;
        const cy = y + radius;
        return {
            ...liquid.value,
            uOrigin: [cx - reach, cy - reach],
            uC: [cx, cy, radius, pose.spin],
            uTilt: [pose.axisX, pose.axisY, pose.lean, pose.facing],
            uKind: code,
            uCut: pose.cut,
            uCutAt: pose.cutAt,
            uFade: 1,
            uDetail: 1,
            uLight: pal.light,
            uRimC: pal.rim,
            ...metal,
        };
    }, webDeps([pal, metal, kind, seed, radius, reach, code]));

    return (
        <View ref={ref} onLayout={measure} style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center', zIndex: 0 }, style]}>
            <Canvas
                style={{
                    position: 'absolute',
                    left: radius - reach,
                    top: radius - reach,
                    width: reach * 2,
                    height: reach * 2,
                    pointerEvents: 'none',
                    zIndex: -1,
                }}
            >
                <Fill>
                    <Shader source={effects().coin} uniforms={uniforms} />
                </Fill>
            </Canvas>
            {children}
        </View>
    );
}
