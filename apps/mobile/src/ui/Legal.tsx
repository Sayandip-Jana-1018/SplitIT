/**
 * The website's pages about SplitIT (privacy, terms, contact, deleting an account), opened in the
 * browser over the app: one copy of the words for both (src/app/(legal) and src/lib/legal.ts there).
 */
import * as WebBrowser from 'expo-web-browser';
import { FileText, Mail, ShieldCheck } from '~/ui/icons';
import { Linking, View } from 'react-native';
import { MIN_AGE, type LegalPath } from '@/lib/legal';
import { API_URL } from '~/api';
import { useLook } from '~/theme/ThemeProvider';
import { largeText } from '~/theme/type';
import { GlassButton } from './GlassButton';
import { Text } from './Text';

export function openPage(path: LegalPath): void {
    const url = `${API_URL}${path}`;
    // A phone with no browser that can open over the app still has one to open by itself.
    WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url).catch(() => undefined));
}

function PageLink({ path, children }: { path: LegalPath; children: string }) {
    return (
        <Text variant="caption" tone="accent" weight="bold" onLiquid accessibilityRole="link" onPress={() => openPage(path)}>
            {children}
        </Text>
    );
}

/** Under sign-in and sign-up: either can make an account (a first "Continue with Google" does). */
export function AgreeNote() {
    return (
        <Text variant="caption" tone="secondary" onLiquid style={{ alignSelf: 'center', maxWidth: 320 }}>
            By continuing you agree to the <PageLink path="/terms">Terms</PageLink>
            {` and confirm you’re ${MIN_AGE} or older. `}
            <PageLink path="/privacy">Privacy</PageLink> says what SplitIT keeps.
        </Text>
    );
}

const PAGES = [
    { path: '/privacy', label: 'Privacy', icon: ShieldCheck },
    { path: '/terms', label: 'Terms', icon: FileText },
    { path: '/contact', label: 'Contact', icon: Mail },
] as const;

/** The three pages as buttons, side by side. */
export function LegalLinks() {
    const { tokens } = useLook();
    return (
        <View style={{ flexDirection: largeText() ? 'column' : 'row', gap: 8, alignSelf: 'stretch' }}>
            {PAGES.map(({ path, label, icon: Icon }) => (
                <GlassButton key={path} kind="thin" style={largeText() ? null : { flex: 1 }} contentStyle={{ minHeight: 64, gap: 4, paddingVertical: 8 }} accessibilityLabel={`Open ${label}`} onPress={() => openPage(path)}>
                    <Icon size={18} color={tokens.fg} strokeWidth={2.2} />
                    <Text variant="caption" weight="bold">
                        {label}
                    </Text>
                </GlassButton>
            ))}
        </View>
    );
}
