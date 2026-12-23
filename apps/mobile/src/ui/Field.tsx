/**
 * A text field on glass. Its label is spoken by screen readers and shown as a placeholder.
 * `ref` reaches the input, so a form can move to its next field when "Next" is pressed.
 */
import { useState, type ComponentRef, type Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { FONT } from '~/theme/type';

export type FieldRef = ComponentRef<typeof TextInput>;

export function Field({ label, style, ref, onFocus, onBlur, ...rest }: TextInputProps & { label: string; ref?: Ref<FieldRef> }) {
    const { tokens, solid } = useLook();
    // Static: the field you're typing in is ringed in the accent.
    const [focused, setFocused] = useState(false);
    return (
        <GlassSurface kind="thin" radius={20} style={[{ paddingHorizontal: 18 }, solid && focused ? { borderWidth: 1.5, borderColor: tokens.accentText } : null]}>
            <TextInput
                ref={ref}
                accessibilityLabel={label}
                placeholder={label}
                placeholderTextColor={tokens.muted}
                maxLength={80}
                selectionColor={tokens.accentText}
                onFocus={(event) => {
                    setFocused(true);
                    onFocus?.(event);
                }}
                onBlur={(event) => {
                    setFocused(false);
                    onBlur?.(event);
                }}
                {...rest}
                style={[{ minHeight: 54, color: tokens.fg, fontFamily: FONT.semibold, fontSize: 16, textAlign: 'center' }, style]}
            />
        </GlassSurface>
    );
}
