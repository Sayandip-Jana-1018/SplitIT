/**
 * An amount that rolls to its new value when it changes, so you see money move. With reduced
 * motion it shows the new value at once.
 *
 * In Static, a big amount is set the way premium money apps set it: the sign and ₹ smaller, the
 * rupees bold, the paise smaller and lighter, all on one baseline (₹43,739·75 reads as rupees first).
 */
import { useEffect, useRef, useState } from 'react';
import { Text as NativeText, type TextProps } from 'react-native';
import { useLook } from '~/theme/ThemeProvider';
import { FONT, TYPE, type Variant, type Weight } from '~/theme/type';
import { moneyParts, rupees } from './money';
import { Text, type Tone } from './Text';

interface Props extends TextProps {
    paise: number;
    sign?: boolean;
    variant?: Variant;
    weight?: Weight;
    tone?: Tone;
    onLiquid?: boolean;
}

const DURATION_MS = 700;

/** Sizes big enough for the parts to be set apart. */
const SET_APART: Variant[] = ['hero', 'display', 'title', 'heading'];

export function RollingAmount({ paise, sign, tone, variant = 'body', ...rest }: Props) {
    const { calm, solid } = useLook();
    const [shown, setShown] = useState(paise);
    const from = useRef(paise);

    useEffect(() => {
        if (calm || from.current === paise) {
            from.current = paise;
            setShown(paise);
            return;
        }
        const start = Date.now();
        const origin = from.current;
        let frame = 0;
        const step = () => {
            const progress = Math.min(1, (Date.now() - start) / DURATION_MS);
            const eased = 1 - (1 - progress) ** 3;
            setShown(Math.round(origin + (paise - origin) * eased));
            if (progress < 1) frame = requestAnimationFrame(step);
            else from.current = paise;
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [paise, calm]);

    // Nothing owed either way is neither green nor red.
    const shownTone = paise === 0 && (tone === 'in' || tone === 'out') ? 'primary' : tone;
    const text = rupees(shown, { sign });
    const parts = solid && SET_APART.includes(variant) ? moneyParts(text) : null;
    if (!parts) {
        return (
            <Text tabular tone={shownTone} variant={variant} {...rest}>
                {text}
            </Text>
        );
    }
    const size = TYPE[variant].fontSize;
    // Plain spans, colour inherited: our Text would give each its own short line height, and on
    // Android a span's line height sets the whole line's, cutting the big digits off.
    return (
        <Text tabular tone={shownTone} variant={variant} accessibilityLabel={text} {...rest}>
            <NativeText style={{ fontSize: Math.round(size * 0.62), fontFamily: FONT.bold }}>{parts.lead}</NativeText>
            {parts.whole}
            <NativeText style={{ fontSize: Math.round(size * 0.58), fontFamily: FONT.semibold }}>{parts.paise}</NativeText>
        </Text>
    );
}
