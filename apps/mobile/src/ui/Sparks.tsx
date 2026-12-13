/** A ring of sparks leaving a coin (src/lib/moments.ts places them): a payment that squares two people, a new level. */
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import type { Spark } from '@/lib/moments';

interface Props {
    sparks: readonly Spark[];
    /** 0 to 1 over the burst's whole run, the last spark's start included. */
    burst: SharedValue<number>;
    /** One spark's own flight, in milliseconds. */
    flight: number;
    /** The coin's size: they leave from its middle. */
    size: number;
    colour: string;
    bright: string;
}

/** The burst's whole run: the last spark leaves this much after the first. */
export const burstRun = (sparks: readonly Spark[], flight: number) => flight + Math.max(...sparks.map((spark) => spark.delay));

export function Sparks({ sparks, burst, flight, size, colour, bright }: Props) {
    const run = burstRun(sparks, flight);
    return sparks.map((spark) => <SparkDot key={`${spark.x},${spark.y}`} spark={spark} burst={burst} run={run} flight={flight} size={size} colour={spark.bright ? bright : colour} />);
}

function SparkDot({ spark, burst, run, flight, size, colour }: { spark: Spark; burst: SharedValue<number>; run: number; flight: number; size: number; colour: string }) {
    const style = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (burst.value * run - spark.delay) / flight));
        const out = 1 - (1 - p) ** 3;
        const opacity = p <= 0 ? 0 : p < 0.12 ? p / 0.12 : p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        const scale = p < 0.6 ? 0.3 + (0.7 * p) / 0.6 : 1 - (0.8 * (p - 0.6)) / 0.4;
        return { opacity, transform: [{ translateX: spark.x * out }, { translateY: spark.y * out }, { scale }] };
    });
    return (
        <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', left: size / 2 - spark.size / 2, top: size / 2 - spark.size / 2, width: spark.size, height: spark.size, borderRadius: spark.size / 2, backgroundColor: colour }, style]}
        />
    );
}
