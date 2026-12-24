/**
 * Adding an expense: the amount on a keypad under the thumb, what it was for (the category is
 * guessed from that), the group, who paid, and how it splits: equally among the people you pick,
 * by exact amounts, by percentages, or by shares. Every split goes through the website's own
 * rules (resolveSplits), so the app can never save one the server would refuse. Shares are saved
 * as exact amounts, which the server already knows, with the shares kept to show later.
 *
 * Opened with an expense (`edit`), the same screen changes it: everything but who paid and the
 * group, which the server keeps as they are.
 *
 * The mic at the top fills it from what you say (VoiceEntry.tsx): the amount, what it was for, who
 * paid and who shares it, equally or by the amounts you said.
 *
 * Paste fills it from a payment message you copied (your bank's SMS, a UPI app's alert), read on the
 * phone by the same reader auto-capture will use (src/lib/payments/alert.ts): the text never leaves it.
 *
 * Opened from a scanned bill (scan.tsx), it starts filled in: the printed total, the shop's name and
 * the category, and the photo is kept as the new expense's receipt.
 *
 * Personal (Phase 6 step 3), the first choice of group: money that's only yours, with no one to
 * split it with. Paid by and Who's in go; it's saved apart from every group and balance. Opened
 * with one (`personal`), the same screen changes or deletes it.
 *
 * Repeat (Phase 6 step 4), on a new one only: weekly, monthly or yearly, it is added again on its
 * day from then on (rent, Wi-Fi, a subscription), as you paid it and split it this time. The
 * server sets it up with the expense; Recurring (recurring.tsx) shows, pauses and stops them.
 *
 * The home-screen widget and the quick tile open it directly (splitit://add), the app closed or not:
 * it waits until the app knows who you are, and signed out it goes to Welcome.
 */
import * as Clipboard from 'expo-clipboard';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Check, ChevronDown, ClipboardPaste, Minus, Plus, X } from '~/ui/icons';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ParsedVoice } from '@/lib/contract/v1';
import { isRepeat, REPEATS, type Repeat } from '@/lib/recurring';
import { payeeOf, readPaymentAlert } from '@/lib/payments/alert';
import { Alert, Pressable, TextInput, View } from 'react-native';
import { inferCategory } from '@/lib/categoryInference';
import { resolveSplits, type SplitRequest } from '@/lib/expenseSplits';
import { checkPayers, mainPayer } from '@/lib/payers';
import { lockedFromShares, planSplit, restPhrase, settleRestOn } from '@/lib/splitModel';
import { sharesByWeight } from '@/lib/splits';
import { useAuth } from '~/auth/AuthProvider';
import { ME, type Expense, type Group, type PersonalItem } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { GlassSurface } from '~/glass/GlassSurface';
import { useLook } from '~/theme/ThemeProvider';
import { FONT, largeText } from '~/theme/type';
import { CATEGORY_IDS, categoryEmoji, categoryLabel, knownCategory } from '~/ui/category';
import { Chips } from '~/ui/Chips';
import { EmptyState } from '~/ui/EmptyState';
import { Field } from '~/ui/Field';
import { GlassButton, tap } from '~/ui/GlassButton';
import { GroupActions } from '~/ui/GroupActions';
import { Header } from '~/ui/Header';
import { Keypad } from '~/ui/Keypad';
import { rupees } from '~/ui/money';
import { Avatar } from '~/ui/Avatar';
import { Screen } from '~/ui/Screen';
import { SeveralPayers } from '~/ui/SeveralPayers';
import { Segmented } from '~/ui/Segmented';
import { Text } from '~/ui/Text';
import { useToast } from '~/ui/Toast';
import { VoiceButton, VoiceEntry, type VoiceHandle } from '~/ui/VoiceEntry';

type Share = { userId: string; amount: number };

const REPEAT_CHIP: Record<Repeat, string> = { week: 'Weekly', month: 'Monthly', year: 'Yearly' };
const REPEAT_WORD: Record<Repeat, string> = { week: 'every week', month: 'every month', year: 'every year' };
/**
 * The ways to split. `amounts` is the everyday one (src/lib/splitModel.ts): tick who's in, type an
 * amount for anyone, the rest shared equally. Percent and shares sit behind "More options", with Repeat.
 */
type SplitMode = 'amounts' | 'percentage' | 'shares';

/** "1,234.5" → 123450 paise; anything that isn't a number is nothing. */
const toPaise = (text: string | undefined) => {
    const value = Number((text ?? '').replace(/,/g, ''));
    return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
};

/** Keeps what's typed to digits and one dot, at most two places after it. */
const decimal = (text: string) => {
    const [whole = '', ...rest] = text.replace(/[^0-9.]/g, '').split('.');
    return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
};

/** An even start for exact amounts, percentages or shares, so a new split already adds up. */
function evenly(memberIds: string[], amount: number, type: SplitMode): Record<string, string> {
    if (type === 'shares') return Object.fromEntries(memberIds.map((id) => [id, '1']));
    if (type === 'percentage') {
        const base = Math.floor(10_000 / memberIds.length) / 100;
        const last = Math.round((100 - base * (memberIds.length - 1)) * 100) / 100;
        return Object.fromEntries(memberIds.map((id, index) => [id, String(index === memberIds.length - 1 ? last : base)]));
    }
    const resolved = resolveSplits({ amount, splitType: 'equal' }, memberIds);
    if (!resolved.ok) return {};
    return Object.fromEntries(resolved.splits.map((share) => [share.userId, String(share.amount / 100)]));
}

/** "4800", "3525.75", "12.5": paise as the keypad would have typed them. */
/** The Paid by chip for "several people paid". */
const SEVERAL = '__several__';

const typedAmount = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');

/** The split as the screen holds it, from an expense being changed. */
function splitFrom(expense: Expense, group: Group): { mode: SplitMode; among: string[]; typed: Record<string, string>; locked: Record<string, string> } {
    if (expense.weights) return { mode: 'shares', among: group.memberIds, typed: Object.fromEntries(group.memberIds.map((id) => [id, String(expense.weights?.[id] ?? 0)])), locked: {} };
    if (expense.splitType === 'equal' || expense.splitType === 'custom') {
        const start = lockedFromShares(expense.splits, expense.splitType === 'equal');
        return { mode: 'amounts', among: start.included, typed: {}, locked: Object.fromEntries(Object.entries(start.locked).map(([id, paise]) => [id, typedAmount(paise)])) };
    }
    // Percentages back from paise, to two places, the last taking what rounding left so they add to 100.
    const percents = expense.splits.map((share) => ({ id: share.userId, value: Math.round((share.amount / expense.amount) * 10_000) / 100 }));
    const rest = Math.round((100 - percents.slice(0, -1).reduce((sum, entry) => sum + entry.value, 0)) * 100) / 100;
    return { mode: 'percentage', among: group.memberIds, typed: Object.fromEntries(percents.map((entry, index) => [entry.id, String(index === percents.length - 1 ? rest : entry.value)])), locked: {} };
}

export default function Add() {
    const { status } = useAuth();
    if (status === 'loading') return null;
    if (status === 'signed_out') return <Redirect href="/" />;
    return <AddExpense />;
}

function AddExpense() {
    const params = useLocalSearchParams<{ group?: string; edit?: string; personal?: string; amount?: string; title?: string; category?: string; receipt?: string; repeat?: string }>();
    const { ledger, idNow } = useLedger();
    // The expense as it was when the screen opened: what the edit is measured against.
    const [original] = useState(() => (params.edit ? ledger.expenses.find((expense) => expense.id === idNow(params.edit!)) : undefined));
    const [originalPersonal] = useState(() => (params.personal ? ledger.personal.find((item) => item.id === idNow(params.personal!)) : undefined));
    if ((params.edit && !original) || (params.personal && !originalPersonal)) {
        return (
            <Screen tabBar={false}>
                <Header title="Edit expense" close />
                <EmptyState emoji="🧾" title="That expense is gone" hint="It was deleted, maybe on another phone or on the website." />
            </Screen>
        );
    }
    // Opened before your groups have loaded (a share to SplitIT while it was closed), or with none yet:
    // a group expense needs a group, so it waits here and opens, filled in, the moment one is there.
    // One just for you needs none.
    if (ledger.groups.length === 0 && !originalPersonal && params.group !== PERSONAL_PARAM) {
        return (
            <Screen tabBar={false}>
                <Header title="New expense" close />
                <EmptyState emoji="👥" title="No group to add it to yet" hint="Your groups are still loading, or you’re not in one yet. Make one for a trip, a flat or a dinner, or join with an invite link." />
                <GroupActions />
                <GlassButton kind="thin" contentStyle={{ height: 50 }} onPress={() => router.setParams({ group: PERSONAL_PARAM })}>
                    <Text variant="label">Add one just for you</Text>
                </GlassButton>
            </Screen>
        );
    }
    // A bill nobody could read still brings its photo, for the expense typed in by hand.
    const scanned = params.amount || params.receipt ? { amount: Number(params.amount ?? 0), title: params.title ?? '', category: params.category, receipt: params.receipt } : undefined;
    return <ExpenseForm original={original} originalPersonal={originalPersonal} startGroup={params.group} scanned={scanned} startRepeat={isRepeat(params.repeat) ? params.repeat : undefined} />;
}

/** `/add?group=personal`: a new one just for you. */
const PERSONAL_PARAM = 'personal';
/** The Group chip that means "just you". */
const PERSONAL = '__personal__';
/** The form's group while it's personal and you're in none: nobody to split with but you. */
const NO_GROUP: Group = { id: '', name: 'Personal', emoji: '👤', memberIds: [ME] };

/** A bill read by the scan: what the new expense starts with. */
interface Scanned {
    amount: number;
    title: string;
    category?: string;
    receipt?: string;
}

/** `startRepeat`: "Add a repeating expense" (on Recurring) opens More options with this repeat chosen. */
function ExpenseForm({ original, originalPersonal, startGroup, scanned, startRepeat }: { original?: Expense; originalPersonal?: PersonalItem; startGroup?: string; scanned?: Scanned; startRepeat?: Repeat }) {
    const { tokens } = useLook();
    const { ledger, real, personOf, addExpense, editExpense, setReceipt, addPersonal, editPersonal, deletePersonal } = useLedger();
    const toast = useToast();
    const auth = useAuth();

    const [groupId, setGroupId] = useState(() =>
        originalPersonal || startGroup === PERSONAL_PARAM ? PERSONAL : (original?.groupId ?? (ledger.groups.some((candidate) => candidate.id === startGroup) ? startGroup! : (ledger.groups[0]?.id ?? PERSONAL))),
    );
    const personal = groupId === PERSONAL;
    const group = ledger.groups.find((candidate) => candidate.id === groupId) ?? ledger.groups[0] ?? NO_GROUP;
    const [start] = useState(() => (original ? splitFrom(original, group) : null));
    const edited = original ?? originalPersonal;
    const [amount, setAmount] = useState(() => (edited ? typedAmount(edited.amount) : scanned && scanned.amount > 0 ? typedAmount(scanned.amount) : ''));
    const [title, setTitle] = useState(edited?.title ?? scanned?.title ?? '');
    const [picked, setPicked] = useState<string | null>(edited?.category ?? (scanned?.category && scanned.category !== 'general' ? scanned.category : null));
    const [choosingCategory, setChoosingCategory] = useState(false);
    const [repeat, setRepeat] = useState<Repeat | 'never'>(startRepeat ?? 'never');
    // Only a new, real expense can repeat (an edit changes one expense; the demo has no server to repeat it).
    const canRepeat = !edited && real;
    const repeating = canRepeat && repeat !== 'never' ? repeat : undefined;
    const [payerId, setPayerId] = useState(original?.payerId ?? ME);
    // Several payers (Phase 6 step 2): each one's part, as typed.
    const [several, setSeveral] = useState(() => Boolean(original?.payers && original.payers.length > 1));
    const [paidTyped, setPaidTyped] = useState<Record<string, string>>(() => (original?.payers ? Object.fromEntries(original.payers.map((part) => [part.userId, typedAmount(part.amount)])) : {}));
    const [splitType, setSplitType] = useState<SplitMode>(start?.mode ?? 'amounts');
    const [among, setAmong] = useState<string[]>(start?.among ?? group.memberIds);
    // Percent or shares: what's typed for each person.
    const [typed, setTyped] = useState<Record<string, string>>(start?.typed ?? {});
    // Amounts: what's typed for anyone, in rupees; the rest is shared by everyone else who's in.
    const [locked, setLocked] = useState<Record<string, string>>(start?.locked ?? {});
    // Percent, shares and Repeat wait behind "More options": most expenses are split evenly, once.
    const [moreOptions, setMoreOptions] = useState(Boolean(startRepeat) || Boolean(start && start.mode !== 'amounts'));

    const moreHolds = personal ? (canRepeat ? 'More options: repeat' : null) : canRepeat ? 'More options: percent, shares, repeat' : 'More options: percent, shares';
    const paise = toPaise(amount);
    const guessed = inferCategory(title);
    const category = picked ?? guessed ?? 'general';
    const firstName = useCallback((id: string) => (id === ME ? 'You' : personOf(id).first), [personOf]);

    const chooseGroup = (id: string) => {
        if (id === PERSONAL) {
            setGroupId(PERSONAL);
            return;
        }
        const next = ledger.groups.find((candidate) => candidate.id === id);
        if (!next) return;
        setGroupId(id);
        setPayerId(ME);
        setSeveral(false);
        setPaidTyped({});
        setAmong(next.memberIds);
        setLocked({});
        setTyped(splitType === 'amounts' ? {} : evenly(next.memberIds, paise, splitType));
    };

    const chooseSplit = (type: SplitMode) => {
        setSplitType(type);
        setTyped(type === 'amounts' ? {} : evenly(group.memberIds, paise, type));
    };

    /** In or out of the split; out also forgets what was typed for them. */
    const toggleIn = (id: string) => {
        tap();
        setAmong((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));
        setLocked((current) => {
            if (!(id in current)) return current;
            const next = { ...current };
            delete next[id];
            return next;
        });
    };

    /** Typing an amount fixes it for that person; clearing it lets them share the rest again. */
    const typeFor = (id: string, value: string) =>
        setLocked((current) => {
            const next = { ...current };
            if (value === '') delete next[id];
            else next[id] = value;
            return next;
        });

    const lockedPaise = useMemo(() => Object.fromEntries(Object.entries(locked).map(([id, value]) => [id, toPaise(value)])), [locked]);
    const plan = useMemo(() => planSplit(paise, group.memberIds, among, lockedPaise), [paise, group.memberIds, among, lockedPaise]);

    /** The split as it stands: whether it can be saved, what to say about it, and each share. */
    const split = useMemo((): { ok: boolean; note: string; shares: Share[] } => {
        if (paise <= 0) return { ok: false, note: 'Type the amount on the keypad', shares: [] };
        let request: SplitRequest;
        if (splitType === 'amounts') {
            const problem = plan.problem;
            if (problem?.kind === 'none_in') return { ok: false, note: 'Tick at least one person to share it', shares: [] };
            if (problem?.kind === 'over') return { ok: false, note: `${rupees(problem.by)} more than the expense: lower someone’s amount`, shares: plan.shares };
            if (problem?.kind === 'unplaced') return { ok: false, note: `${rupees(problem.left)} isn’t anyone’s yet`, shares: plan.shares };
            if (!plan.request) return { ok: false, note: 'Type the amount on the keypad', shares: [] };
            request = plan.request;
        } else if (splitType === 'shares') {
            const weights = group.memberIds.map((id) => ({ userId: id, weight: Number(typed[id] || 0) }));
            const count = weights.reduce((sum, entry) => sum + entry.weight, 0);
            if (count <= 0) return { ok: false, note: 'Give someone at least one share', shares: [] };
            request = { amount: paise, splitType: 'custom', splits: sharesByWeight(paise, weights).filter((share) => share.amount > 0) };
        } else {
            const percents = group.memberIds.map((id) => ({ userId: id, weight: Number(typed[id] || 0) }));
            const total = Math.round(percents.reduce((sum, entry) => sum + entry.weight, 0) * 100) / 100;
            if (total !== 100) return { ok: false, note: `${total}% of 100% shared out`, shares: percents.map(({ userId, weight }) => ({ userId, amount: Math.round((paise * weight) / 100) })) };
            request = { amount: paise, splitType, splits: sharesByWeight(paise, percents).filter((share) => share.amount > 0) };
        }
        const resolved = resolveSplits(request, group.memberIds);
        if (!resolved.ok) return { ok: false, note: resolved.error, shares: [] };
        // What it means, in a few words: an equal split, or who takes what's left.
        const people = (count: number) => (count === 1 ? '1 person' : `${count} people`);
        const note =
            splitType !== 'amounts'
                ? 'Adds up exactly'
                : Object.keys(lockedPaise).some((id) => among.includes(id))
                  ? plan.sharingRest.length > 0
                      ? `Adds up · ${restPhrase(plan.sharingRest.map(firstName))}`
                      : 'Adds up exactly'
                  : `${rupees(resolved.splits[0]?.amount ?? 0)} each · ${people(resolved.splits.length)}`;
        return { ok: true, note, shares: resolved.splits };
    }, [paise, splitType, typed, group.memberIds, plan, lockedPaise, among, firstName]);

    const paidParts = several ? group.memberIds.map((id) => ({ userId: id, amount: toPaise(paidTyped[id]) })).filter((part) => part.amount > 0) : [];
    const paidTotal = paidParts.reduce((sum, part) => sum + part.amount, 0);
    const payersProblem = several ? (paise > 0 ? checkPayers(paise, paidParts, group.memberIds) : 'Type the amount first') : null;

    const shareOf = (id: string) => split.shares.find((share) => share.userId === id)?.amount ?? 0;
    // Money that's nobody's yet goes, in one tap, to the last person given an amount: they're who you were thinking of.
    const fixFor = plan.problem?.kind === 'unplaced' ? ([...Object.keys(locked)].reverse().find((id) => among.includes(id)) ?? among[0]) : undefined;

    /** Just for you: no split, no balance, apart from every group. */
    const savePersonal = () => {
        if (paise <= 0) return;
        const input = { title: title.trim() || categoryLabel(category), category, amount: paise };
        try {
            if (originalPersonal) {
                const after = editPersonal(originalPersonal.id, { ...input, date: originalPersonal.date, note: originalPersonal.note });
                toast(after === originalPersonal ? 'Nothing changed' : 'Saved');
            } else {
                addPersonal({ ...input, repeat: repeating });
                toast(repeating ? `${rupees(paise)} added to Personal · ${REPEAT_WORD[repeating]} from now` : `${rupees(paise)} added to Personal`, 'money');
            }
        } catch (error) {
            toast(error instanceof Error ? error.message : 'That couldn’t be saved', 'info');
            return;
        }
        if (router.canGoBack()) router.back();
        else router.replace('/personal');
    };

    const removePersonal = () => {
        if (!originalPersonal) return;
        Alert.alert('Delete this expense?', 'It was only yours, so nobody else is affected.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    deletePersonal(originalPersonal.id);
                    toast('Deleted');
                    if (router.canGoBack()) router.back();
                },
            },
        ]);
    };

    const save = () => {
        if (personal) return savePersonal();
        if (!split.ok || payersProblem) return;
        try {
            const input = {
                groupId: group.id,
                title: title.trim() || categoryLabel(category),
                category,
                amount: paise,
                payerId: several && paidParts.length > 0 ? mainPayer(paidParts) : payerId,
                payers: several ? paidParts : undefined,
                splitType: splitType === 'shares' ? 'custom' : splitType === 'amounts' ? (plan.request?.splitType ?? 'equal') : splitType,
                among: splitType === 'amounts' && plan.request?.splitType === 'equal' ? plan.request.splitAmong?.slice() : undefined,
                shares: splitType === 'amounts' && plan.request?.splitType === 'equal' ? undefined : split.shares,
                weights: splitType === 'shares' ? Object.fromEntries(group.memberIds.filter((id) => Number(typed[id] || 0) > 0).map((id) => [id, Number(typed[id])])) : undefined,
            };
            if (original) {
                const after = editExpense(original.id, input);
                toast(after === original ? 'Nothing changed' : 'Saved');
                if (router.canGoBack()) router.back();
                return;
            }
            const added = addExpense({ ...input, repeat: repeating });
            if (scanned?.receipt) setReceipt(added.id, scanned.receipt);
        } catch (error) {
            toast(error instanceof Error ? error.message : 'That expense could not be saved', 'info');
            return;
        }
        toast(repeating ? `${rupees(paise)} added to ${group.name} · ${REPEAT_WORD[repeating]} from now` : `${rupees(paise)} added to ${group.name}`, 'money');
        if (router.canGoBack()) router.back();
        else router.replace(`/group/${group.id}`);
    };

    /** What the mic heard, into the form: names back to the group's people, rupees to the keypad's digits. */
    const heard = (parsed: ParsedVoice) => {
        const idOf = (name?: string | null) => (name ? group.memberIds.find((id) => personOf(id).name.toLowerCase() === name.toLowerCase()) : undefined);
        if (parsed.amount > 0) setAmount(typedAmount(Math.round(parsed.amount * 100)));
        if (parsed.title) setTitle(parsed.title);
        const kind = parsed.category ? knownCategory(parsed.category) : 'general';
        if (kind !== 'general') setPicked(kind);
        const payer = idOf(parsed.payer);
        if (payer) {
            setPayerId(payer);
            setSeveral(false);
        }
        const people = parsed.members.map((member) => ({ id: idOf(member.name), amount: member.amount })).filter((member): member is { id: string; amount: number | null | undefined } => Boolean(member.id));
        if (people.length > 0) {
            setSplitType('amounts');
            setAmong(people.map((member) => member.id));
            setTyped({});
            setLocked(parsed.splitType === 'custom' ? Object.fromEntries(people.filter((member) => member.amount).map((member) => [member.id, String(member.amount)])) : {});
        }
        toast(`Heard “${parsed.rawTranscript}”`);
        for (const warning of parsed.warnings ?? []) toast(warning, 'info');
    };

    /** A payment message you copied, read on the phone: what you paid, and to whom. */
    const paste = async () => {
        tap();
        const text = await Clipboard.getStringAsync().catch(() => '');
        if (!text.trim()) {
            toast('Nothing copied. Copy a payment message from your bank or UPI app first.', 'info');
            return;
        }
        const alert = readPaymentAlert(text);
        if (!alert) {
            toast('That doesn’t look like a payment. Copy the message your bank or UPI app sent.', 'info');
            return;
        }
        if (alert.direction === 'credit') {
            toast(`That’s ${rupees(alert.amount)} you received. Record it in Settle up.`, 'info');
            return;
        }
        setAmount(typedAmount(alert.amount));
        const payee = payeeOf(alert);
        if (payee) setTitle(payee);
        setPayerId(ME);
        toast(payee ? `Pasted ${rupees(alert.amount)} paid to ${payee}` : `Pasted ${rupees(alert.amount)}`);
    };

    const shown = amount ? Number(amount.endsWith('.') ? amount.slice(0, -1) : amount).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + (amount.endsWith('.') ? '.' : '') : '0';

    const voice = useRef<VoiceHandle>(null);

    return (
        <>
            <Screen tabBar={false}>
                <Header
                    title={edited ? 'Edit expense' : 'New expense'}
                    eyebrow={personal ? '👤 Just you' : `${group.emoji} ${group.name}`}
                    close
                    right={original ? undefined : <VoiceButton onPress={() => voice.current?.open()} />}
                />

                <View style={{ alignItems: 'center', paddingTop: 4 }}>
                    <Text onLiquid tabular numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15} accessibilityLiveRegion="polite" accessibilityLabel={`Amount ${rupees(paise)}`} style={{ fontSize: 64, lineHeight: 74, letterSpacing: -2.4, fontFamily: FONT.medium }}>
                        <Text tone="secondary" maxFontSizeMultiplier={1.15} style={{ fontSize: 40, lineHeight: 74, fontFamily: FONT.medium }}>
                            ₹
                        </Text>
                        {shown}
                    </Text>
                </View>

                <Keypad value={amount} onChange={setAmount} />

                {original ? null : (
                    <GlassButton kind="thin" style={{ alignSelf: 'center' }} contentStyle={{ height: 40, paddingHorizontal: 18, flexDirection: 'row', gap: 8 }} accessibilityLabel="Paste a payment message you copied" onPress={() => void paste()}>
                        <ClipboardPaste size={16} color={tokens.fg} strokeWidth={2.2} />
                        <Text variant="caption" weight="bold">
                            Paste a payment message
                        </Text>
                    </GlassButton>
                )}

                <Field label="What was it for?" value={title} onChangeText={setTitle} returnKeyType="done" />

                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Category ${categoryLabel(category)}. Change`}
                    onPress={() => {
                        tap();
                        setChoosingCategory((open) => !open);
                    }}
                    style={{ alignSelf: 'center' }}
                >
                    <GlassSurface kind="thin" radius={999} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 16 }}>
                        <Text style={{ fontSize: 16, lineHeight: 20 }}>{categoryEmoji(category)}</Text>
                        <Text variant="label">{categoryLabel(category)}</Text>
                        <Text variant="caption" tone="muted">
                            {picked ? '· your pick' : guessed ? '· guessed' : '· change'}
                        </Text>
                    </GlassSurface>
                </Pressable>
                {choosingCategory ? (
                    <Chips
                        label="Category"
                        options={CATEGORY_IDS.map((id) => ({ id, label: categoryLabel(id), emoji: categoryEmoji(id) }))}
                        value={category}
                        onChange={(id) => {
                            setPicked(id);
                            setChoosingCategory(false);
                        }}
                    />
                ) : null}

                {edited ? null : (
                    <View style={{ gap: 10 }}>
                        <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                            Group
                        </Text>
                        <Chips
                            label="Group"
                            options={[{ id: PERSONAL, label: 'Personal', emoji: '👤' }, ...ledger.groups.map((candidate) => ({ id: candidate.id, label: candidate.name, emoji: candidate.emoji }))]}
                            value={personal ? PERSONAL : group.id}
                            onChange={chooseGroup}
                        />
                    </View>
                )}

                {personal ? (
                    <Text variant="caption" tone="secondary" onLiquid style={{ maxWidth: 300, alignSelf: 'center' }}>
                        Only you see this. It stays out of your groups and their balances, and shows in Insights.
                    </Text>
                ) : (
                <>
                <View style={{ gap: 10 }}>
                    <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                        Paid by
                    </Text>
                    <Chips
                        label="Paid by"
                        options={[...group.memberIds.map((id) => ({ id, label: firstName(id), person: personOf(id) })), ...(group.memberIds.length > 1 ? [{ id: SEVERAL, label: 'Several', emoji: '👥' }] : [])]}
                        value={several ? SEVERAL : payerId}
                        onChange={(id) => {
                            if (id === SEVERAL) {
                                // A start that already adds up: whoever was paying, the whole amount.
                                if (!several) setPaidTyped(paise > 0 ? { [payerId]: typedAmount(paise) } : {});
                                setSeveral(true);
                                return;
                            }
                            setSeveral(false);
                            setPayerId(id);
                        }}
                    />
                    {several ? (
                        <SeveralPayers
                            people={group.memberIds.map((id) => ({ id, label: firstName(id), name: personOf(id).name, image: personOf(id).image }))}
                            typed={paidTyped}
                            onType={(id, value) => setPaidTyped((current) => ({ ...current, [id]: value }))}
                            total={paise}
                            paid={paidTotal}
                            problem={payersProblem}
                        />
                    ) : null}
                </View>

                <View style={{ gap: 10 }}>
                    <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                        {splitType === 'amounts' ? 'Who’s in' : 'Split'}
                    </Text>
                    {moreOptions ? (
                        <Segmented<SplitMode>
                            compact
                            options={[
                                { id: 'amounts', label: 'Amounts' },
                                { id: 'percentage', label: 'Percent' },
                                { id: 'shares', label: 'Shares' },
                            ]}
                            value={splitType}
                            onChange={chooseSplit}
                        />
                    ) : null}
                    <GlassSurface style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
                        {group.memberIds.map((id, index) => {
                            const included = among.includes(id);
                            const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingVertical: 12, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: tokens.border };
                            const name = (
                                <>
                                    <Avatar name={personOf(id).name} image={personOf(id).image} size={34} />
                                    <Text variant="label" align="left" style={{ flex: 1 }} numberOfLines={1}>
                                        {firstName(id)}
                                    </Text>
                                </>
                            );
                            if (splitType === 'amounts') {
                                const fixed = locked[id] !== undefined;
                                return (
                                    <View key={id} style={row}>
                                        <Pressable
                                            accessibilityRole="checkbox"
                                            aria-checked={included}
                                            accessibilityLabel={`In the split: ${firstName(id)}`}
                                            onPress={() => toggleIn(id)}
                                            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}
                                        >
                                            <View>
                                                <Avatar name={personOf(id).name} image={personOf(id).image} size={34} />
                                                {/* Out: dimmed by a veil, not made see-through, so the initials under a photo stay hidden. */}
                                                {included ? null : <View style={{ position: 'absolute', top: 0, left: 0, width: 34, height: 34, borderRadius: 17, backgroundColor: tokens.bg, opacity: 0.6 }} />}
                                                {included ? (
                                                    <View style={{ position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.accent }}>
                                                        <Check size={11} color={tokens.onAccent} strokeWidth={3.4} />
                                                    </View>
                                                ) : null}
                                            </View>
                                            <Text variant="label" align="left" tone={included ? 'primary' : 'muted'} style={{ flex: 1 }} numberOfLines={1}>
                                                {firstName(id)}
                                            </Text>
                                        </Pressable>
                                        {included ? (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, width: largeText() ? 172 : 128, minHeight: 40, paddingHorizontal: 12, borderRadius: 14, backgroundColor: tokens.chip, borderWidth: fixed ? 1.5 : 0, borderColor: tokens.accentText }}>
                                                <Text variant="label" tone="secondary">
                                                    ₹
                                                </Text>
                                                <TextInput
                                                    value={locked[id] ?? ''}
                                                    onChangeText={(value) => typeFor(id, decimal(value))}
                                                    keyboardType="decimal-pad"
                                                    placeholder={paise > 0 ? typedAmount(shareOf(id)) : '0'}
                                                    placeholderTextColor={tokens.fg3}
                                                    accessibilityLabel={`${id === ME ? 'Your' : `${firstName(id)}’s`} amount in rupees; leave empty to share the rest`}
                                                    maxLength={10}
                                                    maxFontSizeMultiplier={1.6}
                                                    style={{ flex: 1, minWidth: 0, color: tokens.fg, fontFamily: FONT.semibold, fontSize: 15, textAlign: 'right', fontVariant: ['tabular-nums'], padding: 0 }}
                                                />
                                                {fixed ? (
                                                    <Pressable accessibilityRole="button" accessibilityLabel={`Let ${firstName(id)} share the rest again`} onPress={() => typeFor(id, '')} hitSlop={10}>
                                                        <X size={14} color={tokens.fg2} strokeWidth={2.6} />
                                                    </Pressable>
                                                ) : null}
                                            </View>
                                        ) : (
                                            // The whole right side brings them back in, not just their name.
                                            <Pressable accessibilityRole="button" accessibilityLabel={`Put ${firstName(id)} back in the split`} onPress={() => toggleIn(id)} hitSlop={8} style={{ minWidth: 112, minHeight: 40, alignItems: 'flex-end', justifyContent: 'center' }}>
                                                <Text variant="caption" tone="muted">
                                                    Not in it
                                                </Text>
                                            </Pressable>
                                        )}
                                    </View>
                                );
                            }
                            if (splitType === 'shares') {
                                const count = Number(typed[id] || 0);
                                const step = (by: number) => {
                                    tap();
                                    setTyped((current) => ({ ...current, [id]: String(Math.max(0, Math.min(99, Number(current[id] || 0) + by))) }));
                                };
                                const round = { width: 34, height: 34, borderRadius: 17, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: tokens.chip };
                                return (
                                    <View key={id} style={row}>
                                        {name}
                                        <Text variant="caption" tone="secondary" tabular>
                                            {rupees(shareOf(id))}
                                        </Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <Pressable accessibilityRole="button" accessibilityLabel={`One share less for ${firstName(id)}`} disabled={count === 0} onPress={() => step(-1)} style={[round, { opacity: count === 0 ? 0.4 : 1 }]}>
                                                <Minus size={16} color={tokens.fg} strokeWidth={2.6} />
                                            </Pressable>
                                            <Text variant="heading" tabular style={{ minWidth: 24 }} accessibilityLabel={`${count} shares`}>
                                                {count}
                                            </Text>
                                            <Pressable accessibilityRole="button" accessibilityLabel={`One share more for ${firstName(id)}`} onPress={() => step(1)} style={round}>
                                                <Plus size={16} color={tokens.fg} strokeWidth={2.6} />
                                            </Pressable>
                                        </View>
                                    </View>
                                );
                            }
                            return (
                                <View key={id} style={row}>
                                    {name}
                                    <Text variant="caption" tone="secondary" tabular>
                                        {rupees(shareOf(id))}
                                    </Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, width: largeText() ? 124 : 96, minHeight: 40, paddingHorizontal: 12, borderRadius: 14, backgroundColor: tokens.chip }}>
                                        <TextInput
                                            value={typed[id] ?? ''}
                                            onChangeText={(text) => setTyped((current) => ({ ...current, [id]: decimal(text) }))}
                                            keyboardType="decimal-pad"
                                            placeholder="0"
                                            placeholderTextColor={tokens.muted}
                                            accessibilityLabel={`${id === ME ? 'Your' : `${firstName(id)}’s`} percentage`}
                                            maxLength={6}
                                            maxFontSizeMultiplier={1.6}
                                            style={{ flex: 1, minWidth: 0, color: tokens.fg, fontFamily: FONT.semibold, fontSize: 15, textAlign: 'right', fontVariant: ['tabular-nums'], padding: 0 }}
                                        />
                                        <Text variant="label" tone="secondary">
                                            %
                                        </Text>
                                    </View>
                                </View>
                            );
                        })}
                    </GlassSurface>
                    <Text variant="caption" tone={split.ok ? 'in' : 'secondary'} onLiquid accessibilityLiveRegion="polite">
                        {split.note}
                    </Text>
                    {splitType === 'amounts' && fixFor && plan.problem?.kind === 'unplaced' ? (
                        <GlassButton
                            kind="thin"
                            style={{ alignSelf: 'center' }}
                            contentStyle={{ height: 40, paddingHorizontal: 18 }}
                            accessibilityLabel={`Give the ${rupees(plan.problem.left)} left to ${firstName(fixFor)}`}
                            onPress={() => {
                                const next = settleRestOn(lockedPaise, plan, fixFor);
                                setLocked((current) => ({ ...current, [fixFor]: typedAmount(next[fixFor]) }));
                            }}
                        >
                            <Text variant="caption" weight="bold">
                                Give {rupees(plan.problem.left)} to {firstName(fixFor)}
                            </Text>
                        </GlassButton>
                    ) : null}
                </View>
                </>
                )}

                {moreOptions || !moreHolds ? null : (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={moreHolds}
                        onPress={() => {
                            tap();
                            setMoreOptions(true);
                        }}
                        hitSlop={8}
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', paddingVertical: 6 }}
                    >
                        <Text variant="caption" weight="bold" tone="secondary" onLiquid>
                            {moreHolds}
                        </Text>
                        <ChevronDown size={14} color={tokens.fg2} strokeWidth={2.6} />
                    </Pressable>
                )}

                {moreOptions && canRepeat ? (
                    <View style={{ gap: 10 }}>
                        <Text variant="eyebrow" accessibilityRole="header" tone="secondary" onLiquid>
                            Repeat
                        </Text>
                        <Chips
                            label="Repeat"
                            options={[{ id: 'never' as const, label: 'Never' }, ...REPEATS.map((id) => ({ id, label: REPEAT_CHIP[id], emoji: '🔁' }))]}
                            value={repeat}
                            onChange={setRepeat}
                        />
                        {repeating ? (
                            <Text variant="caption" tone="secondary" onLiquid style={{ maxWidth: 300, alignSelf: 'center' }}>
                                {personal ? 'Added to Personal' : `Added to ${group.name}, paid and split as now,`} {REPEAT_WORD[repeating]} from today. Pause or stop it in Recurring.
                            </Text>
                        ) : null}
                    </View>
                ) : null}

                <GlassButton kind="accent" contentStyle={{ height: 58 }} disabled={personal ? paise <= 0 : !split.ok || Boolean(payersProblem)} onPress={save} accessibilityLabel={edited ? 'Save changes' : 'Save expense'}>
                    <Text variant="heading" tone="onAccent">
                        {edited ? 'Save changes' : paise > 0 ? `Save ${rupees(paise)}` : 'Save expense'}
                    </Text>
                </GlassButton>
                {originalPersonal ? (
                    <GlassButton kind="thin" contentStyle={{ height: 50 }} onPress={removePersonal} accessibilityLabel="Delete this expense">
                        <Text variant="label" weight="bold" tone="danger">
                            Delete
                        </Text>
                    </GlassButton>
                ) : null}
            </Screen>
            {original ? null : (
                <VoiceEntry
                    ref={voice}
                    enabled={auth.status === 'signed_in'}
                    group={{ groupName: group.name, memberNames: group.memberIds.map((id) => personOf(id).name), speakerName: personOf(ME).name }}
                    onHeard={heard}
                />
            )}
        </>
    );
}
