/**
 * The app's way to the server: the API contract (src/lib/contract/v1.ts) made into calls.
 *
 * - Every request carries the access token; one about to expire is refreshed first, and a 401 is
 *   refreshed and retried once. However many requests find the token stale, one refresh runs.
 * - Every answer is checked against the contract, so the screens only ever see what it promises.
 * - Every failure is an ApiError saying what kind it was, so a screen can say the right thing:
 *   offline, too slow, signed out, refused (with the server's own sentence), server trouble, or
 *   an answer this app doesn't understand (an old app on a newer server).
 * - An answer counts only once it has been read to its end, within the time limit: on a bad line the
 *   start can arrive and the rest never come. And only in SplitIT's own words: a Wi-Fi's sign-in
 *   page or a proxy's error page neither refuses anything nor signs anyone out.
 *
 * Pure TypeScript: the phone's secure storage comes in as a SessionStore (session.ts), so the
 * website's test runner can test this file (tests/unit/mobileApiClient.test.ts).
 */
import { z } from 'zod';
import {
    ActivityPage,
    CodeSession,
    ContactAdded,
    ContactInviteLink,
    ContactList,
    DeviceList,
    ErrorBody,
    ExpenseEdited,
    ExpenseSaved,
    GroupJoined,
    GroupReceipts,
    GroupBadges,
    Habits,
    InvitationAnswered,
    InvitationList,
    GroupMade,
    InviteLink,
    PersonalList,
    PersonalSaved,
    PlaceholderLink,
    RecurringList,
    RecurringSaved,
    InvitePreview,
    MessagePage,
    MessageSent,
    NotificationList,
    ParsedVoice,
    ReceiptScan,
    SettlementMoved,
    SettlementSaved,
    GroupDetail,
    GroupList,
    MeAnswer,
    Refreshed,
    Session,
    SignUpAnswer,
    SyncAnswer,
    type Me,
    type ProfileUpdate,
    type TokenPair,
    type ActivityQuery,
    type DeviceDetails,
    type HabitsChange,
    type MarkRead,
    type NewContact,
    type ExpenseEdit,
    type NewExpense,
    type NewPersonalExpense,
    type NewRecurring,
    type PersonalEdit,
    type RecurringEdit,
    type NewGroup,
    type NewPlaceholder,
    type NewMessage,
    type NewSettlement,
    type SettlementMove,
    type VoiceParseRequest,
} from '@/lib/contract/v1';

export type ApiErrorKind = 'offline' | 'timeout' | 'signed_out' | 'refused' | 'server' | 'bad_answer';

export class ApiError extends Error {
    constructor(
        readonly kind: ApiErrorKind,
        message: string,
        readonly status: number | null = null,
        readonly code: string | null = null,
        /** Too many requests: how long the server asks to be left alone. */
        readonly retryAfterMs: number | null = null,
    ) {
        super(message);
        this.name = 'ApiError';
    }
}

/** What outlives the app being closed: kept in the phone's secure storage. */
export interface StoredSession {
    refreshToken: string;
    deviceId: string;
}

export interface SessionStore {
    load(): Promise<StoredSession | null>;
    save(session: StoredSession): Promise<void>;
    clear(): Promise<void>;
}

export interface ApiOptions {
    baseUrl: string;
    store: SessionStore;
    /** What this phone is, sent at sign-in. */
    device: () => Omit<DeviceDetails, 'deviceId'>;
    fetch?: typeof fetch;
    timeoutMs?: number;
    /** The server ended the session: the app goes back to sign-in. */
    onSignedOut?: (code: string | null) => void;
    now?: () => number;
}

/** A token this close to expiring is refreshed before use. */
const EARLY_MS = 30_000;

const OFFLINE = 'You’re offline. Your changes are kept and sent when you’re back.';

/** `timeoutMs`: a request's own limit, for the few that take longer than most (a receipt scan). `picture`: it asks for an image. */
type RequestOptions = RequestInit & { timeoutMs?: number; picture?: boolean };

/** An answer, read to its end. `picture` only when one was asked for and one came. */
interface Answer {
    status: number;
    ok: boolean;
    text: string;
    picture: ArrayBuffer | null;
    retryAfterMs: number | null;
}

/** The body as JSON; `undefined` when it isn't any. Empty (204) reads as null. */
function parsed(text: string): unknown {
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

export function createApi(options: ApiOptions) {
    const send = options.fetch ?? fetch;
    const timeoutMs = options.timeoutMs ?? 15_000;
    const now = options.now ?? Date.now;
    let access: { token: string; expiresAt: number } | null = null;
    let refreshing: Promise<void> | null = null;

    async function request(path: string, { timeoutMs: own, picture = false, ...init }: RequestOptions = {}): Promise<Answer> {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
                reject(new ApiError('timeout', 'The server is taking too long. Try again in a moment.'));
                controller.abort();
            }, own ?? timeoutMs);
        });
        const whole = async (): Promise<Answer> => {
            const response = await send(`${options.baseUrl}${path}`, {
                ...init,
                headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
                signal: controller.signal,
            });
            const { status, ok, headers } = response;
            const isPicture = picture && ok && (headers.get('content-type')?.startsWith('image/') ?? false);
            const seconds = Number(headers.get('retry-after') ?? '');
            return {
                status,
                ok,
                picture: isPicture ? await response.arrayBuffer() : null,
                text: isPicture ? '' : await response.text(),
                retryAfterMs: seconds > 0 ? seconds * 1000 : null,
            };
        };
        try {
            return await Promise.race([whole(), late]);
        } catch (error) {
            if (error instanceof ApiError) throw error;
            throw new ApiError('offline', OFFLINE, null, error instanceof Error ? error.name : null);
        } finally {
            clearTimeout(timer);
        }
    }

    function read<T>(answer: Answer, schema: z.ZodType<T>): T {
        const { status } = answer;
        const body = parsed(answer.text);
        if (!answer.ok) {
            const error = ErrorBody.safeParse(body);
            if (!error.success) {
                // A 404 without the contract's error body: this server doesn't have the call yet (it is older than the app).
                if (status === 404) throw new ApiError('bad_answer', 'The server doesn’t have this yet. It needs an update.', 404, 'not_on_server');
                throw new ApiError('server', 'SplitIT isn’t answering properly right now. Try again in a moment.', status);
            }
            if (status === 401) throw new ApiError('signed_out', error.data.error, 401, error.data.code);
            throw new ApiError(status >= 500 ? 'server' : 'refused', error.data.error, status, error.data.code, answer.retryAfterMs);
        }
        if (body === undefined) throw new ApiError('offline', 'Something on this network answered instead of SplitIT. If this Wi-Fi asks you to sign in, do that first.', status, 'not_splitit');
        const result = schema.safeParse(body);
        if (!result.success) throw new ApiError('bad_answer', 'This version of SplitIT doesn’t understand the server. Update the app.', status);
        return result.data;
    }

    function keep(tokens: TokenPair) {
        access = { token: tokens.accessToken, expiresAt: Date.parse(tokens.accessExpiresAt) };
        return options.store.save({ refreshToken: tokens.refreshToken, deviceId: tokens.deviceId });
    }

    /** Forgets the session. `ended` means the server ended it (not you), so the app says so and goes to sign-in. */
    async function endLocally(code: string | null, ended = true) {
        access = null;
        await options.store.clear();
        if (ended) options.onSignedOut?.(code);
    }

    /** One refresh at a time. Signed out ends the session here; offline keeps it for later. */
    function refresh(): Promise<void> {
        refreshing ??= (async () => {
            const stored = await options.store.load();
            if (!stored) throw new ApiError('signed_out', 'Sign in to continue.', null, 'no_session');
            const response = await request('/api/v1/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: stored.refreshToken }) });
            try {
                const { tokens } = read(response, Refreshed);
                await keep(tokens);
            } catch (error) {
                if (error instanceof ApiError && error.kind === 'signed_out') await endLocally(error.code);
                throw error;
            }
        })().finally(() => {
            refreshing = null;
        });
        return refreshing;
    }

    /** The answer as it came, with the access token on the request: refreshed first, or once after a 401. */
    async function answered(path: string, init: RequestOptions = {}): Promise<Answer> {
        if (!access || access.expiresAt - EARLY_MS <= now()) await refresh();
        const go = () => request(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${access?.token ?? ''}` } });
        let response = await go();
        if (response.status === 401) {
            await refresh();
            response = await go();
        }
        return response;
    }

    async function authed<T>(path: string, schema: z.ZodType<T>, init: RequestOptions = {}): Promise<T> {
        return read(await answered(path, init), schema);
    }

    /** A request made before signing in, carrying what this phone is (and its device id from before). */
    async function open<T>(path: string, body: object, schema: z.ZodType<T>, withDevice = true): Promise<T> {
        const stored = withDevice ? await options.store.load() : null;
        const payload = withDevice ? { ...body, device: { ...options.device(), deviceId: stored?.deviceId ?? null } } : body;
        const response = await request(path, { method: 'POST', body: JSON.stringify(payload) });
        return read(response, schema);
    }

    async function startWith(path: string, body: object): Promise<Me> {
        const session = await open(path, body, Session);
        await keep(session.tokens);
        return session.me;
    }

    return {
        /** Whether this phone holds a session (it may still turn out to have ended). */
        hasSession: async () => Boolean(await options.store.load()),
        signInWithPassword: (email: string, password: string) => startWith('/api/v1/auth/password', { email, password }),
        /** Emails a 6-digit code: to sign in, to confirm a new account again, or to reset a password. */
        requestEmailCode: (email: string, purpose: 'sign_in' | 'confirm_sign_up' | 'password_reset') =>
            open('/api/v1/auth/email-code', { email, purpose }, z.object({ sent: z.boolean() }), false).then(() => undefined),
        /** Signs in with an emailed code; `isNew` means the account has no name yet. */
        async signInWithEmailCode(email: string, code: string, purpose: 'sign_in' | 'confirm_sign_up' = 'sign_in') {
            const session = await open('/api/v1/auth/email-code/verify', { email, code, purpose }, CodeSession);
            await keep(session.tokens);
            return { me: session.me, isNew: session.isNew };
        },
        /** Creates an account; `codeSent` means confirm it with the emailed code next. */
        async signUp(name: string, email: string, password: string): Promise<{ codeSent: boolean; me: Me | null }> {
            const answer = await open('/api/v1/auth/sign-up', { name, email, password }, SignUpAnswer);
            if (answer.session) await keep(answer.session.tokens);
            return { codeSent: answer.codeSent, me: answer.session?.me ?? null };
        },
        /** Sets a new password with an emailed code; every other session ends and this phone is signed in. */
        resetPassword: (email: string, code: string, password: string) => startWith('/api/v1/auth/password-reset', { email, code, password }),
        /** Trades the website's one-time code (after Google or GitHub) and this phone's PKCE verifier for a session. */
        exchangeHandoff: (code: string, verifier: string) => startWith('/api/v1/auth/handoff/exchange', { code, verifier }),
        /** Ends every session of the account, this one too. */
        async signOutEverywhere() {
            // 204: no body, which the client reads as null.
            await authed('/api/v1/auth/sign-out-everywhere', z.null(), { method: 'POST' });
            await endLocally(null, false);
        },
        /** Closes the account (refused, with why, while you owe or are owed); every session ends, this one too. */
        async deleteAccount() {
            await authed('/api/v1/me', z.null(), { method: 'DELETE' });
            await endLocally(null, false);
        },
        /** Everything the app holds about you, as one JSON document. */
        exportData: () => authed('/api/v1/me/export', z.record(z.string(), z.unknown())),
        /** The phones signed in to your account, this one first. */
        devices: () => authed('/api/v1/devices', DeviceList),
        /** Signs one of your other phones out and forgets it. */
        forgetDevice: (id: string) => authed(`/api/v1/devices/${encodeURIComponent(id)}`, z.null(), { method: 'DELETE' }),
        /** Your name and UPI ID. */
        updateMe: (update: ProfileUpdate) =>
            authed('/api/v1/me', MeAnswer, { method: 'PATCH', body: JSON.stringify(update) }).then((answer) => answer.me),
        /** Ends the session here at once; telling the server is best effort, and nobody waits for it. */
        async signOut() {
            const stored = await options.store.load();
            await endLocally(null, false);
            if (stored) void request('/api/v1/auth/sign-out', { method: 'POST', body: JSON.stringify({ refreshToken: stored.refreshToken }) }).catch(() => undefined);
        },
        me: () => authed('/api/v1/me', MeAnswer).then((answer) => answer.me),
        /** A photo of a bill (a JPEG data URL) read by the server's AI, which answers within 25 s; the rest is the photo's journey. */
        scanReceipt: (image: string) => authed('/api/v1/receipts/scan', ReceiptScan, { method: 'POST', body: JSON.stringify({ image }), timeoutMs: 40_000 }),
        /** A recording of someone saying an expense, heard and read by the server's AI. */
        parseVoice: (request: VoiceParseRequest) => authed('/api/v1/voice/parse', ParsedVoice, { method: 'POST', body: JSON.stringify(request), timeoutMs: 40_000 }),
        /** Saves an expense; the same clientId again saves nothing new (`replayed`). */
        saveExpense: (expense: NewExpense) => authed('/api/v1/expenses', ExpenseSaved, { method: 'POST', body: JSON.stringify(expense) }),
        editExpense: (id: string, edit: ExpenseEdit) => authed(`/api/v1/expenses/${encodeURIComponent(id)}`, ExpenseEdited, { method: 'PATCH', body: JSON.stringify(edit) }),
        /** 204: no body, which the client reads as null. */
        deleteExpense: (id: string) => authed(`/api/v1/expenses/${encodeURIComponent(id)}`, z.null(), { method: 'DELETE' }),
        /** Your personal expenses (Phase 6 step 3), newest first. */
        listPersonal: () => authed('/api/v1/personal', PersonalList),
        /** Saves one; the same clientId (or captured payment) again saves nothing new (`replayed`). */
        savePersonal: (expense: NewPersonalExpense) => authed('/api/v1/personal', PersonalSaved, { method: 'POST', body: JSON.stringify(expense) }),
        editPersonal: (id: string, edit: PersonalEdit) => authed(`/api/v1/personal/${encodeURIComponent(id)}`, PersonalSaved.pick({ expense: true }), { method: 'PATCH', body: JSON.stringify(edit) }),
        deletePersonal: (id: string) => authed(`/api/v1/personal/${encodeURIComponent(id)}`, z.null(), { method: 'DELETE' }),
        /** Your repeats and those in your groups (Phase 6 step 4), and ones your spending suggests. Due ones are added first. */
        recurring: () => authed('/api/v1/recurring', RecurringList),
        /** Sets one up; the same clientId again sets up nothing new (`replayed`). */
        startRecurring: (rule: NewRecurring) => authed('/api/v1/recurring', RecurringSaved, { method: 'POST', body: JSON.stringify(rule) }),
        /** Changes, pauses or resumes one you can change: only what's sent changes. */
        editRecurring: (id: string, edit: RecurringEdit) => authed(`/api/v1/recurring/${encodeURIComponent(id)}`, RecurringSaved.pick({ rule: true }), { method: 'PATCH', body: JSON.stringify(edit) }),
        /** Stops one for good; what it added stays. 204: no body. */
        deleteRecurring: (id: string) => authed(`/api/v1/recurring/${encodeURIComponent(id)}`, z.null(), { method: 'DELETE' }),
        /** Your points, weekly streak, level, quests and badges (Phase 7 steps 3 and 4). */
        habits: () => authed('/api/v1/habits', Habits),
        changeHabits: (change: HabitsChange) => authed('/api/v1/habits', Habits, { method: 'PATCH', body: JSON.stringify(change) }),
        /** The badges of those in a group who chose to show theirs. */
        groupBadges: (groupId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/badges`, GroupBadges),
        /** A trip's recap drawn by the server in your palette, as a PNG to share. No `trip`: the group's current one. */
        async recapPicture(groupId: string, { trip, hideAmounts, palette }: { trip: string | null; hideAmounts: boolean; palette: string }): Promise<ArrayBuffer> {
            const query = new URLSearchParams({ palette, ...(trip ? { trip } : {}), ...(hideAmounts ? { amounts: 'hidden' } : {}) });
            const answer = await answered(`/api/v1/groups/${encodeURIComponent(groupId)}/recap/picture?${query.toString()}`, { headers: { Accept: 'image/png' }, timeoutMs: 30_000, picture: true });
            // Refused, or something that isn't a picture (a sign-in page of the Wi-Fi's, say): an ApiError that says which.
            return answer.picture ?? read(answer, z.never());
        },
        askSettlement: (settlement: NewSettlement) => authed('/api/v1/settlements', SettlementSaved, { method: 'POST', body: JSON.stringify(settlement) }),
        moveSettlement: (id: string, move: SettlementMove) => authed(`/api/v1/settlements/${encodeURIComponent(id)}`, SettlementMoved, { method: 'POST', body: JSON.stringify(move) }),
        /** A group's chat, oldest first; `cursor` asks for the page before. */
        messages: (groupId: string, cursor?: string | null) =>
            authed(`/api/v1/groups/${encodeURIComponent(groupId)}/messages${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, MessagePage),
        sendMessage: (groupId: string, message: NewMessage) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/messages`, MessageSent, { method: 'POST', body: JSON.stringify(message) }),
        createGroup: (group: NewGroup) => authed('/api/v1/groups', GroupMade, { method: 'POST', body: JSON.stringify(group) }),
        /** `by` is who sent the link, as the link says it (src/lib/joinLink.ts). */
        joinGroup: (inviteCode: string, by: string | null = null) => authed('/api/v1/groups/join', GroupJoined, { method: 'POST', body: JSON.stringify({ inviteCode, by }) }),
        /** What an invite code opens, before joining. */
        previewInvite: (inviteCode: string) => authed(`/api/v1/groups/join?code=${encodeURIComponent(inviteCode)}`, InvitePreview),
        removeMember: (groupId: string, userId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`, z.null(), { method: 'DELETE' }),
        deleteGroup: (groupId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}`, z.null(), { method: 'DELETE' }),
        groupReceipts: (groupId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/receipts`, GroupReceipts),
        contacts: () => authed('/api/v1/contacts', ContactList),
        addContact: (contact: NewContact) => authed('/api/v1/contacts', ContactAdded, { method: 'POST', body: JSON.stringify(contact) }),
        removeContact: (id: string) => authed(`/api/v1/contacts/${encodeURIComponent(id)}`, z.null(), { method: 'DELETE' }),
        contactInvite: (id: string, groupId?: string) => authed(`/api/v1/contacts/${encodeURIComponent(id)}/invite`, ContactInviteLink, { method: 'POST', body: JSON.stringify(groupId ? { groupId } : {}) }),
        inviteToGroup: (groupId: string, inviteeId: string) => authed('/api/v1/invitations', z.null(), { method: 'POST', body: JSON.stringify({ groupId, inviteeId }) }),
        invitations: () => authed('/api/v1/invitations', InvitationList),
        answerInvitation: (id: string, accept: boolean) => authed(`/api/v1/invitations/${encodeURIComponent(id)}`, InvitationAnswered, { method: 'POST', body: JSON.stringify({ accept }) }),
        notifications: () => authed('/api/v1/notifications', NotificationList),
        markRead: (which: MarkRead) => authed('/api/v1/notifications/read', z.null(), { method: 'POST', body: JSON.stringify(which) }),
        inviteLink: (groupId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/invite`, InviteLink, { method: 'POST' }),
        /** Adds a friend not on SplitIT yet, by name; answers the link to send them (Phase 6). */
        addPlaceholder: (groupId: string, friend: NewPlaceholder) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}/placeholders`, PlaceholderLink, { method: 'POST', body: JSON.stringify(friend) }),
        /** Their link again, or a new one (`renew`) that ends the old. */
        placeholderLink: (groupId: string, userId: string, renew = false) =>
            authed(`/api/v1/groups/${encodeURIComponent(groupId)}/placeholders/${encodeURIComponent(userId)}/link`, PlaceholderLink, { method: 'POST', body: JSON.stringify({ renew }) }),
        /** Where this phone's push notifications go; null stops them. 204: no body. */
        setPushToken: (token: string | null) => authed('/api/v1/devices/push-token', z.null(), { method: 'PUT', body: JSON.stringify({ token }) }),
        /** Every group you're in, with the ones that changed since the versions given, in full. */
        sync: (known: Record<string, string>) => authed('/api/v1/sync', SyncAnswer, { method: 'POST', body: JSON.stringify({ known }) }),
        groups: () => authed('/api/v1/groups', GroupList).then((answer) => answer.groups),
        group: (groupId: string) => authed(`/api/v1/groups/${encodeURIComponent(groupId)}`, GroupDetail),
        activity: (query: Partial<ActivityQuery> = {}) => {
            const params = new URLSearchParams();
            for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) params.set(key, String(value));
            const search = params.toString();
            return authed(`/api/v1/activity${search ? `?${search}` : ''}`, ActivityPage);
        },
    };
}

export type Api = ReturnType<typeof createApi>;
