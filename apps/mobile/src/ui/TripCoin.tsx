/**
 * The logo's coin with a trip's symbol on it in place of the rupee (src/lib/recapIcons.ts), or the
 * tick once everyone is square: the trip recap's mark, the same as on the website and in its
 * picture. Static: a flat medallion in the accent, as the money moment's coin.
 */
import { useId, useMemo } from 'react';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { LOGO_GOLD, LOGO_RUPEE, LOGO_TICK, LOGO_VIEWBOX } from '@/lib/brand';
import { groupSymbol } from '@/lib/recapIcons';
import { GLASS_THEMES, oklchToSrgb } from '@shared/glass/palette';
import { rgbString } from '~/theme/tokens';
import { useLook } from '~/theme/ThemeProvider';

/** The symbols are drawn in a 24 box; this centres one on the coin's face (its middle is 256, 256). */
const SYMBOL = { scale: 8.17, at: 158 };

export function TripCoin({ emoji, square, size }: { emoji: string; square?: boolean; size: number }) {
    const { tokens, solid, paletteId } = useLook();
    const id = useId().replace(/[^a-zA-Z0-9]/g, '');
    const face = useMemo(() => {
        const { h, c } = GLASS_THEMES[paletteId];
        return rgbString(oklchToSrgb(0.26, 0.13 * c, h));
    }, [paletteId]);
    const ink = solid ? tokens.accentText : LOGO_GOLD[1];
    const symbol = square ? null : groupSymbol(emoji);
    return (
        <Svg width={size} height={size} viewBox={LOGO_VIEWBOX}>
            <Defs>
                <LinearGradient id={`${id}rim`} x1="0.1" y1="0" x2="0.9" y2="1">
                    {LOGO_GOLD.map((colour, index) => <Stop key={colour} offset={[0, 0.4, 0.72, 1][index]} stopColor={colour} />)}
                </LinearGradient>
            </Defs>
            <Circle cx={256} cy={256} r={186} fill={solid ? tokens.accentSoft : `url(#${id}rim)`} />
            {solid ? null : <Circle cx={256} cy={256} r={150} fill={face} />}
            {symbol ? (
                <Path d={symbol} fill={ink} transform={`translate(${SYMBOL.at} ${SYMBOL.at}) scale(${SYMBOL.scale})`} />
            ) : (
                <Path d={square ? LOGO_TICK : LOGO_RUPEE} fill="none" stroke={ink} strokeWidth={square ? 40 : 32} strokeLinecap="round" strokeLinejoin="round" />
            )}
        </Svg>
    );
}
