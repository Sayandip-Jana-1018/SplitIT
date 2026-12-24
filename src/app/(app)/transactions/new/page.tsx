'use client';

import { useState, useCallback, useEffect, useRef, Suspense, useMemo, type CSSProperties } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    AlertTriangle,
    Check,
    ChevronDown,
    ClipboardCheck,
    Delete,
    Equal,
    History,
    Mic,
    Minus,
    PencilLine,
    Plus,
    ScanLine,
    TrendingUp,
    Users,
    X,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LiquidMoment } from '@/components/glass/LiquidMoment';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Avatar from '@/components/ui/Avatar';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Skeleton from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { CategoryTile, PaymentIcon, getCategoryConfig } from '@/components/ui/Icons';
import { Notice, Progress, Segmented } from '@/components/ui/kit';
import { isRepeat, REPEAT_LABEL, type Repeat } from '@/lib/recurring';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useHaptics } from '@/hooks/useHaptics';
import { inferCategory } from '@/lib/categoryInference';
import { attemptFor, type SaveAttempt } from '@/lib/idempotency';
import { fetcher, refreshMoneyData } from '@/lib/swr';
import { CATEGORIES, PAYMENT_METHODS, formatCurrency, toPaise, cn } from '@/lib/utils';
import { checkPayers, mainPayer } from '@/lib/payers';
import { lockedFromShares, planSplit, restPhrase, settleRestOn } from '@/lib/splitModel';
import { sharesByWeight } from '@/lib/splits';

import styles from './quickadd.module.css';
import VoiceInput from '@/components/features/VoiceInput';
import type { VoiceParseResult } from '@/components/features/VoiceInput';
import { webFetch } from '@/lib/webFetch';
import { failureText, getNetworkErrorCopy, NetworkTaggedError, type NetworkErrorVariant } from '@/lib/networkErrors';

interface GroupItem {
    id: string;
    name: string;
    emoji: string;
    members: { user: { id: string; name: string | null; image: string | null } }[];
}

interface RecentTransaction {
    id: string;
    title: string;
    amount: number;
    createdAt: string;
    payer: { id: string; name: string | null };
}

interface MemberItem {
    id: string;
    name: string;
    image?: string | null;
}

/** What this form needs of GET /api/groups/:id. */
interface GroupDetail {
    activeTrip?: { id: string } | null;
    members?: { user: { id: string; name: string | null; image?: string | null } }[];
}

/**
 * The ways to split. `amounts` is the everyday one (src/lib/splitModel.ts, as on the phone): tick
 * who's in, type an amount for anyone, the rest shared equally. Percent and shares sit under
 * "More options".
 */
type SplitMode = 'amounts' | 'percentage' | 'shares';

/** Paise as the amount field shows them: "700", "333.34". */
const rupeesText = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
/** How many characters a field shows, for its style to make room for them (quickadd.module.css). */
const charsOf = (shown: string | number) => ({ '--chars': String(shown).length }) as CSSProperties;

/** What's typed in an amount field, in paise. */
const typedPaise = (value: string | undefined) => Math.max(0, Math.round((Number.parseFloat(value ?? '') || 0) * 100));
/** Exact shares (a scan's items, a saved draft) as the list starts: all but the last typed. */
const typedFromShares = (shares: readonly { userId: string; amount: number }[]) =>
    Object.fromEntries(Object.entries(lockedFromShares(shares, false).locked).map(([id, paise]) => [id, rupeesText(paise)]));

/** An even start for percentages (adding up to 100) or shares (one each), as the phone does. */
function evenWeights(ids: readonly string[], mode: 'percentage' | 'shares'): Record<string, string> {
    if (mode === 'shares') return Object.fromEntries(ids.map((id) => [id, '1']));
    const base = Math.floor(10_000 / Math.max(ids.length, 1)) / 100;
    const last = Math.round((100 - base * (ids.length - 1)) * 100) / 100;
    return Object.fromEntries(ids.map((id, index) => [id, String(index === ids.length - 1 ? last : base)]));
}

const EXPENSE_DRAFT_KEY = 'splitx:add-expense-draft:v1';
const RECENT_GROUPS_KEY = 'splitx:recent-groups:v1';
const RECENT_PAYERS_KEY = 'splitx:recent-payers:v1';

const NUMPAD_KEYS = ['1', '2', '3', '+', '4', '5', '6', '-', '7', '8', '9', 'del', '.', '0', '00', '='];

const SOURCE_COPY: Record<string, string> = {
    clipboard: 'Filled in from a payment you copied — check the details before saving.',
    scan: 'Filled in from your receipt scan — check the details before saving.',
    notification: 'Filled in from a payment notification — check the details before saving.',
};

function QuickAddContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { toast } = useToast();
    const haptics = useHaptics();
    const { user: currentUser, loading: userLoading } = useCurrentUser();

    // ── Data ──
    const [groups, setGroups] = useState<GroupItem[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<string>('');
    const [activeTripId, setActiveTripId] = useState<string>('');
    const [members, setMembers] = useState<MemberItem[]>([]);
    const [loadingGroups, setLoadingGroups] = useState(true);
    const [groupsError, setGroupsError] = useState<NetworkErrorVariant | null>(null);
    const [groupsTry, setGroupsTry] = useState(0);
    // Whose people and trip are in `members` and `activeTripId`: until it's the picked group, nothing saves.
    const [loadedGroupId, setLoadedGroupId] = useState('');
    const [membersError, setMembersError] = useState<string | null>(null);
    const [membersTry, setMembersTry] = useState(0);
    const [recentTransactions, setRecentTransactions] = useState<RecentTransaction[]>([]);
    const [recentGroupIds, setRecentGroupIds] = useState<string[]>([]);
    const [recentPayersByGroup, setRecentPayersByGroup] = useState<Record<string, string[]>>({});
    const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);

    // ── Form ──
    const [amount, setAmount] = useState('');
    const [title, setTitle] = useState('');
    const [category, setCategory] = useState('general');
    const [categoryTouched, setCategoryTouched] = useState(false);
    const [method, setMethod] = useState('cash');
    const [payerId, setPayerId] = useState('');
    const [sheet, setSheet] = useState<'group' | 'category' | 'payer' | 'method' | null>(null);
    const [saving, setSaving] = useState(false);
    const [splitMoment, setSplitMoment] = useState<{ value: string; title: string; parts: number } | null>(null);
    const goToActivity = useCallback(() => router.push('/transactions'), [router]);
    // A second tap can land before React re-renders the button as busy.
    const saveInFlight = useRef(false);
    // The key the last save of this expense was sent with (lib/idempotency.ts).
    const saveAttempt = useRef<SaveAttempt | null>(null);
    const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
    const [isCustomCategory, setIsCustomCategory] = useState(false);
    const [customCatValue, setCustomCatValue] = useState('');
    // The typed category's field takes the focus when the person asks for it.
    const customCategoryRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (isCustomCategory) customCategoryRef.current?.focus();
    }, [isCustomCategory]);
    const [splitType, setSplitType] = useState<SplitMode>('amounts');
    // Amounts: what's typed for anyone, in rupees; the rest is shared by everyone else who's in.
    const [locked, setLocked] = useState<Record<string, string>>({});
    // "Add a repeating expense" (on Recurring) asks for one with ?repeat=month.
    const askedRepeat = searchParams.get('repeat');
    // Method, percent, shares and Repeat: there when asked for (or when the link asked for a repeat).
    const [moreOptions, setMoreOptions] = useState(() => isRepeat(askedRepeat));
    /** Add it again every week, month or year (Phase 6 step 4); 'never' for a one-off. */
    const [repeat, setRepeat] = useState<Repeat | 'never'>(() => (isRepeat(askedRepeat) ? askedRepeat : 'never'));
    // Personal (Phase 6 step 3): only yours, in no group; no payer, no split, no balance.
    const [personal, setPersonal] = useState(() => searchParams.get('personal') === '1');
    // Percent or shares: what's typed for each person.
    const [weights, setWeights] = useState<Record<string, string>>({});
    // Several payers (Phase 6 step 2): each one's part, in paise.
    const [severalPaid, setSeveralPaid] = useState(false);
    const [paidParts, setPaidParts] = useState<Record<string, number>>({});
    const [expression, setExpression] = useState('');

    const voiceAppliedRef = useRef(false);
    const restoredDraftRef = useRef(false);
    const lastLoadedGroupRef = useRef<string | null>(null);
    const latestRef = useRef({ payerId, selectedMembers });

    useEffect(() => {
        latestRef.current = { payerId, selectedMembers };
    });

    const source = searchParams.get('source') || (searchParams.get('receiptUrl') ? 'scan' : null);

    /** Evaluate a simple left-to-right expression with + and - */
    const evaluateExpression = useCallback((expr: string): number => {
        const sanitized = expr.replace(/[^\d.+-]/g, '').replace(/^[+-]/, '');
        if (!sanitized) return 0;
        const tokens = sanitized.split(/(?=[+-])|(?<=[+-])/).filter((token) => token.trim());
        let total = 0;
        let op = '+';
        for (const token of tokens) {
            const trimmed = token.trim();
            if (trimmed === '+' || trimmed === '-') { op = trimmed; continue; }
            const num = Number.parseFloat(trimmed);
            if (Number.isNaN(num)) continue;
            total = op === '+' ? total + num : total - num;
        }
        return Math.max(0, Math.round(total * 100) / 100);
    }, []);

    const hasOperator = expression.includes('+') || expression.includes('-');

    // ── Prefill from URL (receipt scan, clipboard, notification deep-links) ──
    useEffect(() => {
        const paramAmount = searchParams.get('amount');
        const paramTitle = searchParams.get('title');
        const paramMethod = searchParams.get('method');
        const paramCategory = searchParams.get('category');
        const paramSplitData = searchParams.get('splitData');
        if (paramAmount) setAmount(paramAmount);
        if (paramTitle) setTitle(paramTitle);
        if (paramMethod && PAYMENT_METHODS[paramMethod]) {
            setMethod(paramMethod);
            if (paramMethod !== 'cash') setMoreOptions(true);
        }
        if (paramCategory) {
            setCategory(paramCategory);
            setCategoryTouched(true);
        } else if (paramTitle) {
            const inferred = inferCategory(paramTitle);
            if (inferred) setCategory(inferred);
        }

        if (paramSplitData) {
            try {
                const splits = JSON.parse(paramSplitData);
                if (Array.isArray(splits) && splits.length > 0) {
                    setLocked(typedFromShares(splits));
                    setSplitType('amounts');
                    setSelectedMembers(new Set(splits.map((split: { userId: string }) => split.userId)));
                }
            } catch (error) {
                console.error('Failed to parse split data', error);
            }
        }
    }, [searchParams]);

    // ── Groups ──
    useEffect(() => {
        async function loadGroups() {
            try {
                const data = await fetcher<GroupItem[]>('/api/groups');
                setGroups(data);
                setGroupsError(null);
                const requested = searchParams.get('groupId');
                const initial = data.find((group) => group.id === requested) ?? data[0];
                if (initial) setSelectedGroupId(initial.id);
            } catch (error) {
                // "Create a group first" is only for someone without one.
                setGroupsError(error instanceof NetworkTaggedError ? error.variant : 'default');
            } finally {
                setLoadingGroups(false);
            }
        }
        void loadGroups();
    }, [searchParams, groupsTry]);

    useEffect(() => {
        try {
            const storedGroups = window.localStorage.getItem(RECENT_GROUPS_KEY);
            const storedPayers = window.localStorage.getItem(RECENT_PAYERS_KEY);
            if (storedGroups) setRecentGroupIds(JSON.parse(storedGroups));
            if (storedPayers) setRecentPayersByGroup(JSON.parse(storedPayers));
        } catch {
            // Ignore malformed local data
        }
    }, []);

    // ── Draft restore (only when nothing was pre-filled) ──
    useEffect(() => {
        if (loadingGroups || restoredDraftRef.current || groups.length === 0) return;

        const hasUrlPrefill = ['amount', 'title', 'method', 'category', 'splitData', 'receiptUrl']
            .some((key) => searchParams.has(key));

        restoredDraftRef.current = true;
        if (hasUrlPrefill) return;

        try {
            const rawDraft = window.localStorage.getItem(EXPENSE_DRAFT_KEY);
            if (!rawDraft) return;

            const draft = JSON.parse(rawDraft) as {
                selectedGroupId?: string;
                amount?: string;
                title?: string;
                category?: string;
                method?: string;
                payerId?: string;
                /** 'equal' and 'custom' are drafts saved before the 29 November redesign. */
                splitType?: SplitMode | 'equal' | 'custom';
                selectedMemberIds?: string[];
                locked?: Record<string, string>;
                customSplits?: { userId: string; amount: number }[];
            };

            // Opened for one group: only what was being typed for that group (signing in again comes back here).
            const askedFor = searchParams.get('groupId');
            if (askedFor && askedFor !== draft.selectedGroupId) return;

            if (draft.selectedGroupId && groups.some((group) => group.id === draft.selectedGroupId)) {
                setSelectedGroupId(draft.selectedGroupId);
            }
            if (draft.amount) setAmount(draft.amount);
            if (draft.title) setTitle(draft.title);
            if (draft.category) {
                setCategory(draft.category);
                setCategoryTouched(true);
            }
            if (draft.method) setMethod(draft.method);
            if (draft.payerId) setPayerId(draft.payerId);
            const mode = draft.splitType === 'percentage' || draft.splitType === 'shares' ? draft.splitType : 'amounts';
            setSplitType(mode);
            if (mode !== 'amounts' || (draft.method && draft.method !== 'cash')) setMoreOptions(true);
            if (draft.selectedMemberIds?.length) setSelectedMembers(new Set(draft.selectedMemberIds));
            if (draft.locked) setLocked(draft.locked);
            else if (draft.splitType === 'custom' && draft.customSplits?.length) setLocked(typedFromShares(draft.customSplits));
        } catch {
            // Ignore malformed drafts
        }
    }, [groups, loadingGroups, searchParams]);

    // ── Draft autosave ──
    useEffect(() => {
        if (loadingGroups || !selectedGroupId) return;
        try {
            window.localStorage.setItem(EXPENSE_DRAFT_KEY, JSON.stringify({
                selectedGroupId,
                amount,
                title,
                category: categoryTouched ? category : undefined,
                method,
                payerId,
                splitType,
                selectedMemberIds: Array.from(selectedMembers),
                locked,
                savedAt: new Date().toISOString(),
            }));
        } catch {
            // Ignore storage errors
        }
    }, [amount, category, categoryTouched, locked, loadingGroups, method, payerId, selectedGroupId, selectedMembers, splitType, title]);

    // ── Group detail: members, active trip, sensible defaults ──
    useEffect(() => {
        if (!selectedGroupId) return;
        let cancelled = false;

        async function loadGroupDetail() {
            try {
                const data = await fetcher<GroupDetail>(`/api/groups/${selectedGroupId}`);
                if (cancelled) return;

                let tripId = data.activeTrip?.id ?? '';
                if (!tripId) {
                    try {
                        const tripRes = await webFetch('/api/trips', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ groupId: selectedGroupId, title: 'General' }),
                        });
                        if (tripRes.ok) tripId = (await tripRes.json()).id;
                    } catch { /* surfaced on save */ }
                }

                if (cancelled) return;
                const memberList: MemberItem[] = (data.members || []).map((m) => ({
                    id: m.user.id,
                    name: m.user.name || 'Unknown',
                    image: m.user.image || null,
                }));
                setMembers(memberList);
                setActiveTripId(tripId);
                setLoadedGroupId(selectedGroupId);
                setMembersError(null);

                const memberIds = new Set(memberList.map((member) => member.id));
                const switchedGroup = lastLoadedGroupRef.current !== null && lastLoadedGroupRef.current !== selectedGroupId;
                lastLoadedGroupRef.current = selectedGroupId;

                if (voiceAppliedRef.current) {
                    voiceAppliedRef.current = false;
                    return;
                }

                const latest = latestRef.current;
                const selectionValid = latest.selectedMembers.size > 0
                    && Array.from(latest.selectedMembers).every((id) => memberIds.has(id));

                if (switchedGroup || !selectionValid) {
                    setSelectedMembers(new Set(memberIds));
                    if (switchedGroup) {
                        setSplitType('amounts');
                        setLocked({});
                    }
                }

                if (!latest.payerId || !memberIds.has(latest.payerId)) {
                    const fallback = currentUser && memberIds.has(currentUser.id) ? currentUser.id : memberList[0]?.id;
                    if (fallback) setPayerId(fallback);
                }
            } catch (error) {
                // Without its people the bill can't be split: said where they would be.
                if (!cancelled) setMembersError(failureText(error));
            }
        }

        void loadGroupDetail();
        return () => { cancelled = true; };
    }, [selectedGroupId, currentUser, membersTry]);

    // ── Recents ──
    useEffect(() => {
        if (!selectedGroupId) return;
        setRecentGroupIds((prev) => {
            const next = [selectedGroupId, ...prev.filter((groupId) => groupId !== selectedGroupId)].slice(0, 3);
            try { window.localStorage.setItem(RECENT_GROUPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            return next;
        });
    }, [selectedGroupId]);

    useEffect(() => {
        if (!selectedGroupId || !payerId) return;
        setRecentPayersByGroup((prev) => {
            const existing = prev[selectedGroupId] || [];
            const next = { ...prev, [selectedGroupId]: [payerId, ...existing.filter((id) => id !== payerId)].slice(0, 3) };
            try { window.localStorage.setItem(RECENT_PAYERS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            return next;
        });
    }, [payerId, selectedGroupId]);

    useEffect(() => {
        if (!activeTripId) return;
        let cancelled = false;
        void (async () => {
            try {
                const res = await webFetch(`/api/transactions?tripId=${activeTripId}&limit=20`);
                if (!res.ok) return;
                const data = await res.json();
                if (!cancelled) setRecentTransactions(Array.isArray(data) ? data : []);
            } catch {
                if (!cancelled) setRecentTransactions([]);
            }
        })();
        return () => { cancelled = true; };
    }, [activeTripId]);

    // ── Derived values ──
    const numericAmount = Number.parseFloat(amount) || 0;
    const totalPaise = toPaise(numericAmount);
    const selectedMemberIds = useMemo(
        () => members.filter((member) => selectedMembers.has(member.id)).map((member) => member.id),
        [members, selectedMembers]
    );
    const selectedCount = selectedMemberIds.length;

    /** Amounts: the one rule, as on the phone (src/lib/splitModel.ts). */
    const lockedPaise = useMemo(() => Object.fromEntries(Object.entries(locked).map(([id, value]) => [id, typedPaise(value)])), [locked]);
    const plan = useMemo(() => planSplit(totalPaise, members.map((member) => member.id), selectedMemberIds, lockedPaise), [lockedPaise, members, selectedMemberIds, totalPaise]);
    const anyTyped = selectedMemberIds.some((id) => locked[id] !== undefined);
    // Money that's nobody's yet goes, in one tap, to the last person given an amount.
    const fixFor = plan.problem?.kind === 'unplaced' ? ([...Object.keys(locked)].reverse().find((id) => selectedMembers.has(id)) ?? selectedMemberIds[0]) : undefined;

    /** Percent or shares: each person's weight into exact paise (src/lib/splits.ts, as the phone). */
    const weightPlan = useMemo(() => {
        if ((splitType !== 'percentage' && splitType !== 'shares') || selectedMemberIds.length === 0) return null;
        const entries = selectedMemberIds.map((id) => ({ userId: id, weight: Math.max(0, Number(weights[id] ?? 0) || 0) }));
        const total = Math.round(entries.reduce((sum, entry) => sum + entry.weight, 0) * 100) / 100;
        return { splits: sharesByWeight(totalPaise, entries), total, ok: splitType === 'percentage' ? total === 100 : total > 0 };
    }, [selectedMemberIds, splitType, totalPaise, weights]);

    // The same rules the server uses, so the preview shows exactly what gets saved.
    const shareFor = useCallback((memberId: string) => {
        if (splitType === 'percentage' || splitType === 'shares') return weightPlan?.splits.find((split) => split.userId === memberId)?.amount ?? 0;
        return plan.shares.find((share) => share.userId === memberId)?.amount ?? 0;
    }, [plan, splitType, weightPlan]);
    const firstNameOf = (memberId: string) => (memberId === currentUser?.id ? 'You' : (members.find((member) => member.id === memberId)?.name.split(' ')[0] ?? 'Someone'));

    /** Several payers: the parts given, the main payer, and what's wrong with them, if anything (src/lib/payers.ts). */
    const paidList = useMemo(() => members.map((member) => ({ userId: member.id, amount: paidParts[member.id] ?? 0 })).filter((part) => part.amount > 0), [members, paidParts]);
    const paidTotal = paidList.reduce((sum, part) => sum + part.amount, 0);
    const payersProblem = severalPaid && totalPaise > 0 ? checkPayers(totalPaise, paidList, members.map((member) => member.id)) : null;
    const paidByMember = useCallback(
        (memberId: string) => (severalPaid ? (paidParts[memberId] ?? 0) : memberId === payerId ? totalPaise : 0),
        [paidParts, payerId, severalPaid, totalPaise]
    );

    const categoryConfig = getCategoryConfig(category);
    const categoryLabel = CATEGORIES[category]?.label || categoryConfig.label;
    const effectiveTitle = title.trim() || categoryLabel;

    const impactPreview = useMemo(() => {
        if (!numericAmount || selectedMemberIds.length === 0) return [];
        const involved = new Set([...selectedMemberIds, ...(severalPaid ? paidList.map((part) => part.userId) : [payerId])]);
        return members
            .filter((member) => involved.has(member.id))
            .map((member) => {
                const share = selectedMembers.has(member.id) ? shareFor(member.id) : 0;
                const delta = paidByMember(member.id) - share;
                return {
                    memberId: member.id,
                    name: member.id === currentUser?.id ? 'You' : member.name.split(' ')[0],
                    image: member.image,
                    fullName: member.name,
                    delta,
                };
            })
            .filter((entry) => entry.delta !== 0);
    }, [currentUser?.id, members, numericAmount, paidByMember, paidList, payerId, selectedMemberIds, selectedMembers, severalPaid, shareFor]);

    const duplicateCandidates = useMemo(() => {
        if (!effectiveTitle || !numericAmount) return [];
        const normalizedTitle = effectiveTitle.toLowerCase().trim();
        const windowStart = Date.parse(new Date().toISOString()) - 3 * 24 * 60 * 60 * 1000;
        return recentTransactions.filter((transaction) =>
            transaction.title.toLowerCase().trim() === normalizedTitle
            && transaction.amount === totalPaise
            && new Date(transaction.createdAt).getTime() >= windowStart
        ).slice(0, 2);
    }, [effectiveTitle, numericAmount, recentTransactions, totalPaise]);

    useEffect(() => {
        setDuplicateAcknowledged(false);
    }, [effectiveTitle, payerId, selectedGroupId, splitType, totalPaise, selectedMemberIds]);

    // ── Handlers ──
    const toggleMember = useCallback((memberId: string) => {
        const next = new Set(selectedMembers);
        if (next.has(memberId)) {
            if (next.size <= 1) {
                toast('At least one person has to share the expense', 'info');
                return;
            }
            next.delete(memberId);
        } else {
            next.add(memberId);
        }
        haptics.light();
        setSelectedMembers(next);
        // Out also forgets what was typed for them.
        if (!next.has(memberId)) {
            setLocked((prev) => {
                if (!(memberId in prev)) return prev;
                const rest = { ...prev };
                delete rest[memberId];
                return rest;
            });
        }
        if (splitType === 'percentage') {
            setWeights(evenWeights(members.filter((member) => next.has(member.id)).map((member) => member.id), 'percentage'));
        } else if (splitType === 'shares') {
            setWeights((prev) => ({ ...prev, [memberId]: prev[memberId] || '1' }));
        }
    }, [haptics, members, selectedMembers, splitType, toast]);

    /** Typing an amount fixes it for that person; clearing it lets them share the rest again. */
    const typeFor = (memberId: string, value: string) => {
        const cleaned = value.replace(/[^\d.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1');
        setLocked((prev) => {
            const next = { ...prev };
            if (cleaned === '') delete next[memberId];
            else next[memberId] = cleaned;
            return next;
        });
    };

    const changeSplitMode = (mode: SplitMode) => {
        if (mode === splitType) return;
        haptics.light();
        setSplitType(mode);
        if (mode !== 'amounts') setWeights(evenWeights(selectedMemberIds, mode));
    };

    const handleNumPad = useCallback((key: string) => {
        if (key === 'del') {
            if (expression) {
                const next = expression.slice(0, -1);
                if (next.includes('+') || next.includes('-')) setExpression(next);
                else {
                    setExpression('');
                    setAmount(next);
                }
            } else {
                setAmount((prev) => prev.slice(0, -1));
            }
        } else if (key === '+' || key === '-') {
            const base = expression || amount;
            if (!base) return;
            const last = base.charAt(base.length - 1);
            if (last === '+' || last === '-' || last === '.') return;
            setExpression(base + key);
        } else if (key === '=') {
            const expr = expression || amount;
            if (!expr) return;
            const result = evaluateExpression(expr);
            setAmount(result % 1 === 0 ? result.toString() : result.toFixed(2));
            setExpression('');
        } else if (key === '.') {
            const base = expression || amount;
            const lastOpIdx = Math.max(base.lastIndexOf('+'), base.lastIndexOf('-'));
            const lastSegment = lastOpIdx >= 0 ? base.substring(lastOpIdx + 1) : base;
            if (lastSegment.includes('.')) return;
            const next = (lastSegment ? base : `${base}0`) + '.';
            if (expression) setExpression(next);
            else setAmount(next);
        } else {
            const base = expression || amount;
            const lastOpIdx = Math.max(base.lastIndexOf('+'), base.lastIndexOf('-'));
            const lastSegment = lastOpIdx >= 0 ? base.substring(lastOpIdx + 1) : base;
            const [whole, fraction] = lastSegment.split('.');
            if (fraction !== undefined && fraction.length >= 2) return;
            if (fraction === undefined && whole && whole.length >= 7) return;
            const next = !base && key === '0' ? '0' : base === '0' ? key : base + key;
            if (expression) setExpression(next);
            else setAmount(next);
        }
        haptics.light();
    }, [amount, evaluateExpression, expression, haptics]);

    const handleAmountInputChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        const cleaned = event.target.value.replace(/[^\d.+-]/g, '');
        if (cleaned.includes('+') || cleaned.includes('-')) {
            setExpression(cleaned);
        } else {
            setExpression('');
            setAmount(cleaned);
        }
    }, []);

    const handleTitleChange = (value: string) => {
        setTitle(value);
        if (!categoryTouched) {
            const inferred = inferCategory(value);
            setCategory(inferred ?? 'general');
        }
    };

    const handleVoiceResult = useCallback((result: VoiceParseResult) => {
        if (result.amount > 0) {
            setAmount(result.amount % 1 === 0 ? result.amount.toString() : result.amount.toFixed(2));
            setExpression('');
        }
        if (result.title && result.title !== 'Expense') setTitle(result.title);
        if (result.category) {
            setCategory(result.category);
            setCategoryTouched(true);
        }
        for (const warning of result.warnings ?? []) toast(warning, 'error');

        if (result.members && result.members.length > 0) {
            const matchedIds = new Set<string>();
            const matchedSplits: { userId: string; amount: number }[] = [];

            for (const voiceMember of result.members) {
                const nameLower = voiceMember.name.toLowerCase();
                const matched = members.find((member) => {
                    const memberLower = member.name.toLowerCase();
                    return memberLower === nameLower
                        || memberLower.startsWith(nameLower)
                        || nameLower.startsWith(memberLower.split(' ')[0])
                        || memberLower.split(' ')[0] === nameLower;
                });
                if (matched) {
                    matchedIds.add(matched.id);
                    if (voiceMember.amount && voiceMember.amount > 0) {
                        matchedSplits.push({ userId: matched.id, amount: toPaise(voiceMember.amount) });
                    }
                }
            }

            if (matchedIds.size > 0) {
                voiceAppliedRef.current = true;
                setSelectedMembers(matchedIds);

                let assignedPayerId = Array.from(matchedIds)[0];
                if (result.payer) {
                    const payerLower = result.payer.toLowerCase();
                    const payerMatch = members.find((member) => {
                        const memberLower = member.name.toLowerCase();
                        return memberLower === payerLower || memberLower.startsWith(payerLower) || payerLower.startsWith(memberLower.split(' ')[0]);
                    });
                    if (payerMatch) assignedPayerId = payerMatch.id;
                }
                if (assignedPayerId) setPayerId(assignedPayerId);

                setSplitType('amounts');
                setLocked(result.splitType === 'custom' ? Object.fromEntries(matchedSplits.map((split) => [split.userId, rupeesText(split.amount)])) : {});
            }
        }

        toast('Voice input applied — review and save', 'success');
    }, [members, toast]);

    /** Just for you (src/lib/services/personal.ts): kept apart from every group and balance. */
    const savePersonal = async () => {
        const payload = { title: effectiveTitle, amount: totalPaise, category, ...(repeat === 'never' ? {} : { repeat }) };
        // The same expense keeps its key, so a retry after a lost answer finds the one saved.
        saveAttempt.current = attemptFor(saveAttempt.current, payload);
        try {
            const res = await webFetch('/api/personal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, clientId: saveAttempt.current.key }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast(err.error || 'Could not save it', 'error');
                return;
            }
            try { window.localStorage.removeItem(EXPENSE_DRAFT_KEY); } catch { /* ignore */ }
            toast(repeat === 'never' ? `Added ${formatCurrency(totalPaise)} to Personal` : `Added ${formatCurrency(totalPaise)} to Personal · repeats ${REPEAT_LABEL[repeat].toLowerCase()}`, 'success', { moment: 'money' });
            router.push(repeat === 'never' ? '/personal' : '/recurring');
        } catch (error) {
            toast(failureText(error), 'error');
        }
    };

    const saveExpense = async () => {
        if (!numericAmount || numericAmount <= 0) {
            toast('Enter an amount greater than zero', 'error');
            return;
        }
        if (personal) {
            await savePersonal();
            return;
        }
        if (!selectedGroupId) {
            toast('Pick a group first', 'error');
            return;
        }
        if (loadedGroupId !== selectedGroupId) {
            // Saved now, it would go to the group picked before this one.
            toast(membersError ?? 'Still loading the people in this group. Try again in a moment.', membersError ? 'error' : 'info');
            return;
        }
        if (duplicateCandidates.length > 0 && !duplicateAcknowledged) {
            setDuplicateAcknowledged(true);
            haptics.heavy();
            toast('This looks like a duplicate. Tap Add again if it’s a real second charge.', 'warning');
            return;
        }
        if (splitType === 'amounts' && plan.problem) {
            const problem = plan.problem;
            toast(
                problem.kind === 'over'
                    ? `The amounts come to ${formatCurrency(problem.by)} more than ${formatCurrency(totalPaise)}`
                    : problem.kind === 'unplaced'
                      ? `${formatCurrency(problem.left)} isn’t anyone’s yet`
                      : 'Tick at least one person to share it',
                'error'
            );
            return;
        }
        if ((splitType === 'percentage' || splitType === 'shares') && !weightPlan?.ok) {
            toast(splitType === 'percentage' ? `The percentages add up to ${weightPlan?.total ?? 0}%, not 100%` : 'Give someone at least one share', 'error');
            return;
        }
        if (payersProblem) {
            toast(payersProblem, 'error');
            return;
        }

        let tripId = activeTripId;
        if (!tripId) {
            try {
                const tripRes = await webFetch('/api/trips', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ groupId: selectedGroupId, title: 'General' }),
                });
                if (!tripRes.ok) {
                    toast('Could not prepare this group for expenses', 'error');
                    return;
                }
                const trip = await tripRes.json();
                tripId = trip.id;
                setActiveTripId(trip.id);
            } catch (error) {
                toast(failureText(error), 'error');
                return;
            }
        }

        try {
            const payload: Record<string, unknown> = {
                tripId,
                title: effectiveTitle,
                amount: totalPaise,
                category,
                method,
                // Nothing typed is saved as an equal split; typed amounts, percent and shares as the
                // exact amounts they come to, as the phone saves them.
                splitType: splitType === 'amounts' ? (plan.request?.splitType ?? 'equal') : splitType === 'shares' ? 'custom' : splitType,
                payerId: severalPaid && paidList.length > 0 ? mainPayer(paidList) : payerId,
                ...(severalPaid ? { payers: paidList } : {}),
                ...(repeat === 'never' ? {} : { repeat }),
            };
            const receiptUrl = searchParams.get('receiptUrl');
            if (receiptUrl) payload.receiptUrl = receiptUrl;
            if ((splitType === 'percentage' || splitType === 'shares') && weightPlan) {
                payload.splits = weightPlan.splits.filter((split) => split.amount > 0);
            } else if (plan.request?.splitType === 'custom') {
                payload.splits = plan.request.splits;
            } else {
                payload.splitAmong = selectedMemberIds;
            }

            // The same expense keeps its key: a retry after an answer that got
            // lost finds the expense the first try saved instead of adding it
            // twice. A changed expense is a new one, with a new key.
            saveAttempt.current = attemptFor(saveAttempt.current, payload);
            const res = await webFetch('/api/transactions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': saveAttempt.current.key },
                body: saveAttempt.current.payload,
            });

            if (res.ok) {
                const created = await res.json().catch(() => null);
                try { window.localStorage.removeItem(EXPENSE_DRAFT_KEY); } catch { /* ignore */ }
                void refreshMoneyData();
                if (repeat !== 'never') {
                    // A repeat isn't undone by deleting today's: it's changed on Recurring.
                    toast(`Added ${formatCurrency(totalPaise)} · repeats ${REPEAT_LABEL[repeat].toLowerCase()}`, 'success', {
                        moment: 'money',
                        duration: 6000,
                        action: { label: 'See repeats', onClick: () => router.push('/recurring') },
                    });
                } else {
                    toast(`Added ${formatCurrency(totalPaise)} · ${effectiveTitle}`, 'success', created?.id ? {
                        moment: 'money',
                        duration: 6000,
                        action: {
                            label: 'Undo',
                            onClick: async () => {
                                try {
                                    const undo = await webFetch(`/api/transactions/${created.id}`, { method: 'DELETE' });
                                    toast(undo.ok ? 'Expense removed' : 'Could not remove it. Open the expense to delete it', undo.ok ? 'info' : 'error');
                                    void refreshMoneyData();
                                } catch (error) {
                                    toast(failureText(error), 'error');
                                }
                            },
                        },
                    } : { moment: 'money' });
                }
                setSplitMoment({ value: formatCurrency(totalPaise), title: `${effectiveTitle} is split`, parts: selectedMemberIds.length });
            } else {
                const err = await res.json().catch(() => ({}));
                toast(err.error || 'Could not add this expense', 'error');
            }
        } catch (error) {
            toast(failureText(error), 'error');
        }
    };

    // One save at a time, from the first tap: the busy button alone can't stop
    // a second tap that lands first, which would add the expense twice (and,
    // for a group without one yet, create two trips on the way).
    const handleSave = async () => {
        if (saveInFlight.current) return;
        saveInFlight.current = true;
        setSaving(true);
        try {
            await saveExpense();
        } finally {
            saveInFlight.current = false;
            setSaving(false);
        }
    };

    // ── Render ──
    const selectedGroup = groups.find((group) => group.id === selectedGroupId);
    const payerMember = members.find((member) => member.id === payerId);
    const payerName = severalPaid ? (paidList.length > 1 ? `${paidList.length} people` : 'Several people') : payerMember ? (payerMember.id === currentUser?.id ? 'You' : payerMember.name.split(' ')[0]) : 'Select';
    const methodData = PAYMENT_METHODS[method] || PAYMENT_METHODS.cash;
    const recentGroups = recentGroupIds
        .map((groupId) => groups.find((group) => group.id === groupId))
        .filter((group): group is GroupItem => Boolean(group))
        .filter((group) => group.id !== selectedGroupId);
    const recentPayers = (recentPayersByGroup[selectedGroupId] || [])
        .map((memberId) => members.find((member) => member.id === memberId))
        .filter((member): member is MemberItem => Boolean(member))
        .filter((member) => member.id !== payerId);

    if (loadingGroups || userLoading) {
        return (
            <div className={styles.composer}>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Skeleton variant="rectangular" width={170} height={42} radius="var(--radius-full)" />
                </div>
                <Skeleton variant="rectangular" height={150} radius={28} />
                <Skeleton variant="rectangular" height={56} radius={20} />
                <Skeleton variant="rectangular" height={78} radius={18} />
                <Skeleton variant="rectangular" height={240} radius={20} />
            </div>
        );
    }

    if (groupsError && groups.length === 0 && !personal) {
        const copy = getNetworkErrorCopy(groupsError);
        return (
            <div className={styles.composer} style={{ paddingTop: 24 }}>
                <ErrorState variant={groupsError} title={copy.title} message={copy.message} onRetry={() => { setLoadingGroups(true); setGroupsTry((tries) => tries + 1); }} />
            </div>
        );
    }

    if (groups.length === 0 && !personal) {
        return (
            <div className={styles.composer} style={{ paddingTop: 24 }}>
                <EmptyState
                    icon={<Users size={26} />}
                    title="Create a group first"
                    description="Expenses live inside groups. Set one up for a trip, your flat or friends — it takes five seconds."
                    actionLabel="Create a group"
                    actionHref="/groups?create=1"
                />
            </div>
        );
    }

    return (
        <>
            {splitMoment && <LiquidMoment {...splitMoment} onDone={goToActivity} />}
        <div className={styles.composer}>
            {/* ── Group ── */}
            <div className={styles.groupRow}>
                <button type="button" className={styles.groupChip} data-glass="thin" onClick={() => setSheet('group')} aria-label="Change group">
                    <span className={styles.groupEmoji}>{personal ? '👤' : selectedGroup?.emoji || '👥'}</span>
                    <span className={styles.groupChipName}>{personal ? 'Personal' : selectedGroup?.name || 'Select group'}</span>
                    <ChevronDown size={15} />
                </button>
                {recentGroups.length > 0 && !personal && (
                    <div className={styles.recentRow}>
                        {recentGroups.map((group) => (
                            <button key={group.id} type="button" className={styles.recentChip} onClick={() => { setPersonal(false); setSelectedGroupId(group.id); }}>
                                <History size={12} />
                                {group.emoji} {group.name}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {source && SOURCE_COPY[source] && (
                <Notice tone="info" icon={source === 'scan' ? <ScanLine size={16} /> : <ClipboardCheck size={16} />}>
                    {SOURCE_COPY[source]}
                </Notice>
            )}

            {/* ── Amount ── */}
            <section className={styles.amountCard} data-glass="reg" aria-label="Amount">
                <span className={styles.amountLabel}>Amount</span>
                <label className={styles.amountRow}>
                    <span className={styles.currency}>₹</span>
                    <input
                        className={styles.amountInput}
                        style={charsOf(expression || amount)}
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={expression || amount}
                        onChange={handleAmountInputChange}
                        onBlur={() => {
                            if (hasOperator && expression) {
                                const result = evaluateExpression(expression);
                                setAmount(result % 1 === 0 ? result.toString() : result.toFixed(2));
                                setExpression('');
                            }
                        }}
                        aria-label="Amount in rupees"
                    />
                </label>
                <AnimatePresence initial={false}>
                    {hasOperator && expression ? (
                        <motion.div
                            key="expr"
                            className={styles.expression}
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                        >
                            = {formatCurrency(toPaise(evaluateExpression(expression)))}
                        </motion.div>
                    ) : (
                        <motion.div key="hint" className={styles.expression} style={{ color: 'var(--fg-muted)', fontWeight: 600 }} initial={false}>
                            {!personal && selectedCount > 0 && totalPaise > 0 && splitType === 'amounts' && !anyTyped
                                ? `${formatCurrency(shareFor(selectedMemberIds[0]))} each · ${selectedCount} ${selectedCount === 1 ? 'person' : 'people'}`
                                : 'Tip: type 450+120 to add bills'}
                        </motion.div>
                    )}
                </AnimatePresence>
                <motion.button
                    type="button"
                    className={styles.voiceBtn}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => window.dispatchEvent(new CustomEvent('openVoiceInput'))}
                    aria-label="Add by voice"
                >
                    <Mic size={18} />
                </motion.button>
            </section>

            {/* ── Title ── */}
            <label className={styles.titleField} data-glass="thin">
                <CategoryTile category={category} size={40} />
                <input
                    className={styles.titleInput}
                    placeholder="What was it for?"
                    value={title}
                    onChange={(event) => handleTitleChange(event.target.value)}
                    maxLength={60}
                    aria-label="Expense title"
                    enterKeyHint="done"
                />
            </label>

            {personal && (
                <p className={styles.personalNote}>Only you see this. It stays out of your groups and their balances, and shows in Insights.</p>
            )}

            {/* ── Pickers ── */}
            <div className={cn(styles.pickers, personal ? styles.pickersOne : styles.pickersTwo)}>
                <button type="button" className={styles.picker} data-glass="thin" onClick={() => setSheet('category')}>
                    <span className={styles.pickerLabel}>Category <ChevronDown size={12} /></span>
                    <span className={styles.pickerValue}>
                        <categoryConfig.Icon size={16} style={{ color: categoryConfig.color, flexShrink: 0 }} />
                        <span className={styles.pickerText}>{categoryLabel}</span>
                    </span>
                </button>
                {personal ? null : (
                    <button type="button" className={styles.picker} data-glass="thin" onClick={() => setSheet('payer')}>
                        <span className={styles.pickerLabel}>Paid by <ChevronDown size={12} /></span>
                        <span className={styles.pickerValue}>
                            {severalPaid ? <Users size={15} style={{ flexShrink: 0 }} /> : payerMember && <Avatar name={payerMember.name} image={payerMember.image} size="xs" />}
                            <span className={styles.pickerText}>{payerName}</span>
                        </span>
                    </button>
                )}
            </div>

            {/* ── Several payers: each one's part ── */}
            {severalPaid && !personal && (
                <section className={styles.card} data-glass="reg" aria-label="Who paid">
                    <div className={styles.cardHead}>
                        <span className={styles.cardTitle}>Who paid how much</span>
                        <button type="button" className={styles.recentChip} style={{ alignSelf: 'center' }} onClick={() => setSeveralPaid(false)}>
                            One person paid
                        </button>
                    </div>
                    <div className={styles.customRows}>
                        {members.map((member) => (
                            <div key={member.id} className={styles.customRow}>
                                <Avatar name={member.name} image={member.image} size="sm" />
                                <span className={styles.customName}>{member.id === currentUser?.id ? 'You' : member.name.split(' ')[0]}</span>
                                <label className={styles.customInputWrap} data-glass="thin">
                                    ₹<input
                                        className={styles.customInput}
                                        style={charsOf(paidParts[member.id] ? paidParts[member.id] / 100 : '')}
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        placeholder="0"
                                        value={paidParts[member.id] ? paidParts[member.id] / 100 : ''}
                                        onChange={(event) => {
                                            const paise = Math.max(0, Math.round(Number.parseFloat(event.target.value || '0') * 100));
                                            setPaidParts((prev) => ({ ...prev, [member.id]: paise }));
                                        }}
                                        aria-label={`What ${member.name} paid`}
                                    />
                                </label>
                            </div>
                        ))}
                    </div>
                    <div className={styles.allocation}>
                        <Progress label="Paid so far" value={totalPaise > 0 ? Math.min(100, (paidTotal / totalPaise) * 100) : 0} tone={paidTotal > totalPaise ? 'danger' : payersProblem === null && totalPaise > 0 ? 'success' : 'accent'} />
                        <span className={styles.allocationText} style={{ color: payersProblem === null && totalPaise > 0 ? 'var(--color-success)' : 'var(--fg-secondary)' }}>
                            {totalPaise === 0
                                ? 'Type the amount first'
                                : paidTotal < totalPaise
                                  ? `${formatCurrency(totalPaise - paidTotal)} left to place`
                                  : paidTotal > totalPaise
                                    ? `Over by ${formatCurrency(paidTotal - totalPaise)}`
                                    : paidList.length < 2
                                      ? 'Add a second person, or choose one payer'
                                      : `${formatCurrency(totalPaise)} paid by ${paidList.length} people`}
                        </span>
                    </div>
                </section>
            )}

            {!severalPaid && !personal && recentPayers.length > 0 && (
                <div className={styles.recentRow}>
                    {recentPayers.map((member) => (
                        <button key={member.id} type="button" className={styles.recentChip} onClick={() => setPayerId(member.id)}>
                            <History size={12} />
                            Paid by {member.id === currentUser?.id ? 'you' : member.name.split(' ')[0]}
                        </button>
                    ))}
                </div>
            )}

            {/* ── Split ── */}
            {membersError && loadedGroupId !== selectedGroupId && !personal && (
                <section className={styles.card} data-glass="reg" aria-label="Split">
                    <Notice tone="warning">
                        Couldn’t load the people in this group. {membersError}
                    </Notice>
                    <Button variant="secondary" size="sm" style={{ alignSelf: 'center', marginTop: 12 }} onClick={() => { setMembersError(null); setMembersTry((tries) => tries + 1); }}>
                        Load them again
                    </Button>
                </section>
            )}
            {members.length > 1 && !personal && !(membersError && loadedGroupId !== selectedGroupId) && (
                <section className={styles.card} data-glass="reg" aria-label="Split">
                    <div className={styles.cardHead}>
                        <span className={styles.cardTitle}>{splitType === 'amounts' ? 'Who’s in' : 'Split between'}</span>
                        {moreOptions && (
                            <div className={styles.segWrap}>
                                <Segmented<SplitMode>
                                    size="sm"
                                    ariaLabel="Split by"
                                    value={splitType}
                                    onChange={changeSplitMode}
                                    options={[
                                        { value: 'amounts', label: 'Amounts' },
                                        { value: 'percentage', label: 'Percent' },
                                        { value: 'shares', label: 'Shares' },
                                    ]}
                                />
                            </div>
                        )}
                    </div>

                    {splitType === 'amounts' ? (
                        <>
                            <div className={styles.customRows}>
                                {members.map((member) => {
                                    const on = selectedMembers.has(member.id);
                                    const typed = locked[member.id] !== undefined;
                                    const isPayer = severalPaid ? (paidParts[member.id] ?? 0) > 0 : member.id === payerId;
                                    return (
                                        <div key={member.id} className={cn(styles.customRow, !on && styles.rowOff)}>
                                            <button type="button" className={styles.whoToggle} onClick={() => toggleMember(member.id)} aria-pressed={on} aria-label={`In the split: ${firstNameOf(member.id)}`}>
                                                <span className={styles.memberAvatar}>
                                                    <Avatar name={member.name} image={member.image} size="sm" />
                                                    {on && <span className={styles.memberCheck}><Check size={9} strokeWidth={3.5} /></span>}
                                                </span>
                                                <span className={styles.customName}>
                                                    {firstNameOf(member.id)}
                                                    {isPayer && <span className={styles.customHint}>Paid</span>}
                                                </span>
                                            </button>
                                            {on ? (
                                                <label className={cn(styles.customInputWrap, typed && styles.customInputTyped)} data-glass="thin">
                                                    ₹<input
                                                        className={styles.customInput}
                                                        style={charsOf(locked[member.id] || (totalPaise > 0 ? rupeesText(shareFor(member.id)) : ''))}
                                                        type="text"
                                                        inputMode="decimal"
                                                        value={locked[member.id] ?? ''}
                                                        placeholder={totalPaise > 0 ? rupeesText(shareFor(member.id)) : '0'}
                                                        onChange={(event) => typeFor(member.id, event.target.value)}
                                                        aria-label={`${member.id === currentUser?.id ? 'Your' : `${firstNameOf(member.id)}’s`} amount; leave empty to share the rest`}
                                                    />
                                                    {typed && (
                                                        <button type="button" className={styles.unlock} onClick={() => typeFor(member.id, '')} aria-label={`Let ${firstNameOf(member.id)} share the rest again`}>
                                                            <X size={13} strokeWidth={2.6} />
                                                        </button>
                                                    )}
                                                </label>
                                            ) : (
                                                <span className={styles.notIn}>Not in it</span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                            {totalPaise > 0 && (
                                <div className={styles.allocation}>
                                    <span className={styles.allocationText} style={{ color: plan.problem ? 'var(--fg-secondary)' : 'var(--color-success)' }} aria-live="polite">
                                        {plan.problem?.kind === 'over'
                                            ? `${formatCurrency(plan.problem.by)} more than the expense: lower someone’s amount`
                                            : plan.problem?.kind === 'unplaced'
                                              ? `${formatCurrency(plan.problem.left)} isn’t anyone’s yet`
                                              : !anyTyped
                                                ? `${formatCurrency(shareFor(selectedMemberIds[0]))} each · ${selectedCount} of ${members.length} people`
                                                : plan.sharingRest.length > 0
                                                  ? `Adds up · ${restPhrase(plan.sharingRest.map(firstNameOf))}`
                                                  : 'Adds up exactly'}
                                    </span>
                                    {fixFor && plan.problem?.kind === 'unplaced' && (
                                        <button
                                            type="button"
                                            className={styles.recentChip}
                                            style={{ alignSelf: 'center' }}
                                            onClick={() => {
                                                const next = settleRestOn(lockedPaise, plan, fixFor);
                                                setLocked((prev) => ({ ...prev, [fixFor]: rupeesText(next[fixFor]) }));
                                            }}
                                        >
                                            Give {formatCurrency(plan.problem.left)} to {firstNameOf(fixFor)}
                                        </button>
                                    )}
                                </div>
                            )}
                        </>
                    ) : (
                        <>
                            <div className={styles.members}>
                                {members.map((member) => {
                                    const on = selectedMembers.has(member.id);
                                    const isPayer = severalPaid ? (paidParts[member.id] ?? 0) > 0 : member.id === payerId;
                                    return (
                                        <motion.button
                                            key={member.id}
                                            type="button"
                                            whileTap={{ scale: 0.95 }}
                                            onClick={() => toggleMember(member.id)}
                                            className={cn(styles.member, on ? styles.memberOn : styles.memberOff)} data-glass="thin"
                                            aria-pressed={on}
                                        >
                                            <span className={styles.memberAvatar}>
                                                <Avatar name={member.name} image={member.image} size="sm" />
                                                {on && <span className={styles.memberCheck}><Check size={9} strokeWidth={3.5} /></span>}
                                            </span>
                                            <span className={styles.memberText}>
                                                <span className={styles.memberName}>{firstNameOf(member.id)}</span>
                                                {on && totalPaise > 0 && <span className={styles.memberShare}>{formatCurrency(shareFor(member.id))}</span>}
                                            </span>
                                            {isPayer && <span className={styles.payerBadge}>PAID</span>}
                                        </motion.button>
                                    );
                                })}
                            </div>
                            <div className={styles.customRows}>
                                {selectedMemberIds.map((memberId) => {
                                    const member = members.find((item) => item.id === memberId);
                                    if (!member) return null;
                                    return (
                                        <div key={memberId} className={styles.customRow}>
                                            <Avatar name={member.name} image={member.image} size="sm" />
                                            <span className={styles.customName}>
                                                {firstNameOf(member.id)}
                                                {totalPaise > 0 && <span className={styles.customHint}>{formatCurrency(shareFor(memberId))}</span>}
                                            </span>
                                            <label className={styles.customInputWrap} data-glass="thin">
                                                <input
                                                    className={styles.customInput}
                                                    type="number"
                                                    inputMode="decimal"
                                                    min="0"
                                                    placeholder="0"
                                                    value={weights[memberId] ?? ''}
                                                    onChange={(event) => setWeights((prev) => ({ ...prev, [memberId]: event.target.value }))}
                                                    aria-label={`${splitType === 'percentage' ? 'Percent' : 'Shares'} for ${member.name}`}
                                                />
                                                {splitType === 'percentage' ? '%' : '×'}
                                            </label>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className={styles.allocation}>
                                <Progress
                                    label="Shared out"
                                    value={splitType === 'percentage' ? Math.min(100, weightPlan?.total ?? 0) : weightPlan?.ok ? 100 : 0}
                                    tone={weightPlan?.ok ? 'success' : (weightPlan?.total ?? 0) > 100 ? 'danger' : 'accent'}
                                />
                                <span className={styles.allocationText} style={{ color: weightPlan?.ok ? 'var(--color-success)' : 'var(--color-error)' }}>
                                    {splitType === 'percentage'
                                        ? weightPlan?.ok ? '100% shared out' : `${weightPlan?.total ?? 0}% of 100% shared out`
                                        : weightPlan?.ok ? `${weightPlan.total} shares in all` : 'Give someone at least one share'}
                                </span>
                            </div>
                        </>
                    )}
                </section>
            )}

            {/*
              * ── More options: the method, percent and shares (the split card's own switch) and, for any
              * expense, Repeat (rent, Wi-Fi, subscriptions). Most expenses happen once, so it waits here.
              */}
            {moreOptions ? (
                <>
                    {personal ? null : (
                        <div className={cn(styles.pickers, styles.pickersOne)}>
                            <button type="button" className={styles.picker} data-glass="thin" onClick={() => setSheet('method')}>
                                <span className={styles.pickerLabel}>Method <ChevronDown size={12} /></span>
                                <span className={styles.pickerValue}>
                                    <PaymentIcon method={method} size={15} />
                                    <span className={styles.pickerText}>{methodData.label}</span>
                                </span>
                            </button>
                        </div>
                    )}
                    <div className={styles.repeatRow}>
                        <span className={styles.repeatLabel}>Repeat</span>
                        <Segmented<Repeat | 'never'>
                            size="sm"
                            ariaLabel="Repeat"
                            value={repeat}
                            onChange={(value) => { haptics.light(); setRepeat(value); }}
                            options={[
                                { value: 'never', label: 'Never' },
                                { value: 'week', label: 'Weekly' },
                                { value: 'month', label: 'Monthly' },
                                { value: 'year', label: 'Yearly' },
                            ]}
                        />
                    </div>
                </>
            ) : (
                <button type="button" className={styles.moreOptions} onClick={() => { haptics.light(); setMoreOptions(true); }}>
                    {/* "More options: …" wraps on a phone once it names all four */}
                    {personal ? 'More options: repeat' : 'More: method, percent, shares, repeat'} <ChevronDown size={14} />
                </button>
            )}

            {/* ── Impact preview ── */}
            {impactPreview.length > 0 && !personal && (
                <section className={styles.card} data-glass="reg" aria-label="Balance impact">
                    <div className={styles.cardHead}>
                        <span className={styles.cardTitle}>How balances change</span>
                        <TrendingUp size={16} style={{ color: 'var(--accent-strong)' }} />
                    </div>
                    <div>
                        {impactPreview.map((entry) => (
                            <div key={entry.memberId} className={styles.impactRow}>
                                <span className={styles.impactName}>
                                    <Avatar name={entry.fullName} image={entry.image} size="xs" />
                                    <span>{entry.name}</span>
                                </span>
                                <span
                                    className={styles.impactValue}
                                    style={{ color: entry.delta > 0 ? 'var(--color-success)' : 'var(--color-error)' }}
                                >
                                    {entry.delta > 0 ? 'gets back ' : 'owes '}
                                    {formatCurrency(Math.abs(entry.delta))}
                                </span>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {duplicateCandidates.length > 0 && !personal && (
                <Notice tone="warning" icon={<AlertTriangle size={16} />} title="Possible duplicate">
                    A matching expense was added recently. Tap Add again only if this is a real second charge.
                    <div className={styles.duplicateList}>
                        {duplicateCandidates.map((transaction) => (
                            <div key={transaction.id} className={styles.duplicateItem} data-glass="thin">
                                <strong>{transaction.title} · {formatCurrency(transaction.amount)}</strong>
                                {' — '}paid by {transaction.payer.name || 'someone'}, {new Date(transaction.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                            </div>
                        ))}
                    </div>
                </Notice>
            )}

            {/* ── Numpad ── */}
            <div className={styles.numpad} aria-label="Number pad">
                {NUMPAD_KEYS.map((key) => (
                    <motion.button
                        key={key}
                        type="button"
                        className={cn(
                            styles.key,
                            (key === '+' || key === '-') && styles.keyOp,
                            key === 'del' && styles.keyDel,
                            key === '=' && styles.keyEq,
                        )} data-glass="clear"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => {
                            if (key === '00') {
                                handleNumPad('0');
                                handleNumPad('0');
                            } else {
                                handleNumPad(key);
                            }
                        }}
                        aria-label={key === 'del' ? 'Delete' : key === '=' ? 'Calculate' : key === '+' ? 'Plus' : key === '-' ? 'Minus' : key}
                    >
                        {key === 'del' ? <Delete size={21} />
                            : key === '+' ? <Plus size={20} />
                                : key === '-' ? <Minus size={20} />
                                    : key === '=' ? <Equal size={20} />
                                        : key}
                    </motion.button>
                ))}
            </div>

            {/* ── Submit ── */}
            <div className={styles.submitBar}>
                <Button
                    fullWidth
                    size="xl"
                    disabled={!numericAmount || (!personal && splitType === 'amounts' && Boolean(plan.problem))}
                    loading={saving}
                    leftIcon={<Check size={19} />}
                    onClick={handleSave}
                >
                    {numericAmount > 0 ? `Add ${formatCurrency(totalPaise)}${personal ? ' to Personal' : ''}` : 'Add expense'}
                </Button>
            </div>

            <VoiceInput
                memberNames={members.map((member) => member.name)}
                members={members.map((member) => ({ name: member.name, image: member.image }))}
                groupName={selectedGroup?.name || 'Group'}
                onResult={handleVoiceResult}
            />

            {/* ── Group picker ── */}
            <Modal isOpen={sheet === 'group'} onClose={() => setSheet(null)} title="Choose a group" size="small">
                <div className={styles.optionList}>
                    <button
                        type="button"
                        className={cn(styles.option, personal && styles.optionActive)} data-glass="thin"
                        onClick={() => { setPersonal(true); setSheet(null); }}
                    >
                        <span className={styles.optionIcon}>👤</span>
                        <span className={styles.optionText}>Personal · just you</span>
                        {personal && <Check size={18} className={styles.optionCheck} />}
                    </button>
                    {groups.map((group) => (
                        <button
                            key={group.id}
                            type="button"
                            className={cn(styles.option, !personal && selectedGroupId === group.id && styles.optionActive)} data-glass="thin"
                            onClick={() => { setPersonal(false); setSelectedGroupId(group.id); setSheet(null); }}
                        >
                            <span className={styles.optionIcon}>{group.emoji}</span>
                            <span className={styles.optionText}>{group.name}</span>
                            {!personal && selectedGroupId === group.id && <Check size={18} className={styles.optionCheck} />}
                        </button>
                    ))}
                </div>
            </Modal>

            {/* ── Category picker ── */}
            <Modal
                isOpen={sheet === 'category'}
                onClose={() => { setSheet(null); setIsCustomCategory(false); }}
                title={isCustomCategory ? 'Custom category' : 'Category'}
                size="small"
            >
                {isCustomCategory ? (
                    <div className={styles.sheetStack}>
                        <label className={styles.titleField} data-glass="thin">
                            <span style={{ display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: 13, background: 'var(--bg-tertiary)' }}>
                                <PencilLine size={18} />
                            </span>
                            <input
                                className={styles.titleInput}
                                ref={customCategoryRef}
                                placeholder="e.g. Scuba diving"
                                value={customCatValue}
                                onChange={(event) => setCustomCatValue(event.target.value)}
                                maxLength={30}
                            />
                        </label>
                        <Button
                            fullWidth
                            size="lg"
                            disabled={!customCatValue.trim()}
                            onClick={() => {
                                setCategory(customCatValue.trim());
                                setCategoryTouched(true);
                                setSheet(null);
                                setIsCustomCategory(false);
                            }}
                        >
                            Use this category
                        </Button>
                        <Button fullWidth variant="ghost" onClick={() => { setIsCustomCategory(false); setCustomCatValue(''); }}>
                            Back to categories
                        </Button>
                    </div>
                ) : (
                    <div className={styles.categoryGrid}>
                        {Object.entries(CATEGORIES).filter(([key]) => key !== 'other').map(([key, value]) => (
                            <motion.button
                                key={key}
                                type="button"
                                className={cn(styles.categoryItem, category === key && styles.categoryItemActive)} data-glass="thin"
                                whileTap={{ scale: 0.94 }}
                                onClick={() => {
                                    setCategory(key);
                                    setCategoryTouched(true);
                                    setSheet(null);
                                }}
                            >
                                <CategoryTile category={key} size={42} />
                                <span className={styles.categoryLabel}>{value.label}</span>
                            </motion.button>
                        ))}
                        <button type="button" className={styles.customCategory} onClick={() => setIsCustomCategory(true)}>
                            <PencilLine size={16} /> Something else…
                        </button>
                    </div>
                )}
            </Modal>

            {/* ── Payer picker ── */}
            <Modal isOpen={sheet === 'payer'} onClose={() => setSheet(null)} title="Who paid?" size="small">
                <div className={styles.optionList}>
                    {members.map((member) => (
                        <button
                            key={member.id}
                            type="button"
                            className={cn(styles.option, !severalPaid && payerId === member.id && styles.optionActive)} data-glass="thin"
                            onClick={() => { setPayerId(member.id); setSeveralPaid(false); setSheet(null); }}
                        >
                            <Avatar name={member.name} image={member.image} size="md" />
                            <span className={styles.optionText}>
                                {member.id === currentUser?.id ? `${member.name} (you)` : member.name}
                            </span>
                            {!severalPaid && payerId === member.id && <Check size={18} className={styles.optionCheck} />}
                        </button>
                    ))}
                    {members.length > 1 && (
                        <button
                            type="button"
                            className={cn(styles.option, severalPaid && styles.optionActive)} data-glass="thin"
                            onClick={() => {
                                // A start that already adds up: whoever was paying, the whole amount.
                                if (!severalPaid) setPaidParts(payerId && totalPaise > 0 ? { [payerId]: totalPaise } : {});
                                setSeveralPaid(true);
                                setSheet(null);
                            }}
                        >
                            <span className={styles.optionIcon}><Users size={20} /></span>
                            <span className={styles.optionText}>Several people paid</span>
                            {severalPaid && <Check size={18} className={styles.optionCheck} />}
                        </button>
                    )}
                </div>
            </Modal>

            {/* ── Method picker ── */}
            <Modal isOpen={sheet === 'method'} onClose={() => setSheet(null)} title="Payment method" size="small">
                <div className={styles.optionList}>
                    {Object.entries(PAYMENT_METHODS).map(([key, value]) => (
                        <button
                            key={key}
                            type="button"
                            className={cn(styles.option, method === key && styles.optionActive)} data-glass="thin"
                            onClick={() => { setMethod(key); setSheet(null); }}
                        >
                            <span className={styles.optionIcon}><PaymentIcon method={key} size={20} /></span>
                            <span className={styles.optionText}>{value.label}</span>
                            {method === key && <Check size={18} className={styles.optionCheck} />}
                        </button>
                    ))}
                </div>
            </Modal>
        </div>
        </>
    );
}

export default function QuickAddPage() {
    return (
        <Suspense fallback={
            <div className={styles.composer}>
                <Skeleton variant="rectangular" height={150} radius={28} />
            </div>
        }>
            <QuickAddContent />
        </Suspense>
    );
}
