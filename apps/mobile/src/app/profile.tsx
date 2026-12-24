/**
 * You. Signed in: your name, email and UPI ID, how the app looks, and signing out, here or on
 * every device. Trying the demo: the made-up account, starting the demo over, and leaving it.
 */
import { router } from 'expo-router';
import { Bell, BellRing, ChevronRight, CircleHelp, Contact as ContactIcon, Download, LayoutGrid, LogOut, Palette, PenLine, RotateCcw, ShieldCheck, Sprout, type LucideIcon } from '~/ui/icons';
import { widgetAvailable, widgetStatus } from '../../modules/home-widget';
import { captureAvailable, captureStatus } from '../../modules/payment-alerts';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAuth, useYou } from '~/auth/AuthProvider';
import { useStep } from '~/auth/flow';
import { ME } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { usePush } from '~/notifications/PushProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { largeText } from '~/theme/type';
import { Avatar } from '~/ui/Avatar';
import { GlassButton, tap } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { openPage } from '~/ui/Legal';
import { rupees } from '~/ui/money';
import { Screen } from '~/ui/Screen';
import { Sheet } from '~/ui/Sheet';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';
import { buildLabel, useAppUpdates } from '~/updates/AppUpdates';

interface Row {
    icon: LucideIcon;
    label: string;
    onPress: () => void;
    /** A word on the right, such as On or Off. */
    detail?: string;
}

type Asking = 'sign_out' | 'everywhere' | 'restart' | null;

/** "0.1.0 · build 57 · updated 29 Nov" in the installed app (read from the phone, so an over-the-air update can't change it). */
const VERSION = buildLabel();

/** Back to Welcome, with nothing to go back to. */
function toWelcome() {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
}

export default function Profile() {
    const { tokens } = useLook();
    const large = largeText();
    const auth = useAuth();
    const you = useYou();
    const { ledger, resetLedger, waiting, stuck } = useLedger();
    const toast = useToast();
    const [asking, setAsking] = useState<Asking>(null);
    const { busy, run } = useStep();
    const signedIn = auth.status === 'signed_in';
    // What you covered for other people: expenses you paid, less your own share of each.
    const paid = ledger.expenses
        .filter((expense) => expense.payerId === ME)
        .reduce((sum, expense) => sum + expense.amount - (expense.splits.find((split) => split.userId === ME)?.amount ?? 0), 0);

    const soon = (message: string) => () => toast(message, 'info');
    const push = usePush();
    const updates = useAppUpdates();
    const notifications = () => {
        if (push.state === 'unsupported') return toast('Notifications work in the installed app, not in this preview', 'info');
        if (push.state === 'off')
            return void push.turnOn().then((now) => toast(now === 'on' ? 'Notifications are on' : now === 'asked-no' ? 'Allow them in your phone’s settings' : 'Notifications stay off', now === 'on' ? 'done' : 'info'));
        // On, or refused before: only the phone's own settings change it now.
        push.openSettings();
    };
    const rows: Row[] = [
        ...(signedIn ? [{ icon: PenLine, label: 'Name and UPI ID', onPress: () => router.push({ pathname: '/your-name', params: { edit: '1' } }) }] : []),
        { icon: ContactIcon, label: 'Contacts', onPress: () => router.push('/contacts') },
        ...(signedIn ? [{ icon: Sprout, label: 'Your progress', onPress: () => router.push('/habits') }] : []),
        { icon: Palette, label: 'Appearance', onPress: () => router.push('/appearance') },
        signedIn
            ? { icon: Bell, label: 'Notifications', onPress: notifications, detail: push.state === 'on' ? 'On' : push.state === 'asked-no' ? 'Blocked' : push.state === 'unsupported' ? 'In the app' : 'Off' }
            : { icon: Bell, label: 'Notifications', onPress: soon('Notifications come with your own account: sign in to turn them on'), detail: 'Off' },
        // Payment capture: Android only, and off until you turn it on.
        { icon: BellRing, label: 'Payment capture', onPress: () => router.push('/capture'), detail: captureAvailable ? (captureStatus()?.capturing ? 'On' : 'Off') : 'Android' },
        { icon: LayoutGrid, label: 'Widget and tile', onPress: () => router.push('/widget'), detail: widgetAvailable ? ((widgetStatus()?.placed ?? 0) > 0 ? 'On' : undefined) : 'Android' },
        { icon: ShieldCheck, label: 'Privacy and data', onPress: () => router.push('/privacy') },
        { icon: Download, label: 'App updates', onPress: () => void updates.checkNow(), detail: updates.checking ? 'Checking…' : 'Check' },
        { icon: CircleHelp, label: 'Help and contact', onPress: () => openPage('/contact') },
        ...(signedIn ? [] : [{ icon: RotateCcw, label: 'Start the demo over', onPress: () => setAsking('restart') }]),
    ];

    // Signing out ends capture on this phone (~/capture/forget); said only when it's on.
    const captureEnds = captureStatus()?.capturing ? ' Payment capture turns off too, and what it kept on this phone is deleted.' : '';

    const unsent = waiting + stuck.length;
    const losesUnsent = unsent === 0 ? '' : ` ${unsent === 1 ? '1 change hasn’t reached SplitIT yet and is' : `${unsent} changes haven’t reached SplitIT yet and are`} lost if you sign out now.`;

    const confirm = (step: () => Promise<void>) =>
        run(async () => {
            setAsking(null);
            await step();
        });

    return (
        <>
            <Screen tabBar={false}>
                <Header title="Profile" />

                <View style={{ alignItems: 'center', gap: 10 }}>
                    <Avatar name={you.name} image={you.image} size={88} ring />
                    <View style={{ alignItems: 'center', gap: 2 }}>
                        <Text variant="title" accessibilityRole="header" onLiquid>
                            {you.name}
                        </Text>
                        {signedIn && auth.me?.email ? (
                            <Text variant="label" tone="secondary" onLiquid>
                                {auth.me.email}
                            </Text>
                        ) : null}
                        <Text variant="label" tone="secondary" onLiquid>
                            {signedIn ? (auth.me?.upiId ? `UPI · ${auth.me.upiId}` : 'No UPI ID yet') : 'UPI · asha@demo'}
                        </Text>
                    </View>
                    <GlassSurface kind="thin" radius={999} style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
                        <Text variant="caption" weight="bold" tone="accent" onLiquid>
                            {signedIn ? 'Signed in' : 'Demo · made-up people and money'}
                        </Text>
                    </GlassSurface>
                </View>

                {/* Two equal cards at the size of Home's, so the two screens read as one app. */}
                <View style={{ flexDirection: large ? 'column' : 'row', gap: 12 }}>
                    <GlassSurface style={{ flex: large ? undefined : 1, paddingVertical: 16, paddingHorizontal: 10, gap: 4 }}>
                        <Text variant="heading" tabular>
                            {ledger.groups.length}
                        </Text>
                        <Text variant="caption" tone="secondary">
                            {ledger.groups.length === 1 ? 'group' : 'groups'}
                        </Text>
                    </GlassSurface>
                    <GlassSurface style={{ flex: large ? undefined : 1, paddingVertical: 16, paddingHorizontal: 10, gap: 4 }}>
                        <Text variant="heading" tabular numberOfLines={1} adjustsFontSizeToFit>
                            {rupees(paid)}
                        </Text>
                        <Text variant="caption" tone="secondary">
                            you paid for others
                        </Text>
                    </GlassSurface>
                </View>

                <GlassSurface style={{ paddingHorizontal: 10, paddingVertical: 4 }}>
                    {rows.map((row, index) => {
                        const Icon = row.icon;
                        return (
                            <Pressable
                                key={row.label}
                                accessibilityRole="button"
                                onPress={() => {
                                    tap();
                                    row.onPress();
                                }}
                                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 6, borderRadius: 16, backgroundColor: pressed ? tokens.chip : 'transparent', borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border })}
                            >
                                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: tokens.chip, alignItems: 'center', justifyContent: 'center' }}>
                                    <Icon size={18} color={tokens.accentText} strokeWidth={2.2} />
                                </View>
                                <Text variant="label" align="left" style={{ flex: 1 }}>
                                    {row.label}
                                </Text>
                                {row.detail ? (
                                    <Text variant="caption" tone={row.detail === 'On' ? 'accent' : 'muted'} weight={row.detail === 'On' ? 'bold' : undefined}>
                                        {row.detail}
                                    </Text>
                                ) : null}
                                <ChevronRight size={18} color={tokens.muted} />
                            </Pressable>
                        );
                    })}
                </GlassSurface>

                {signedIn ? (
                    <View style={{ gap: 12 }}>
                        <GlassButton kind="thin" contentStyle={{ height: 54, flexDirection: 'row', gap: 10 }} disabled={busy} onPress={() => setAsking('sign_out')}>
                            <LogOut size={18} color={tokens.danger} strokeWidth={2.2} />
                            <Text variant="label" weight="bold" tone="danger">
                                Sign out
                            </Text>
                        </GlassButton>
                        <Pressable accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center' }} onPress={() => setAsking('everywhere')}>
                            <Text variant="label" tone="secondary" onLiquid>
                                Sign out of all devices
                            </Text>
                        </Pressable>
                    </View>
                ) : (
                    <GlassButton kind="accent" contentStyle={{ height: 54 }} onPress={() => run(async () => {
                        await auth.leaveDemo();
                        toWelcome();
                    })}>
                        <Text variant="heading" tone="onAccent">
                            Leave the demo and sign in
                        </Text>
                    </GlassButton>
                )}

                <Text variant="caption" tone="muted" onLiquid>
                    SplitIT {VERSION}
                </Text>
            </Screen>

            <Sheet open={asking === 'sign_out'} onClose={() => setAsking(null)} title="Sign out?" hint={`You can sign back in any time with your email, Google or GitHub.${losesUnsent}${captureEnds}`}>
                <GlassButton kind="reg" contentStyle={{ height: 54, flexDirection: 'row', gap: 10 }} onPress={() => confirm(async () => {
                    await auth.signOut();
                    toWelcome();
                })}>
                    <LogOut size={18} color={tokens.danger} strokeWidth={2.2} />
                    <Text variant="label" weight="bold" tone="danger">
                        Sign out
                    </Text>
                </GlassButton>
                <GlassButton kind="accent" contentStyle={{ height: 54 }} onPress={() => setAsking(null)}>
                    <Text variant="heading" tone="onAccent">
                        Stay signed in
                    </Text>
                </GlassButton>
            </Sheet>

            <Sheet open={asking === 'everywhere'} onClose={() => setAsking(null)} title="Sign out of all devices?" hint={`Every phone and browser signed in to your account is signed out, this one included. Do this if a device was lost or someone else knows your password.${losesUnsent}${captureEnds}`}>
                <GlassButton kind="reg" contentStyle={{ height: 54, flexDirection: 'row', gap: 10 }} onPress={() => confirm(async () => {
                    await auth.signOutEverywhere();
                    toast('Signed out of every device');
                    toWelcome();
                })}>
                    <LogOut size={18} color={tokens.danger} strokeWidth={2.2} />
                    <Text variant="label" weight="bold" tone="danger">
                        Sign out everywhere
                    </Text>
                </GlassButton>
                <GlassButton kind="accent" contentStyle={{ height: 54 }} onPress={() => setAsking(null)}>
                    <Text variant="heading" tone="onAccent">
                        Keep them signed in
                    </Text>
                </GlassButton>
            </Sheet>

            <Sheet open={asking === 'restart'} onClose={() => setAsking(null)} title="Start the demo over?" hint="Everything you added goes, and the made-up groups, expenses and chats come back as they were.">
                <GlassButton kind="reg" contentStyle={{ height: 54, flexDirection: 'row', gap: 10 }} onPress={() => confirm(async () => {
                    resetLedger();
                    toast('The demo starts over');
                })}>
                    <RotateCcw size={18} color={tokens.danger} strokeWidth={2.2} />
                    <Text variant="label" weight="bold" tone="danger">
                        Start over
                    </Text>
                </GlassButton>
                <GlassButton kind="accent" contentStyle={{ height: 54 }} onPress={() => setAsking(null)}>
                    <Text variant="heading" tone="onAccent">
                        Keep my changes
                    </Text>
                </GlassButton>
            </Sheet>
        </>
    );
}
