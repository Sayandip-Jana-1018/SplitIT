/**
 * The home-screen widget and the Quick Settings tile (Android): what they look like, adding them,
 * and hiding the amount. Android shows its own sheet to add each, where it can; where it can't, the
 * steps are written out. Where there is no widget (the web preview, iPhone), the same screen shows
 * what it would look like.
 */
import { useFocusEffect } from 'expo-router';
import { Eye, EyeOff, LayoutGrid, Plus, type LucideIcon } from '~/ui/icons';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { addTile, placeWidget, setWidgetHidden, widgetAvailable, widgetStatus } from '../../modules/home-widget';
import type { WidgetSnapshot } from '../../modules/home-widget/snapshot';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { AccentCard, onCard } from '~/ui/AccentCard';
import { GlassButton, tap } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { Screen } from '~/ui/Screen';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';
import { useWidgetSnapshot } from '~/widget/useSnapshot';

const ADD_WIDGET = 'Press and hold an empty spot on your home screen, tap Widgets, and find SplitIT.';
const ADD_TILE = 'Swipe down twice from the top of the screen, tap the pencil, and drag Add expense up.';

export default function Widget() {
    const toast = useToast();
    const snapshot = useWidgetSnapshot();
    const [status, setStatus] = useState(widgetStatus);
    // Where there's no widget, the switch still shows what hiding does.
    const [shownHidden, setShownHidden] = useState(false);
    const reload = useCallback(() => setStatus(widgetStatus()), []);
    const hidden = status?.hidden ?? shownHidden;

    // Back from Android's sheet, or from the home screen, where the eye hides it too: look again.
    useFocusEffect(reload);
    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') reload();
        });
        return () => subscription.remove();
    }, [reload]);

    const hide = () => {
        tap();
        if (!status) return setShownHidden(!hidden);
        setWidgetHidden(!hidden);
        reload();
    };
    const place = () => {
        if (!placeWidget()) toast(ADD_WIDGET, 'info');
    };
    const tile = async () => {
        const answer = await addTile();
        if (answer === 'added') toast('Add expense is in your quick settings');
        else if (answer === 'already') toast('It’s already in your quick settings', 'info');
    };

    return (
        <Screen tabBar={false}>
            <Header title="Widget and tile" eyebrow={widgetAvailable ? undefined : 'Android'} />

            {snapshot ? <Preview snapshot={snapshot} hidden={hidden} /> : null}

            <Part icon={LayoutGrid} title="Balance on your home screen" body="What you owe or are owed, and Add expense one tap away. It’s brought up to date whenever you open SplitIT.">
                {status?.canPlace ? (
                    <GlassButton kind="accent" contentStyle={{ height: 50 }} onPress={place}>
                        <Text variant="label" weight="bold" tone="onAccent">
                            {status.placed > 0 ? 'Add another' : 'Add to home screen'}
                        </Text>
                    </GlassButton>
                ) : (
                    <Steps>{ADD_WIDGET}</Steps>
                )}
                <Switch icon={hidden ? EyeOff : Eye} label="Hide the amount" on={hidden} onPress={hide} />
                <Text variant="caption" tone="secondary">
                    The eye on the widget does the same, without opening SplitIT.
                </Text>
            </Part>

            <Part icon={Plus} title="Add expense in quick settings" body="Swipe down from the top of any app and tap it. It shows no balance, so it’s safe on a locked phone.">
                {status?.canAddTile ? (
                    <GlassButton kind="accent" contentStyle={{ height: 50 }} onPress={() => void tile()}>
                        <Text variant="label" weight="bold" tone="onAccent">
                            Add the tile
                        </Text>
                    </GlassButton>
                ) : (
                    <Steps>{ADD_TILE}</Steps>
                )}
            </Part>

            {widgetAvailable ? null : (
                <Text variant="caption" tone="secondary" onLiquid>
                    These are part of the Android app. An iPhone’s home-screen web app can’t have them.
                </Text>
            )}
        </Screen>
    );
}

/** The widget as it looks now, in your colours. */
function Preview({ snapshot, hidden }: { snapshot: WidgetSnapshot; hidden: boolean }) {
    const { tokens } = useLook();
    const ink = tokens.onAccent;
    const covered = hidden && snapshot.amount !== null;
    const EyeIcon = hidden ? EyeOff : Eye;
    return (
        <AccentCard radius={24} contentStyle={{ minHeight: 170, justifyContent: 'center', paddingVertical: 18, paddingHorizontal: 16, gap: 4 }}>
            {snapshot.amount !== null ? (
                <View style={{ position: 'absolute', top: 16, right: 16 }}>
                    <EyeIcon size={18} color={ink} strokeWidth={2} />
                </View>
            ) : null}
            <Text variant="label" style={{ color: ink, opacity: 0.94 }}>
                {covered ? 'Balance hidden' : snapshot.label}
            </Text>
            {snapshot.amount !== null ? (
                <Text variant="display" weight="heavy" tone="onAccent" tabular numberOfLines={1} adjustsFontSizeToFit>
                    {covered ? '₹ ••••' : snapshot.amount}
                </Text>
            ) : null}
            {snapshot.checked ? (
                <Text variant="caption" style={{ color: ink, opacity: 0.92 }}>
                    {`Updated ${snapshot.checked}`}
                </Text>
            ) : null}
            {snapshot.add ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, minHeight: 40, borderRadius: 20, paddingLeft: 16, paddingRight: 18, backgroundColor: onCard(ink) }}>
                    <Plus size={16} color={ink} strokeWidth={2.6} />
                    <Text variant="label" weight="bold" tone="onAccent">
                        Add expense
                    </Text>
                </View>
            ) : null}
        </AccentCard>
    );
}

function Part({ icon: Icon, title, body, children }: { icon: LucideIcon; title: string; body: string; children: ReactNode }) {
    const { tokens } = useLook();
    return (
        <GlassSurface style={{ paddingHorizontal: 20, paddingVertical: 22, gap: 14 }}>
            <View style={{ alignItems: 'center', gap: 8 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={20} color={tokens.accentText} strokeWidth={2.2} />
                </View>
                <Text variant="heading" accessibilityRole="header">{title}</Text>
                <Text variant="caption" tone="secondary" style={{ maxWidth: 300 }}>
                    {body}
                </Text>
            </View>
            {children}
        </GlassSurface>
    );
}

/** How to add it by hand, where the app can't ask Android to. */
function Steps({ children }: { children: string }) {
    const { tokens } = useLook();
    return (
        <View style={{ backgroundColor: tokens.chip, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text variant="caption">{children}</Text>
        </View>
    );
}

function Switch({ icon: Icon, label, on, onPress }: { icon: LucideIcon; label: string; on: boolean; onPress: () => void }) {
    const { tokens } = useLook();
    return (
        <Pressable
            accessibilityRole="switch"
            aria-checked={on}
            accessibilityLabel={label}
            onPress={onPress}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderTopWidth: 1, borderTopColor: tokens.border, paddingTop: 14, opacity: pressed ? 0.7 : 1 })}
        >
            <Icon size={16} color={tokens.fg2} strokeWidth={2.2} />
            <Text variant="label">{label}</Text>
            <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: on ? tokens.accent : tokens.chip }}>
                <Text variant="caption" weight="bold" tone={on ? 'onAccent' : 'secondary'}>
                    {on ? 'On' : 'Off'}
                </Text>
            </View>
        </Pressable>
    );
}
