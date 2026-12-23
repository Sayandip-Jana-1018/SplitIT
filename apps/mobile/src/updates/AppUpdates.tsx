/**
 * Keeps SplitIT current without the Play Store.
 *
 * Code (screens, words, fixes) comes over the air: expo-updates asks EAS Update when the app opens,
 * and this asks again when it comes back to the front (at most every half hour). What it fetches
 * runs from the next start, or at once from the "New version ready" note.
 *
 * A change to the native parts can't come over the air: it needs a new APK. When the newest app
 * release (newBuild.ts) is a newer build for a different runtime, a sheet offers it. Update
 * downloads the APK and hands it to Android's installer, which asks you to confirm: outside the
 * Play Store, Android never installs an app on its own.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Updates from 'expo-updates';
import { RotateCw, Sparkles } from '~/ui/icons';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassSurface } from '~/glass/GlassSurface';
import { GlassLayer } from '~/glass/layer';
import { Appear } from '~/ui/Appear';
import { useLook } from '~/theme/ThemeProvider';
import { GlassButton, tap } from '~/ui/GlassButton';
import { Sheet } from '~/ui/Sheet';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';
import { LATEST_URL, megabytes, readLatest, shouldOffer, type NewBuild, type Snooze } from './newBuild';

const OVER_THE_AIR_EVERY_MS = 30 * 60_000;
const NEW_BUILD_EVERY_MS = 6 * 60 * 60_000;
const SNOOZE_MS = 24 * 60 * 60_000;
const SNOOZE_KEY = 'splitit:new-build-snooze:v1';
/** Android's flag that lets the installer read the downloaded APK. */
const GRANT_READ_URI_PERMISSION = 1;

/** Only the installed Android app updates itself: not Expo Go, a development build or the web preview. */
const INSTALLED = Platform.OS === 'android' && !__DEV__ && Application.applicationId === 'app.splitit';
const THIS_BUILD = Number(Application.nativeBuildVersion) || 0;

/** "0.1.0 · build 57 · updated 29 Nov", for Profile; just the version where there is no build of its own. */
export function buildLabel(): string {
    if (!INSTALLED) return Application.nativeApplicationVersion ?? '';
    const updated = !Updates.isEmbeddedLaunch && Updates.createdAt ? `updated ${Updates.createdAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : null;
    return [Application.nativeApplicationVersion, `build ${THIS_BUILD}`, updated].filter(Boolean).join(' · ');
}

interface AppUpdatesValue {
    /** From Profile: both checks now, and a word on what was found. */
    checkNow: () => Promise<void>;
    checking: boolean;
}

const AppUpdatesContext = createContext<AppUpdatesValue>({ checkNow: async () => undefined, checking: false });
export const useAppUpdates = () => useContext(AppUpdatesContext);

async function readSnooze(): Promise<Snooze | null> {
    try {
        const raw = await AsyncStorage.getItem(SNOOZE_KEY);
        const value = raw ? (JSON.parse(raw) as Snooze) : null;
        return value && typeof value.versionCode === 'number' && typeof value.until === 'number' ? value : null;
    } catch {
        return null;
    }
}

async function fetchLatest(): Promise<NewBuild | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
        const response = await fetch(LATEST_URL, { cache: 'no-store', signal: controller.signal });
        return response.ok ? readLatest(await response.json()) : null;
    } finally {
        clearTimeout(timer);
    }
}

export function AppUpdatesProvider({ children }: { children: ReactNode }) {
    const toast = useToast();
    const [offer, setOffer] = useState<NewBuild | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const [installing, setInstalling] = useState(false);
    const [checking, setChecking] = useState(false);
    // Opening the app has just checked over the air (ON_LOAD): the clock for the next check starts on mount.
    const lastOverTheAir = useRef(0);
    const lastNewBuild = useRef(0);

    /** A newer APK, offered unless put off. Quiet on any failure: the next check tries again. */
    const checkNewBuild = useCallback(async (asked: boolean): Promise<'offered' | 'none' | 'failed'> => {
        lastNewBuild.current = Date.now();
        try {
            const latest = await fetchLatest();
            if (!latest) return 'none';
            const offerIt = shouldOffer(latest, { build: THIS_BUILD, runtime: Updates.runtimeVersion }, await readSnooze(), Date.now(), asked);
            if (offerIt) setOffer(latest);
            return offerIt ? 'offered' : 'none';
        } catch {
            return 'failed';
        }
    }, []);

    /** New code over the air: fetched now, used from the next start or the note's Restart. */
    const checkOverTheAir = useCallback(async (): Promise<'fetched' | 'none' | 'failed'> => {
        lastOverTheAir.current = Date.now();
        if (!Updates.isEnabled) return 'none';
        try {
            const found = await Updates.checkForUpdateAsync();
            if (!found.isAvailable) return 'none';
            await Updates.fetchUpdateAsync();
            return 'fetched';
        } catch {
            return 'failed';
        }
    }, []);

    // Opening the app already checks over the air (app.json, ON_LOAD); a new build is looked for a moment later.
    useEffect(() => {
        if (!INSTALLED) return;
        lastOverTheAir.current = Date.now();
        const first = setTimeout(() => void checkNewBuild(false), 4000);
        const listener = AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            const now = Date.now();
            if (now - lastOverTheAir.current > OVER_THE_AIR_EVERY_MS) void checkOverTheAir();
            if (now - lastNewBuild.current > NEW_BUILD_EVERY_MS) void checkNewBuild(false);
        });
        return () => {
            clearTimeout(first);
            listener.remove();
        };
    }, [checkNewBuild, checkOverTheAir]);

    const checkNow = useCallback(async () => {
        if (!INSTALLED) {
            toast('Updates come to the installed app, not this preview', 'info');
            return;
        }
        setChecking(true);
        try {
            if ((await checkNewBuild(true)) === 'offered') return;
            const overTheAir = await checkOverTheAir();
            if (overTheAir === 'fetched') toast('A new version is downloaded. Restart to use it');
            else if (overTheAir === 'failed') toast('Couldn’t check just now. Try again with a connection', 'info');
            else toast('You have the newest version');
        } finally {
            setChecking(false);
        }
    }, [checkNewBuild, checkOverTheAir, toast]);

    const later = useCallback(() => {
        if (offer) AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({ versionCode: offer.versionCode, until: Date.now() + SNOOZE_MS } satisfies Snooze)).catch(() => undefined);
        setOffer(null);
    }, [offer]);

    /** Download the APK (with progress) and open Android's installer on it; the browser if anything goes wrong. */
    const install = useCallback(async () => {
        if (!offer || installing) return;
        setInstalling(true);
        setProgress(0);
        try {
            const target = new File(Paths.cache, `SplitIT-${offer.versionCode}.apk`);
            // Already here, whole, from a try that stopped at Android's question: no second download.
            const whole = target.exists && offer.sizeBytes !== null && target.size === offer.sizeBytes;
            if (target.exists && !whole) target.delete();
            const file = whole
                ? target
                : await File.createDownloadTask(offer.apk, target, {
                      onProgress: ({ bytesWritten, totalBytes }) => setProgress(totalBytes > 0 ? bytesWritten / totalBytes : null),
                  }).downloadAsync();
            if (!file) throw new Error('download stopped');
            setOffer(null);
            await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
                data: file.contentUri,
                type: 'application/vnd.android.package-archive',
                flags: GRANT_READ_URI_PERMISSION,
            });
        } catch {
            toast('Opening the download in your browser instead', 'info');
            await Linking.openURL(offer.apk).catch(() => undefined);
        } finally {
            setInstalling(false);
            setProgress(null);
        }
    }, [offer, installing, toast]);

    const value = useMemo(() => ({ checkNow, checking }), [checkNow, checking]);
    const size = offer ? megabytes(offer.sizeBytes) : null;

    return (
        <AppUpdatesContext.Provider value={value}>
            {children}
            <ReadyNote />
            <Sheet
                open={offer !== null}
                onClose={installing ? () => undefined : later}
                title="A new version of SplitIT"
                hint={`This one updates parts of the app on your phone, so Android installs it: tap Update when it asks (it may check the app for a minute first). Your groups and expenses stay as they are.${size ? ` About ${size}.` : ''}`}
            >
                {offer?.notes ? (
                    <Text variant="caption" tone="secondary">
                        What’s new: {offer.notes}
                    </Text>
                ) : null}
                <GlassButton kind="accent" contentStyle={{ height: 54 }} disabled={installing} onPress={() => void install()} accessibilityLabel="Update SplitIT">
                    <Text variant="heading" tone="onAccent">
                        {installing ? (progress === null ? 'Downloading…' : `Downloading… ${Math.round(progress * 100)}%`) : 'Update now'}
                    </Text>
                </GlassButton>
                <GlassButton kind="thin" contentStyle={{ height: 48 }} disabled={installing} onPress={later}>
                    <Text variant="label">Later</Text>
                </GlassButton>
            </Sheet>
        </AppUpdatesContext.Provider>
    );
}

/**
 * "A new version is ready", once an over-the-air update has downloaded: a card of glass just under
 * the top bar (never over its buttons), with Later and Restart now. The update runs at the next
 * start either way; Restart now is for using it straight away.
 */
function ReadyNote() {
    const { isUpdatePending, downloadedUpdate } = Updates.useUpdates();
    const [dismissed, setDismissed] = useState<string | null>(null);
    const id = downloadedUpdate?.updateId ?? 'pending';
    if (!INSTALLED || !isUpdatePending || dismissed === id) return null;
    return <ReadyCard onLater={() => setDismissed(id)} onRestart={() => void Updates.reloadAsync().catch(() => undefined)} />;
}

/** The card itself. */
function ReadyCard({ onLater, onRestart }: { onLater: () => void; onRestart: () => void }) {
    const { tokens } = useLook();
    const insets = useSafeAreaInsets();
    return (
        // Below the top bar: its buttons (you, search, the bell, the look) stay free to tap.
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: insets.top + 76, alignItems: 'center', paddingHorizontal: 20 }}>
            <Appear style={{ width: '100%', maxWidth: 400 }}>
                <GlassLayer>
                    <GlassSurface kind="thick" radius={28} style={{ alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 }}>
                        <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.accent, marginBottom: 4 }}>
                            <Sparkles size={20} color={tokens.onAccent} strokeWidth={2.4} />
                        </View>
                        <Text variant="heading" accessibilityRole="header">A new version is ready</Text>
                        <Text variant="caption" tone="secondary" style={{ maxWidth: 280 }}>
                            Restart SplitIT to start using it. It takes a second, and nothing you were doing is lost.
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 10 }}>
                            <GlassButton kind="thin" style={{ flex: 1 }} contentStyle={{ height: 46 }} accessibilityLabel="Later: use the new version from the next start" onPress={() => {
                                tap();
                                onLater();
                            }}>
                                <Text variant="label">Later</Text>
                            </GlassButton>
                            <GlassButton kind="accent" style={{ flex: 1.3 }} contentStyle={{ height: 46, flexDirection: 'row', gap: 8 }} accessibilityLabel="Restart SplitIT now to use the new version" onPress={() => {
                                tap();
                                onRestart();
                            }}>
                                <RotateCw size={16} color={tokens.onAccent} strokeWidth={2.6} />
                                <Text variant="label" weight="bold" tone="onAccent">
                                    Restart now
                                </Text>
                            </GlassButton>
                        </View>
                    </GlassSurface>
                </GlassLayer>
            </Appear>
        </View>
    );
}
