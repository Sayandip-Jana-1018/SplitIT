/**
 * "Several people paid" on New expense (Phase 6 step 2): each person's face and name with what
 * they put in, and a line saying whether it adds up to the amount (src/lib/payers.ts checks it
 * as the server does).
 */
import { TextInput, View } from 'react-native';
import { useLook } from '~/theme/ThemeProvider';
import { FONT, largeText } from '~/theme/type';
import { GlassSurface } from '~/glass/GlassSurface';
import { Avatar } from './Avatar';
import { rupees } from './money';
import { Text } from './Text';

/** Keeps what's typed to digits and one dot, at most two places after it. */
const decimal = (text: string) => {
    const [whole = '', ...rest] = text.replace(/[^0-9.]/g, '').split('.');
    return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
};

export function SeveralPayers({
    people,
    typed,
    onType,
    total,
    paid,
    problem,
}: {
    people: { id: string; label: string; name: string; image?: string | null }[];
    typed: Record<string, string>;
    onType: (id: string, text: string) => void;
    /** The expense, in paise. */
    total: number;
    /** What the parts add up to, in paise. */
    paid: number;
    /** What's wrong with them, or null when they're right. */
    problem: string | null;
}) {
    const { tokens } = useLook();
    const note =
        total <= 0
            ? 'Type the amount on the keypad first'
            : paid < total
              ? `${rupees(total - paid)} left to place`
              : paid > total
                ? `${rupees(paid - total)} more than the expense`
                : (problem ?? `Adds up: ${rupees(total)} from ${people.filter((person) => Number(typed[person.id] || 0) > 0).length} people`);
    return (
        <View style={{ gap: 8 }}>
            <GlassSurface style={{ paddingHorizontal: 14, paddingVertical: 4 }}>
                {people.map((person, index) => (
                    <View key={person.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border }}>
                        <Avatar name={person.name} image={person.image} size={32} />
                        <Text variant="label" align="left" numberOfLines={1} style={{ flex: 1 }}>
                            {person.label}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, width: largeText() ? 172 : 128, minHeight: 40, paddingHorizontal: 12, borderRadius: 14, backgroundColor: tokens.chip }}>
                            <Text variant="label" tone="secondary">
                                ₹
                            </Text>
                            <TextInput
                                value={typed[person.id] ?? ''}
                                onChangeText={(text) => onType(person.id, decimal(text))}
                                keyboardType="decimal-pad"
                                placeholder="0"
                                placeholderTextColor={tokens.muted}
                                accessibilityLabel={`What ${person.label === 'You' ? 'you' : person.label} paid, in rupees`}
                                maxLength={10}
                                maxFontSizeMultiplier={1.6}
                                style={{ flex: 1, minWidth: 0, color: tokens.fg, fontFamily: FONT.semibold, fontSize: 15, textAlign: 'right', fontVariant: ['tabular-nums'], padding: 0 }}
                            />
                        </View>
                    </View>
                ))}
            </GlassSurface>
            <Text variant="caption" tone={problem === null && total > 0 ? 'in' : 'secondary'} onLiquid accessibilityLiveRegion="polite">
                {note}
            </Text>
        </View>
    );
}
