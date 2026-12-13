/**
 * Trip recap: the trip as a short story, a page at a time at your own pace (swipe, tap a line at
 * the top, or Next), and a card at its end to share. The same pages and words as the website's
 * (src/lib/recap.ts), worked out from the phone's own copy, so it opens at once and offline.
 *
 * It shares the picture the website shares, drawn by the server (src/ui/recapPicture.ts). The demo,
 * whose trips the server never saw, and a phone that's offline share the same words as a message.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ChartPie, ChevronLeft, ChevronRight, HandCoins, Scale, Share2, Wallet, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Share, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { dayRange, percentWords, recapCategoryName, recapCounts, recapFacts, recapMessage, recapStory, type RecapCategory, type RecapPage, type TripRecap } from '@/lib/recap';
import { formatCurrency } from '@/lib/utils';
import { ME } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { groupRecap } from '~/data/recap';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { Appear } from '~/ui/Appear';
import { knownCategory } from '~/ui/category';
import { Chips } from '~/ui/Chips';
import { EmptyState } from '~/ui/EmptyState';
import { GlassButton, tap } from '~/ui/GlassButton';
import { Header } from '~/ui/Header';
import { Screen } from '~/ui/Screen';
import { Segmented } from '~/ui/Segmented';
import { Text } from '~/ui/Text';
import { CategoryTile } from '~/ui/Tile';
import { TripCoin } from '~/ui/TripCoin';
import { useToast } from '~/ui/Toast';
import { canShareRecapPicture, shareRecapPicture } from '~/ui/recapPicture';

export default function Recap() {
    const params = useLocalSearchParams<{ group?: string }>();
    const { ledger } = useLedger();
    const [tripId, setTripId] = useState<string | null>(null);
    const group = ledger.groups.find((candidate) => candidate.id === params.group);
    const told = group ? groupRecap(ledger, group.id, tripId) : null;

    return (
        <Screen tabBar={false}>
            <Header title="Trip recap" eyebrow={group ? `${group.emoji} ${group.name}` : undefined} />
            {told && told.trips.length > 1 ? (
                <Chips rail label="Trip" options={told.trips.map((trip) => ({ id: trip.id, label: trip.title }))} value={told.trip.id} onChange={setTripId} />
            ) : null}
            {group && told?.recap ? (
                <Story key={told.trip.id} groupId={group.id} tripId={group.trips?.length ? told.trip.id : null} title={told.trip.title} emoji={group.emoji} recap={told.recap} />
            ) : (
                <EmptyState
                    emoji="🧳"
                    title={group ? 'Nothing to tell yet' : 'This group isn’t here any more'}
                    hint={group ? 'Add the trip’s first expense, and its story starts here.' : 'It may have been deleted, or you may have left it.'}
                    action={
                        group ? (
                            <GlassButton kind="accent" contentStyle={{ height: 46, paddingHorizontal: 22 }} onPress={() => router.push({ pathname: '/add', params: { group: group.id } })}>
                                <Text variant="label" weight="bold" tone="onAccent">
                                    Add an expense
                                </Text>
                            </GlassButton>
                        ) : undefined
                    }
                />
            )}
        </Screen>
    );
}

/** `tripId`: the trip as the server knows it; null for a copy from before trips were sent. */
function Story({ groupId, tripId, title, emoji, recap }: { groupId: string; tripId: string | null; title: string; emoji: string; recap: TripRecap }) {
    const { tokens, paletteId } = useLook();
    const { personOf, real, waiting, refresh } = useLedger();
    const toast = useToast();
    const { height } = useWindowDimensions();
    const [index, setIndex] = useState(0);
    const [hidden, setHidden] = useState(false);
    const [drawing, setDrawing] = useState(false);
    // Leaving while it's drawn means not sharing it after all.
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    const story = recapStory(recap, { title, nameOf: (id) => (id === ME ? 'You' : personOf(id).first), money: formatCurrency });
    const last = story.length;
    const page: RecapPage | undefined = story[index];
    // What you share is read by others: you go by your name in it.
    const shared = { nameOf: (id: string) => personOf(id).first, money: formatCurrency, hideAmounts: hidden };

    const goTo = (next: number) => {
        if (next < 0 || next > last) return;
        tap();
        setIndex(next);
    };
    const turn = (by: number) => goTo(index + by);
    const swipe = Gesture.Pan()
        .activeOffsetX([-20, 20])
        .failOffsetY([-14, 14])
        .onEnd((event) => {
            if (event.translationX < -50) scheduleOnRN(turn, 1);
            else if (event.translationX > 50) scheduleOnRN(turn, -1);
        });
    // Closing the Share sheet, or a phone with nothing to share to, changes nothing here.
    const shareWords = () => void Share.share({ message: recapMessage(recap, { title, ...shared }) }).catch(() => undefined);
    const share = async () => {
        if (!real || !canShareRecapPicture) return shareWords();
        setDrawing(true);
        try {
            // The server draws what it has: anything still on this phone goes to it first.
            if (waiting > 0) await refresh();
            await shareRecapPicture(groupId, { trip: tripId, hideAmounts: hidden, palette: paletteId }, () => here.current);
        } catch {
            if (!here.current) return;
            toast('Couldn’t draw the picture, so here it is in words', 'info');
            shareWords();
        } finally {
            if (here.current) setDrawing(false);
        }
    };

    return (
        <View style={{ gap: 14 }}>
            <GestureDetector gesture={swipe}>
                <GlassSurface radius={32} style={{ minHeight: Math.max(420, Math.min(560, height * 0.56)), paddingBottom: 24 }}>
                    <View style={{ flexDirection: 'row', gap: 5, paddingHorizontal: 22, paddingTop: 6 }}>
                        {[...story.map((each) => each.eyebrow), 'A card to share'].map((name, place) => (
                            <Pressable
                                key={name}
                                accessibilityRole="button"
                                accessibilityLabel={`${place + 1} of ${last + 1}: ${name}`}
                                accessibilityState={{ selected: place === index }}
                                onPress={() => goTo(place)}
                                style={{ flex: 1, height: 32, justifyContent: 'center' }}
                            >
                                <View style={{ height: 4, borderRadius: 2, backgroundColor: place <= index ? tokens.accentText : tokens.borderStrong }} />
                            </Pressable>
                        ))}
                    </View>
                    <Appear key={page?.id ?? 'card'} duration={260} rise={14} accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 22, paddingTop: 10 }}>
                        {page ? <Told page={page} recap={recap} emoji={emoji} /> : <Card title={title} emoji={emoji} recap={recap} facts={recapFacts(recap, shared)} hidden={hidden} />}
                    </Appear>
                </GlassSurface>
            </GestureDetector>

            {page ? null : (
                <Segmented
                    options={[
                        { id: 'shown', label: 'Show amounts' },
                        { id: 'hidden', label: 'Hide amounts' },
                    ]}
                    value={hidden ? 'hidden' : 'shown'}
                    onChange={(next) => setHidden(next === 'hidden')}
                />
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
                {index > 0 ? (
                    <GlassButton accessibilityLabel="Previous page" contentStyle={{ width: 56, height: 56 }} onPress={() => turn(-1)}>
                        <ChevronLeft size={22} color={tokens.fg} strokeWidth={2.2} />
                    </GlassButton>
                ) : null}
                <GlassButton kind="accent" style={{ flex: 1 }} contentStyle={{ height: 56, flexDirection: 'row', gap: 8 }} disabled={drawing} onPress={page ? () => turn(1) : () => void share()}>
                    {page ? null : <Share2 size={18} color={tokens.onAccent} strokeWidth={2.3} />}
                    <Text variant="heading" tone="onAccent">
                        {page ? (index === last - 1 ? 'See the card' : 'Next') : drawing ? 'Drawing…' : 'Share'}
                    </Text>
                    {page ? <ChevronRight size={18} color={tokens.onAccent} strokeWidth={2.4} /> : null}
                </GlassButton>
            </View>
        </View>
    );
}

/** One page: its mark, and the one thing it says. */
function Told({ page, recap, emoji }: { page: RecapPage; recap: TripRecap; emoji: string }) {
    const long = page.figure.length;
    return (
        <>
            <Mark page={page} recap={recap} emoji={emoji} />
            <Text variant="label" tone="secondary" style={{ marginTop: 12 }}>
                {page.eyebrow}
            </Text>
            <Text variant={long > 26 ? 'title' : long > 13 ? 'display' : 'hero'} weight="heavy" tabular numberOfLines={3} accessibilityRole="header">
                {page.figure}
            </Text>
            {page.id === 'categories' ? (
                <Categories categories={recap.categories} />
            ) : (
                page.lines.map((line, place) => (
                    <Text key={line} variant="body" weight={place === 0 ? 'bold' : undefined} tone={place === 0 ? 'accent' : 'secondary'}>
                        {line}
                    </Text>
                ))
            )}
        </>
    );
}

const ICONS: Partial<Record<RecapPage['id'], LucideIcon>> = { total: Wallet, yours: ChartPie, often: HandCoins, settled: Scale };

function Mark({ page, recap, emoji }: { page: RecapPage; recap: TripRecap; emoji: string }) {
    const { tokens } = useLook();
    if (page.id === 'open') return <TripCoin emoji={emoji} size={116} />;
    if (page.id === 'settled' && recap.settledIn !== null) return <TripCoin emoji={emoji} square size={96} />;
    if (page.id === 'categories') return <CategoryTile category={recap.categories[0].id} size={66} />;
    if (page.id === 'biggest') return <CategoryTile category={knownCategory(recap.biggest.category)} size={66} />;
    const Icon = ICONS[page.id] ?? Wallet;
    return (
        <View style={{ width: 66, height: 66, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.accentSoft }}>
            <Icon size={30} color={tokens.accentText} strokeWidth={2} />
        </View>
    );
}

/** Where the money went: one bar each in one colour, every one named and counted. */
function Categories({ categories }: { categories: RecapCategory[] }) {
    return (
        <View style={{ alignSelf: 'stretch', gap: 12, marginTop: 8 }}>
            {categories.map((category, place) => (
                <View key={category.id} accessible accessibilityLabel={`${recapCategoryName(category.id)}, ${formatCurrency(category.amount)}, ${percentWords(category.percent)}`} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                        <Text variant="label" align="left" numberOfLines={1} style={{ flexShrink: 1 }}>
                            {recapCategoryName(category.id)}
                        </Text>
                        <Text variant="label" tone="secondary" align="right" tabular>
                            {`${formatCurrency(category.amount)} · ${percentWords(category.percent)}`}
                        </Text>
                    </View>
                    <Bar percent={category.percent} place={place} />
                </View>
            ))}
        </View>
    );
}

function Bar({ percent, place }: { percent: number; place: number }) {
    const { tokens, calm } = useLook();
    const grown = useSharedValue(calm ? 1 : 0);
    useEffect(() => {
        grown.set(calm ? 1 : withDelay(120 + place * 60, withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) })));
    }, [calm, grown, place]);
    const width = Math.max(2, percent);
    const grow = useAnimatedStyle(() => ({ width: `${width * grown.value}%` }));
    return (
        <View style={{ height: 6, borderRadius: 3, backgroundColor: tokens.chip, overflow: 'hidden' }}>
            <Animated.View style={[{ height: 6, borderRadius: 3, backgroundColor: tokens.accentText }, grow]} />
        </View>
    );
}

/** The story on one card: what the message says, as it will be sent. */
function Card({ title, emoji, recap, facts, hidden }: { title: string; emoji: string; recap: TripRecap; facts: ReturnType<typeof recapFacts>; hidden: boolean }) {
    const { tokens } = useLook();
    return (
        <>
            <TripCoin emoji={emoji} size={64} />
            <Text variant="title" weight="heavy" numberOfLines={2}>
                {title}
            </Text>
            <Text variant="label" tone="secondary">
                {dayRange(recap.firstDay, recap.lastDay)}
            </Text>
            <View style={{ alignItems: 'center', marginVertical: 8 }}>
                <Text variant="label" tone="secondary">
                    {hidden ? 'Together for' : 'Together we spent'}
                </Text>
                <Text variant="display" weight="heavy" tabular>
                    {hidden ? (recap.days === 1 ? '1 day' : `${recap.days} days`) : formatCurrency(recap.total)}
                </Text>
                <Text variant="label" weight="bold" tone="accent">
                    {recapCounts(recap).split(' · ').slice(hidden ? 1 : 0).join(' · ')}
                </Text>
            </View>
            <View style={{ alignSelf: 'stretch' }}>
                {facts.map((fact) => (
                    <View key={fact.label} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: tokens.border }}>
                        <Text variant="label" tone="secondary" align="left">
                            {fact.label}
                        </Text>
                        <View style={{ flexShrink: 1 }}>
                            <Text variant="label" weight="bold" align="right" numberOfLines={1} style={{ alignSelf: 'stretch' }}>
                                {fact.value}
                            </Text>
                            <Text variant="caption" weight="bold" tone="accent" align="right" tabular style={{ alignSelf: 'stretch' }}>
                                {fact.note}
                            </Text>
                        </View>
                    </View>
                ))}
            </View>
        </>
    );
}
