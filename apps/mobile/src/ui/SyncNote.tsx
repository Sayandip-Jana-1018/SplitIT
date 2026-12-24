/**
 * Where your changes stand, shown only when there's something to say: how many are waiting to be
 * sent (and what is in the way, if something is: no signal, a Wi-Fi that wants a sign-in, a slow
 * line, or SplitIT itself), and each change the server refused, with why and a
 * choice: try it again, or let it go. Centred, like the rest of the app.
 */
import { CloudOff, RefreshCw, TriangleAlert } from '~/ui/icons';
import { View } from 'react-native';
import type { Standing } from '~/data/flush';
import { useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { GlassButton } from './GlassButton';
import { Text } from './Text';

const IN_THE_WAY: Partial<Record<Standing, { title: string; then: string }>> = {
    offline: { title: 'You’re offline', then: 'SplitIT sends everything when you’re back.' },
    wifi: { title: 'This Wi-Fi isn’t letting you through', then: 'It may want you to sign in on its own page first.' },
    slow: { title: 'The connection is very slow', then: 'SplitIT keeps trying.' },
    trouble: { title: 'SplitIT is having trouble', then: 'It isn’t your phone. SplitIT keeps trying.' },
};

export function SyncNote() {
    const { waiting, stuck, sync, real, retryStuck, discardStuck, refresh } = useLedger();
    const { tokens } = useLook();
    if (!real || (waiting === 0 && stuck.length === 0)) return null;
    const blocked = IN_THE_WAY[sync];

    return (
        <GlassSurface kind="thin" style={{ paddingVertical: 16, paddingHorizontal: 18, gap: 14, alignItems: 'center' }}>
            {waiting > 0 ? (
                <View style={{ alignItems: 'center', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {blocked ? <CloudOff size={17} color={tokens.fg2} strokeWidth={2.2} /> : <RefreshCw size={17} color={tokens.fg2} strokeWidth={2.2} />}
                        <Text variant="label">{blocked ? blocked.title : waiting === 1 ? 'Sending 1 change…' : `Sending ${waiting} changes…`}</Text>
                    </View>
                    {blocked ? (
                        <>
                            <Text variant="caption" tone="secondary" style={{ maxWidth: 280 }}>
                                {waiting === 1 ? '1 change is saved on your phone.' : `${waiting} changes are saved on your phone.`} {blocked.then}
                            </Text>
                            <GlassButton kind="thin" contentStyle={{ paddingHorizontal: 22, height: 36, flexDirection: 'row', gap: 6 }} onPress={() => void refresh()}>
                                <RefreshCw size={14} color={tokens.fg} strokeWidth={2.4} />
                                <Text variant="caption" weight="bold">
                                    Try now
                                </Text>
                            </GlassButton>
                        </>
                    ) : null}
                </View>
            ) : null}
            {stuck.map((entry, index) => (
                <View key={entry.change.id} style={{ alignSelf: 'stretch', alignItems: 'center', gap: 6, paddingTop: index === 0 && waiting === 0 ? 0 : 14, borderTopWidth: index === 0 && waiting === 0 ? 0 : 1, borderTopColor: tokens.border }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TriangleAlert size={17} color={tokens.danger} strokeWidth={2.2} />
                        <Text variant="label" style={{ flexShrink: 1 }}>
                            Couldn’t save {entry.label}
                        </Text>
                    </View>
                    <Text variant="caption" tone="secondary" style={{ maxWidth: 280 }}>
                        {entry.why}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, alignSelf: 'stretch' }}>
                        <GlassButton kind="accent" style={{ flex: 1 }} contentStyle={{ height: 40 }} onPress={() => retryStuck(entry.change.id)}>
                            <Text variant="caption" weight="bold" tone="onAccent">
                                Try again
                            </Text>
                        </GlassButton>
                        <GlassButton kind="thin" style={{ flex: 1 }} contentStyle={{ height: 40 }} onPress={() => discardStuck(entry.change.id)}>
                            <Text variant="caption" weight="bold">
                                Let it go
                            </Text>
                        </GlassButton>
                    </View>
                </View>
            ))}
        </GlassSurface>
    );
}
