/**
 * An emoji on its tile: what an expense was for, or a group. Liquid: a round chip on the glass.
 * Static: a rounded square washed in the category's (or the group's) own colour, so a list is
 * colourful without a single photo (src/lib/static/look.ts).
 */
import { View } from 'react-native';
import { categoryColour, coverColour, withAlpha } from '@shared/static/look';
import { useLook } from '~/theme/ThemeProvider';
import { categoryEmoji } from './category';
import { Text } from './Text';

export function EmojiTile({ emoji, colour, size }: { emoji: string; colour: string; size: number }) {
    const { tokens, solid } = useLook();
    const glyph = <Text maxFontSizeMultiplier={1} style={{ fontSize: Math.round(size * 0.48), lineHeight: Math.round(size * 0.62) }}>{emoji}</Text>;
    if (!solid) return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>{glyph}</View>;
    return <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.32), backgroundColor: withAlpha(colour, tokens.mode === 'dark' ? 0.24 : 0.16), alignItems: 'center', justifyContent: 'center' }}>{glyph}</View>;
}

export function CategoryTile({ category, size = 42 }: { category: string; size?: number }) {
    return <EmojiTile emoji={categoryEmoji(category)} colour={categoryColour(category)} size={size} />;
}

export function GroupBadge({ group, size = 44 }: { group: { id: string; emoji: string }; size?: number }) {
    return <EmojiTile emoji={group.emoji} colour={coverColour(group.emoji, group.id)} size={size} />;
}
