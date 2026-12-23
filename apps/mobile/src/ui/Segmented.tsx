/**
 * One choice from a few. Liquid: a pill of glass, the chosen one filled with your colour. Static:
 * a quiet track with the chosen one lifted out of it on a small card, as native controls do. With
 * large text the choices stand one above another, so each has the whole width for its words.
 */
import { Pressable } from 'react-native';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { largeText } from '~/theme/type';
import { tap } from './GlassButton';
import { Text } from './Text';

export interface Option<T extends string> {
    id: T;
    label: string;
}

export function Segmented<T extends string>({ options, value, onChange, compact }: { options: Option<T>[]; value: T; onChange: (next: T) => void; compact?: boolean }) {
    const { tokens, solid } = useLook();
    const dark = tokens.mode === 'dark';
    const stacked = largeText();
    return (
        <GlassSurface kind="thin" radius={stacked ? 28 : 999} accessibilityRole="radiogroup" style={[{ flexDirection: stacked ? 'column' : 'row', padding: 5 }, solid ? { backgroundColor: dark ? tokens.raised : tokens.inset, borderWidth: 0, boxShadow: 'none' } : null]}>
            {options.map((option) => {
                const selected = option.id === value;
                const look = solid
                    ? { backgroundColor: selected ? (dark ? 'rgba(255,255,255,0.13)' : tokens.card) : 'transparent', boxShadow: selected ? tokens.shadowCard : 'none' }
                    : { borderWidth: 1.5, borderColor: selected ? tokens.accentText : 'transparent', backgroundColor: selected ? tokens.accent : 'transparent' };
                return (
                    <Pressable
                        key={option.id}
                        accessibilityRole="radio"
                        aria-checked={selected}
                        onPress={() => {
                            tap();
                            onChange(option.id);
                        }}
                        style={[{ flex: stacked ? undefined : 1, minHeight: compact ? 36 : 42, paddingVertical: 4, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }, look]}
                    >
                        <Text variant={compact ? 'caption' : 'label'} weight="bold" tone={selected ? (solid ? 'primary' : 'onAccent') : solid ? 'secondary' : 'primary'}>
                            {option.label}
                        </Text>
                    </Pressable>
                );
            })}
        </GlassSurface>
    );
}
