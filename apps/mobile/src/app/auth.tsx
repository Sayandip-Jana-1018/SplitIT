/**
 * Where Google or GitHub sign-in hands back to the app (`splitit://auth?code=…`, AuthProvider's
 * signInWithProvider). Android gives that link to the sign-in, which finishes it, and also opens it
 * as a screen: without this one, "Unmatched route" showed until the sign-in moved you on.
 *
 * It steps straight back to the sign-in screen, which is finishing (and then opens Home, clearing
 * this screen if it is still there). If the app was closed while you were signing in, the sign-in
 * it started is gone: back to the start, to tap Google again.
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLook } from '~/theme/ThemeProvider';
import { Text } from '~/ui/Text';

export default function SignInReturn() {
    const { tokens } = useLook();
    useEffect(() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
    }, []);
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
            <ActivityIndicator color={tokens.accentText} />
            <Text variant="label" tone="secondary" onLiquid>
                Signing you in…
            </Text>
        </View>
    );
}
