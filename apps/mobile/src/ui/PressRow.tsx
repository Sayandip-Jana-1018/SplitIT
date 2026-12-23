/**
 * A row that opens something, or one that only says something (no `onPress`). A screen reader reads
 * either as one line; a `Pressable` with nothing to do would be called a disabled button.
 */
import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

interface Props {
    onPress?: () => void;
    accessibilityLabel?: string;
    style: (pressed: boolean) => StyleProp<ViewStyle>;
    children: ReactNode;
}

export function PressRow({ onPress, accessibilityLabel, style, children }: Props) {
    if (!onPress) {
        return (
            <View accessible accessibilityLabel={accessibilityLabel} style={style(false)}>
                {children}
            </View>
        );
    }
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => style(pressed)}>
            {children}
        </Pressable>
    );
}
