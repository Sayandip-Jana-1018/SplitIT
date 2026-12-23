import { Text as NativeText, type TextProps, type TextStyle } from 'react-native';
import { useLook } from '~/theme/ThemeProvider';
import { FONT, GROWS, largeText, TYPE, type Variant, type Weight } from '~/theme/type';

export type Tone = 'primary' | 'secondary' | 'tertiary' | 'muted' | 'accent' | 'onAccent' | 'in' | 'out' | 'danger';

interface Props extends TextProps {
    variant?: Variant;
    tone?: Tone;
    weight?: Weight;
    align?: TextStyle['textAlign'];
    /** For words that sit straight on the liquid: a soft shadow keeps them readable (none in Static: nothing moves behind them). */
    onLiquid?: boolean;
    /** Figures in columns line up. */
    tabular?: boolean;
}

export function Text({ variant = 'body', tone = 'primary', weight, align = 'center', onLiquid, tabular, style, numberOfLines, ...rest }: Props) {
    const { tokens } = useLook();
    const type = TYPE[variant];
    const color = {
        primary: tokens.fg,
        secondary: tokens.fg2,
        tertiary: tokens.fg3,
        muted: tokens.muted,
        accent: tokens.accentText,
        onAccent: tokens.onAccent,
        in: tokens.moneyIn,
        out: tokens.moneyOut,
        danger: tokens.danger,
    }[tone];
    // Straight on the liquid, quiet words are as strong as the rest: its colours pass under them.
    const ink = !onLiquid ? color : tone === 'accent' ? tokens.accentOnLiquid : tone === 'secondary' || tone === 'tertiary' || tone === 'muted' ? tokens.onLiquid : color;
    // With large text, words beside something wrap instead of pushing it off the screen (figures never
    // break), and a name kept to one line gets a second (unless it shrinks to fit).
    const large = largeText();
    return (
        <NativeText
            maxFontSizeMultiplier={GROWS[variant]}
            numberOfLines={large && numberOfLines && !rest.adjustsFontSizeToFit ? numberOfLines + 1 : numberOfLines}
            // Lines of even length, so a wrapped sentence never leaves one word alone on its last line.
            textBreakStrategy="balanced"
            lineBreakStrategyIOS="standard"
            {...rest}
            style={[
                {
                    color: ink,
                    fontFamily: FONT[weight ?? type.weight],
                    fontSize: type.fontSize,
                    lineHeight: type.lineHeight,
                    letterSpacing: type.letterSpacing,
                    textAlign: align,
                    textTransform: variant === 'eyebrow' ? 'uppercase' : undefined,
                    fontVariant: tabular ? ['tabular-nums'] : undefined,
                    flexShrink: large && !tabular ? 1 : undefined,
                },
                onLiquid && tokens.mode === 'dark' && tokens.engine === 'liquid' ? { textShadowColor: tokens.inkShadow, textShadowRadius: 14, textShadowOffset: { width: 0, height: 2 } } : null,
                style,
            ]}
        />
    );
}
