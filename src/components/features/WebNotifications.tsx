'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { IconTile, ListRow, Spinner, Tag } from '@/components/ui/kit';
import { useToast } from '@/components/ui/Toast';
import { isAppleMobile } from '@/lib/upi';
import {
    currentSubscription,
    refreshWebPush,
    testWebPush,
    turnOffWebPush,
    turnOnWebPush,
    webPushSupported,
} from '@/lib/webPushClient';
import { webFetch } from '@/lib/webFetch';

type State =
    | { kind: 'loading' }
    | { kind: 'hidden' }
    | { kind: 'install' }
    | { kind: 'blocked' }
    | { kind: 'off'; publicKey: string }
    | { kind: 'on'; publicKey: string };

const standalone = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * The website's own notifications, for this device, as rows of Settings' App
 * list. On an iPhone they need SplitIT on the Home Screen first, so Safari
 * shows how instead. Nothing shows while the site has no notification key.
 */
export function WebNotificationRows() {
    const { toast } = useToast();
    const [state, setState] = useState<State>({ kind: 'loading' });
    const [busy, setBusy] = useState(false);
    const apple = typeof navigator !== 'undefined' && isAppleMobile(navigator.userAgent, navigator.maxTouchPoints);

    const read = useCallback(async () => {
        try {
            const response = await webFetch('/api/push/web');
            const data = response.ok ? await response.json() as { enabled: boolean; publicKey: string | null } : null;
            if (!data?.enabled || !data.publicKey) return setState({ kind: 'hidden' });
            if (!webPushSupported()) return setState({ kind: apple && !standalone() ? 'install' : 'hidden' });
            if (Notification.permission === 'denied') return setState({ kind: 'blocked' });
            const subscription = Notification.permission === 'granted' ? await currentSubscription() : null;
            if (subscription) {
                setState({ kind: 'on', publicKey: data.publicKey });
                // The server may have forgotten it (signed out everywhere, a gone browser): tell it again.
                refreshWebPush(subscription).catch(() => undefined);
            } else {
                setState({ kind: 'off', publicKey: data.publicKey });
            }
        } catch {
            setState({ kind: 'hidden' });
        }
    }, [apple]);

    useEffect(() => {
        void read();
    }, [read]);

    const turnOn = async (publicKey: string) => {
        setBusy(true);
        try {
            const outcome = await turnOnWebPush(publicKey);
            if (outcome === 'on') {
                setState({ kind: 'on', publicKey });
                toast('Notifications are on for this device', 'success');
            } else if (outcome === 'denied') {
                setState({ kind: 'blocked' });
            }
        } catch (error) {
            toast(error instanceof Error ? error.message : 'Could not turn on notifications', 'error');
        } finally {
            setBusy(false);
        }
    };

    const turnOff = async (publicKey: string) => {
        setBusy(true);
        try {
            await turnOffWebPush();
            setState({ kind: 'off', publicKey });
            toast('Notifications are off for this device', 'success');
        } catch (error) {
            toast(error instanceof Error ? error.message : 'Could not turn off notifications', 'error');
        } finally {
            setBusy(false);
        }
    };

    const test = async () => {
        setBusy(true);
        try {
            await testWebPush();
            toast('Sent. It should arrive in a few seconds', 'success');
        } catch (error) {
            toast(error instanceof Error ? error.message : 'Could not send a test', 'error');
        } finally {
            setBusy(false);
        }
    };

    switch (state.kind) {
        case 'loading':
        case 'hidden':
            return null;
        case 'install':
            return (
                <ListRow
                    leading={<IconTile tone="warning"><Bell size={18} /></IconTile>}
                    title="Notifications"
                    subtitle="Add SplitIT to your Home Screen first: tap Share, then Add to Home Screen, and open it from there"
                    wrap
                />
            );
        case 'blocked':
            return (
                <ListRow
                    leading={<IconTile tone="neutral"><BellOff size={18} /></IconTile>}
                    title="Notifications are blocked"
                    subtitle={apple
                        ? 'Allow them in the iPhone Settings app: Notifications, then SplitIT'
                        : "Allow them in this browser's site settings, then come back"}
                    wrap
                />
            );
        case 'off':
            return (
                <ListRow
                    onClick={busy ? undefined : () => turnOn(state.publicKey)}
                    leading={<IconTile><Bell size={18} /></IconTile>}
                    title="Turn on notifications"
                    subtitle="New expenses, payments and reminders on this device"
                    trailing={busy ? <Spinner size={16} /> : <Tag tone="accent">Off</Tag>}
                    chevron={!busy}
                />
            );
        case 'on':
            return (
                <>
                    <ListRow
                        onClick={busy ? undefined : test}
                        leading={<IconTile tone="success"><BellRing size={18} /></IconTile>}
                        title="Notifications are on"
                        subtitle="For this device. Tap to send yourself a test"
                        trailing={busy ? <Spinner size={16} /> : <Tag tone="success">On</Tag>}
                    />
                    <ListRow
                        onClick={busy ? undefined : () => turnOff(state.publicKey)}
                        leading={<IconTile tone="neutral"><BellOff size={18} /></IconTile>}
                        title="Turn off on this device"
                        chevron
                    />
                </>
            );
    }
}
