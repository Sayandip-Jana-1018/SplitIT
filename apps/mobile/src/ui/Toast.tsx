/**
 * A short message on a pill of glass at the top of the screen, which says what just happened. When
 * money moved, its tick is a coin that turns over (src/lib/moments.ts): `money` for an expense added
 * or a payment recorded, `square` for a settlement that leaves nothing owed, which also bursts.
 */
import { Check, Info } from '~/ui/icons';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { MOMENT_TIMING } from '@/lib/moments';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassSurface } from '~/glass/GlassSurface';
import { GlassLayer } from '~/glass/layer';
import { useLook } from '~/theme/ThemeProvider';
import { feel } from './haptics';
import { MomentCoin } from './MomentCoin';
import { Text } from './Text';

interface Message {
    id: number;
    text: string;
    tone: 'done' | 'info' | 'money' | 'square';
}

const ToastContext = createContext<(text: string, tone?: Message['tone']) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
    const insets = useSafeAreaInsets();
    const { tokens, calm, solid } = useLook();
    const [message, setMessage] = useState<Message | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const show = useCallback((text: string, tone: Message['tone'] = 'done') => {
        if (timer.current) clearTimeout(timer.current);
        setMessage({ id: Date.now(), text, tone });
        // Something saved or settled: you feel it too, and all square most of all.
        if (tone !== 'info') feel(tone === 'square' ? 'celebrate' : 'success');
        timer.current = setTimeout(() => setMessage(null), MOMENT_TIMING.hold[tone === 'info' ? 'done' : tone]);
    }, []);

    const Icon = message?.tone === 'info' ? Info : Check;
    const moment = message?.tone === 'money' || message?.tone === 'square' ? message.tone : null;
    // Static turns the pill over (dark on a light page, light on a dark one), as native toasts do.
    const inverted = solid;
    return (
        <ToastContext.Provider value={show}>
            {children}
            {/* Always here, even when empty: a screen reader says what appears in it, but not a message that arrives together with it. */}
            <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, alignItems: 'center' }}>
                {message ? (
                    <Animated.View key={message.id} entering={calm ? undefined : FadeInUp.springify().damping(16)} exiting={calm ? undefined : FadeOutUp.duration(220)}>
                        <GlassLayer always>
                            <GlassSurface
                                kind="thick"
                                radius={999}
                                style={[
                                    { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 18, maxWidth: 360 },
                                    // The coin is taller than a tick, so the pill gives it the room its padding would.
                                    moment ? { gap: 10, paddingVertical: 7, paddingLeft: 8 } : null,
                                    inverted ? { backgroundColor: tokens.fg, borderColor: 'transparent' } : null,
                                ]}
                            >
                                {moment ? (
                                    <MomentCoin level={moment} />
                                ) : inverted ? (
                                    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: tokens.accent, alignItems: 'center', justifyContent: 'center' }}>
                                        <Icon size={13} color={tokens.onAccent} strokeWidth={3} />
                                    </View>
                                ) : (
                                    <Icon size={18} color={tokens.accentText} strokeWidth={2.6} />
                                )}
                                <Text variant="label" style={inverted ? { color: tokens.bg } : undefined}>
                                    {message.text}
                                </Text>
                            </GlassSurface>
                        </GlassLayer>
                    </Animated.View>
                ) : null}
            </View>
        </ToastContext.Provider>
    );
}

export const useToast = () => useContext(ToastContext);
