import { z } from 'zod';
import { MAX_EXPENSE_PAISE, SPLIT_TYPES } from '@/lib/expenseSplits';
import { FINISH_IDS } from '@/lib/finishes';
import { IDEMPOTENCY_KEY_PATTERN } from '@/lib/idempotency';
import { isDateKey, REPEATS } from '@/lib/recurring';

/**
 * The phone app's API, version 1: what each request sends and each answer
 * holds. The server checks requests against these, the contract tests check
 * answers against them, and the app reads the same file, so the two sides
 * can't drift apart unnoticed.
 *
 * Errors always answer `{ error, code }`: `error` is a sentence to show,
 * `code` is for the app to act on (for example "reused" means sign in again).
 */

export const ErrorBody = z.object({ error: z.string(), code: z.string() });
export type ErrorBody = z.infer<typeof ErrorBody>;

export const DeviceDetails = z.object({
    /** The id the server gave this phone before, to keep one device row. */
    deviceId: z.string().max(64).nullish(),
    platform: z.enum(['android', 'ios']),
    name: z.string().trim().max(80).nullish(),
    appVersion: z.string().trim().max(32).nullish(),
});
export type DeviceDetails = z.infer<typeof DeviceDetails>;

export const PasswordSignIn = z.object({
    email: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(1000),
    device: DeviceDetails,
});
export type PasswordSignIn = z.infer<typeof PasswordSignIn>;


export const RefreshRequest = z.object({ refreshToken: z.string().min(20).max(200) });
export type RefreshRequest = z.infer<typeof RefreshRequest>;

export const TokenPair = z.object({
    accessToken: z.string(),
    accessExpiresAt: z.string(),
    refreshToken: z.string(),
    refreshExpiresAt: z.string(),
    deviceId: z.string(),
});
export type TokenPair = z.infer<typeof TokenPair>;

export const Me = z.object({
    id: z.string(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    image: z.string().nullable(),
    upiId: z.string().nullable(),
    /** The finish your coins wear (src/lib/finishes.ts), as a plain string: an app from before a new one shows the classic coin. */
    finish: z.string().optional(),
});
export type Me = z.infer<typeof Me>;

/** What a successful sign-in answers. */
export const Session = z.object({ tokens: TokenPair, me: Me });
export type Session = z.infer<typeof Session>;

/** What a refresh answers. */
export const Refreshed = z.object({ tokens: TokenPair });
export type Refreshed = z.infer<typeof Refreshed>;

/** What GET /api/v1/me answers. */
export const MeAnswer = z.object({ me: Me });
export type MeAnswer = z.infer<typeof MeAnswer>;

// ── Reads ───────────────────────────────────────────────────

/** Amounts are whole paise, as the server stores them. Times are ISO 8601. */
const Paise = z.number().int();

const Person = z.object({ id: z.string(), name: z.string(), image: z.string().nullable() });

export const GroupSummary = z.object({
    id: z.string(),
    name: z.string(),
    emoji: z.string(),
    members: z.array(Person),
    /** Positive: the group owes you. Negative: you owe the group. */
    myBalance: Paise,
    totalSpent: Paise,
    lastActivityAt: z.string().nullable(),
});
export type GroupSummary = z.infer<typeof GroupSummary>;

export const GroupList = z.object({ groups: z.array(GroupSummary) });
export type GroupList = z.infer<typeof GroupList>;

const PersonBalance = Person.extend({
    upiId: z.string().nullable(),
    balance: Paise,
    /** False for someone who has left but still owes or is owed. */
    isMember: z.boolean(),
    /** Added by name and not on SplitIT yet: no account, so no UPI ID, pushes or sign-in (Phase 6). Absent from older servers. */
    placeholder: z.boolean().optional(),
});

/** One payment of the fewest that settle the group. */
const Transfer = z.object({ fromId: z.string(), toId: z.string(), amount: Paise, toUpiId: z.string().nullable() });

export const GroupDetail = z.object({ group: GroupSummary, people: z.array(PersonBalance), transfers: z.array(Transfer) });
export type GroupDetail = z.infer<typeof GroupDetail>;

export const ActivityItem = z.object({
    id: z.string(),
    kind: z.enum(['expense', 'settlement']),
    groupId: z.string(),
    /** An expense's title; empty for a settlement, which the app words from the names. */
    title: z.string(),
    category: z.string(),
    amount: Paise,
    /** Who paid the expense, or who sent the settlement. */
    actorId: z.string(),
    actorName: z.string(),
    /** Who received a settlement; null for an expense. */
    otherId: z.string().nullable(),
    otherName: z.string().nullable(),
    /** What it did to your balance: an expense you paid for raises it, a payment you received lowers it. */
    yours: Paise,
    /** A settlement's status (pending ones don't move balances yet); null for an expense. */
    status: z.string().nullable(),
    at: z.string(),
});
export type ActivityItem = z.infer<typeof ActivityItem>;

export const ActivityQuery = z.object({
    groupId: z.string().max(64).optional(),
    /** Where the previous page ended: its `nextBefore`, as given. */
    before: z.string().max(160).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ActivityQuery = z.infer<typeof ActivityQuery>;

export const ActivityPage = z.object({ items: z.array(ActivityItem), nextBefore: z.string().nullable() });
export type ActivityPage = z.infer<typeof ActivityPage>;

// ── Writes ──────────────────────────────────────────────────

const Share = z.object({ userId: z.string().max(64), amount: z.number().int().nonnegative() });

/** Several payers (Phase 6 step 2): each one's part, in paise, adding up to the amount. Absent or one: payerId paid it all. */
const Payers = z.array(z.object({ userId: z.string().max(64), amount: z.number().int().positive() })).max(50);

export const NewExpense = z.object({
    /** Made on the phone (a UUID), and the save's key: a retried save never makes a second expense. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN),
    groupId: z.string().max(64),
    title: z.string().trim().min(1).max(100),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE),
    category: z.string().min(1).max(40).default('general'),
    /** Who paid; you, when left out. */
    payerId: z.string().max(64).optional(),
    /** Several people paid: each one's part. */
    payers: Payers.optional(),
    splitType: z.enum(SPLIT_TYPES).default('equal'),
    /** Equal splits: who shares it; everyone, when left out. */
    splitAmong: z.array(z.string().max(64)).max(200).optional(),
    /** Percentage and custom splits: each share, in paise. */
    splits: z.array(Share).max(200).optional(),
    /** Add it again every week, month or year from today, shared the same way (Phase 6 step 4). */
    repeat: z.enum(REPEATS).optional(),
});
export type NewExpense = z.infer<typeof NewExpense>;

export const Expense = z.object({
    id: z.string(),
    groupId: z.string(),
    title: z.string(),
    amount: Paise,
    category: z.string(),
    payerId: z.string(),
    /** Several payers' parts; absent when payerId paid it all. Absent from older servers. */
    payers: Payers.optional(),
    splitType: z.string(),
    splits: z.array(Share),
    createdAt: z.string(),
    /** When it last changed: an edit sends it back, so an edit made elsewhere since is not overwritten. */
    updatedAt: z.string().optional(),
});
export type Expense = z.infer<typeof Expense>;

/** What saving an expense answers; `replayed` when it was saved before under the same clientId. */
export const ExpenseSaved = z.object({ expense: Expense, replayed: z.boolean() });
export type ExpenseSaved = z.infer<typeof ExpenseSaved>;

/**
 * Changes to an expense: only what's sent changes. A new amount, split type or set of sharers
 * recomputes the shares as adding one does; percentage and custom splits need each share.
 */
export const ExpenseEdit = z.object({
    title: z.string().trim().min(1).max(100).optional(),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE).optional(),
    category: z.string().min(1).max(40).optional(),
    splitType: z.enum(SPLIT_TYPES).optional(),
    splitAmong: z.array(z.string().max(64)).max(200).optional(),
    splits: z.array(Share).max(200).optional(),
    /** Who paid, again: one part (they paid it all) or several adding up to the amount. */
    payers: Payers.optional(),
    /** The expense's updatedAt as you last saw it: if it changed since, the edit is refused (code "conflict"). */
    expectedUpdatedAt: z.string().datetime().optional(),
});
export type ExpenseEdit = z.infer<typeof ExpenseEdit>;

export const ExpenseEdited = z.object({ expense: Expense });
export type ExpenseEdited = z.infer<typeof ExpenseEdited>;

/**
 * Personal expenses (Phase 6 step 3): money that's only yours, apart from groups and balances, seen
 * by no one else. The website and the phone send the same shapes (src/lib/services/personal.ts).
 */
export const PersonalExpense = z.object({
    id: z.string(),
    title: z.string(),
    amount: Paise,
    category: z.string(),
    /** When the money went. */
    date: z.string(),
    note: z.string().nullable(),
    /** The UPI reference of the captured payment it came from. */
    reference: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
});
export type PersonalExpense = z.infer<typeof PersonalExpense>;

export const NewPersonalExpense = z.object({
    /** Made where it was added (a UUID), and the save's key: a retried save never makes a second one. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN),
    title: z.string().trim().min(1).max(100),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE),
    category: z.string().min(1).max(40).default('general'),
    /** When the money went; now, when left out. */
    date: z.string().datetime().optional(),
    note: z.string().trim().max(200).nullish(),
    /** A captured payment's UPI reference: the same payment, sent again, finds the one saved. */
    reference: z.string().trim().min(1).max(64).nullish(),
    /** Add it again every week, month or year from its day (Phase 6 step 4). */
    repeat: z.enum(REPEATS).optional(),
});
export type NewPersonalExpense = z.infer<typeof NewPersonalExpense>;

/** Changes to a personal expense: only what's sent changes. */
export const PersonalEdit = z.object({
    title: z.string().trim().min(1).max(100).optional(),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE).optional(),
    category: z.string().min(1).max(40).optional(),
    date: z.string().datetime().optional(),
    note: z.string().trim().max(200).nullish(),
});
export type PersonalEdit = z.infer<typeof PersonalEdit>;

/** What saving one answers; `replayed` when it was saved before (same clientId, or the same captured payment). */
export const PersonalSaved = z.object({ expense: PersonalExpense, replayed: z.boolean() });
export type PersonalSaved = z.infer<typeof PersonalSaved>;

export const PersonalList = z.object({ expenses: z.array(PersonalExpense) });
export type PersonalList = z.infer<typeof PersonalList>;

// ── Recurring expenses (Phase 6 step 4) ───────────────

const Repeat = z.enum(REPEATS);

const DateKey = z.string().refine(isDateKey, 'Pick a day');

/** An expense that comes round on its own: added for you each time it's due. */
export const Recurring = z.object({
    id: z.string(),
    /** Null: personal. */
    groupId: z.string().nullable(),
    groupName: z.string().nullable(),
    title: z.string(),
    amount: Paise,
    category: z.string(),
    every: Repeat,
    /** The first day it was due (India date, "2026-12-01"). */
    startsOn: z.string(),
    /** The next day it's due (India date). */
    nextOn: z.string(),
    /** How many times it has been added. */
    count: z.number().int(),
    paused: z.boolean(),
    /** Why it stopped by itself (someone in it left the group); null when paused by hand or running. */
    pausedReason: z.string().nullable(),
    /** Who set it up; it's added as them. */
    createdBy: z.object({ id: z.string(), name: z.string().nullable() }),
    /** Whether you can change, pause or delete it: you set it up, or you own its group. */
    canChange: z.boolean(),
});
export type Recurring = z.infer<typeof Recurring>;

/** An expense that looks like it repeats, offered as one to set up. */
export const RepeatSuggestion = z.object({
    title: z.string(),
    amount: Paise,
    every: Repeat,
    groupId: z.string().nullable(),
    groupName: z.string().nullable(),
    category: z.string(),
    /** When the next one would be due. */
    nextOn: z.string(),
    /** How many times it was seen. */
    seen: z.number().int(),
});
export type RepeatSuggestion = z.infer<typeof RepeatSuggestion>;

export const RecurringList = z.object({ rules: z.array(Recurring), suggestions: z.array(RepeatSuggestion) });
export type RecurringList = z.infer<typeof RecurringList>;

/**
 * A new repeat, not tied to an expense already saved (a suggestion taken up): the first one is
 * added on `startsOn`. A group's is paid by you and shared equally by everyone in it.
 */
export const NewRecurring = z.object({
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN),
    groupId: z.string().max(64).nullish(),
    title: z.string().trim().min(1).max(100),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE),
    category: z.string().min(1).max(40).default('general'),
    every: Repeat,
    startsOn: DateKey,
});
export type NewRecurring = z.infer<typeof NewRecurring>;

/** Changes to a repeat: only what's sent changes. A new amount keeps each share's proportion. */
export const RecurringEdit = z.object({
    title: z.string().trim().min(1).max(100).optional(),
    amount: z.number().int().positive().max(MAX_EXPENSE_PAISE).optional(),
    category: z.string().min(1).max(40).optional(),
    paused: z.boolean().optional(),
});
export type RecurringEdit = z.infer<typeof RecurringEdit>;

export const RecurringSaved = z.object({ rule: Recurring, replayed: z.boolean() });
export type RecurringSaved = z.infer<typeof RecurringSaved>;

// ── Contacts and invitations (Phase 4 step 4) ───────────────

/** One of your contacts; `userId` is their account's when their email has one (they can be invited into a group). */
export const Contact = z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
    userId: z.string().nullable(),
    image: z.string().nullable(),
});
export type Contact = z.infer<typeof Contact>;

export const ContactList = z.object({ contacts: z.array(Contact) });
export type ContactList = z.infer<typeof ContactList>;

export const NewContact = z.object({
    name: z.string().trim().min(1, 'Add their name').max(100),
    email: z.string().trim().max(254).email('Enter a valid email address'),
    phone: z.string().trim().max(30).optional(),
});
export type NewContact = z.infer<typeof NewContact>;

export const ContactAdded = z.object({ contact: Contact });
export type ContactAdded = z.infer<typeof ContactAdded>;

/** A link to send a contact: to sign up, or (with a group) to join it. */
export const ContactInviteRequest = z.object({ groupId: z.string().max(64).optional() });
export const ContactInviteLink = z.object({ url: z.string().url(), message: z.string() });
export type ContactInviteLink = z.infer<typeof ContactInviteLink>;

export const GroupInvitationRequest = z.object({ groupId: z.string().max(64), inviteeId: z.string().max(64) });
export type GroupInvitationRequest = z.infer<typeof GroupInvitationRequest>;

/** An invitation into a group, waiting for your answer. */
export const Invitation = z.object({ id: z.string(), groupId: z.string(), groupName: z.string(), groupEmoji: z.string(), fromName: z.string(), createdAt: z.string() });
export type Invitation = z.infer<typeof Invitation>;

export const InvitationList = z.object({ invitations: z.array(Invitation) });
export type InvitationList = z.infer<typeof InvitationList>;

export const InvitationAnswer = z.object({ accept: z.boolean() });
export type InvitationAnswer = z.infer<typeof InvitationAnswer>;

export const InvitationAnswered = z.object({ status: z.string(), groupId: z.string().nullable() });
export type InvitationAnswered = z.infer<typeof InvitationAnswered>;

// ── You: your phones (Phase 4 step 5) ───────────────────────

/** A phone signed in to your account. `current` is the one asking; `signedIn` while a session on it is live. */
const DeviceInfo = z.object({
    id: z.string(),
    platform: z.string(),
    name: z.string().nullable(),
    appVersion: z.string().nullable(),
    lastSeenAt: z.string(),
    current: z.boolean(),
    signedIn: z.boolean(),
});
export type DeviceInfo = z.infer<typeof DeviceInfo>;

export const DeviceList = z.object({ devices: z.array(DeviceInfo) });
export type DeviceList = z.infer<typeof DeviceList>;

// ── Notifications (Phase 4 step 6) ──────────────────────────

/** One notification, as the website's bell shows it; `link` is the website's path, which the app maps to its screen. */
const AppNotification = z.object({
    id: z.string(),
    type: z.string(),
    title: z.string(),
    body: z.string(),
    link: z.string().nullable(),
    read: z.boolean(),
    createdAt: z.string(),
    fromName: z.string().nullable(),
});
export type AppNotification = z.infer<typeof AppNotification>;

export const NotificationList = z.object({ notifications: z.array(AppNotification), unread: z.number().int().nonnegative() });
export type NotificationList = z.infer<typeof NotificationList>;

/** Marks these read, or `all` of them. */
export const MarkRead = z.object({ ids: z.array(z.string().max(64)).max(100).optional(), all: z.boolean().optional() });
export type MarkRead = z.infer<typeof MarkRead>;

/** A group's receipt photos: for each expense with one, a link that works for an hour. */
export const GroupReceipts = z.object({ receipts: z.array(z.object({ expenseId: z.string(), url: z.string().url() })) });
export type GroupReceipts = z.infer<typeof GroupReceipts>;

export const NewSettlement = z.object({
    /** Made on the phone (a UUID), and the payment's key: asked again, it finds the same payment. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
    groupId: z.string().max(64),
    toUserId: z.string().max(64),
    /** Set when you are the receiver, recording a payment made to you (cash, say). */
    fromUserId: z.string().max(64).optional(),
    amount: z.number().int().positive().max(2_147_483_647),
    method: z.string().trim().min(1).max(40).default('upi'),
    note: z.string().max(500).optional(),
});
export type NewSettlement = z.infer<typeof NewSettlement>;

/**
 * One step of a settlement. The payer: open_upi (answers the UPI link), mark_paid.
 * The receiver: approve, send_back, mark_received, accept_cash, decline.
 */
export const SettlementMove = z.object({
    action: z.enum(['open_upi', 'mark_paid', 'approve', 'send_back', 'mark_received', 'accept_cash', 'decline']),
    /** mark_paid: it was cash, not UPI. */
    cash: z.boolean().optional(),
    /** mark_paid: the UPI reference the payer's app showed. */
    utrNumber: z.string().trim().max(40).optional(),
});
export type SettlementMove = z.infer<typeof SettlementMove>;

export const Settlement = z.object({
    id: z.string(),
    groupId: z.string(),
    fromId: z.string(),
    toId: z.string(),
    amount: Paise,
    /** pending, initiated, paid_pending (waiting for the receiver), completed or cancelled. */
    status: z.string(),
    method: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: z.string(),
});
export type Settlement = z.infer<typeof Settlement>;

/** `reused` when an identical request was already open: a retry never makes two. */
export const SettlementSaved = z.object({ settlement: Settlement, reused: z.boolean() });
export type SettlementSaved = z.infer<typeof SettlementSaved>;

/** After a step; `upiUrl` only after open_upi. */
export const SettlementMoved = z.object({ settlement: Settlement, upiUrl: z.string().nullable() });
export type SettlementMoved = z.infer<typeof SettlementMoved>;

export const ChatMessage = z.object({
    id: z.string(),
    senderId: z.string(),
    senderName: z.string().nullable(),
    /** text and payment_reminder from people; system and expense_added from the server. */
    type: z.string(),
    content: z.string(),
    settlementId: z.string().nullable(),
    transactionId: z.string().nullable(),
    createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** Oldest first; `nextCursor` asks for the page before it. */
export const MessagePage = z.object({ messages: z.array(ChatMessage), nextCursor: z.string().nullable() });
export type MessagePage = z.infer<typeof MessagePage>;

export const NewMessage = z.object({
    /** Made on the phone (a UUID), and the message's key: sent again, it isn't posted twice. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
    content: z.string().trim().min(1).max(1000),
    type: z.enum(['text', 'payment_reminder']).default('text'),
    /** payment_reminder: who is reminded. */
    targetUserId: z.string().max(64).optional(),
});
export type NewMessage = z.infer<typeof NewMessage>;

export const MessageSent = z.object({ message: ChatMessage });
export type MessageSent = z.infer<typeof MessageSent>;

// ── Groups (Phase 2 step 5b) ────────────────────────────────

export const NewGroup = z.object({
    name: z.string().trim().min(1, 'Give the group a name').max(50),
    emoji: z.string().min(1).max(16).default('✈️'),
    /** The asker's key for it: asked again after a lost answer, it isn't made twice. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
});
export type NewGroup = z.infer<typeof NewGroup>;

export const GroupMade = z.object({ groupId: z.string() });
export type GroupMade = z.infer<typeof GroupMade>;

/** `by` is who sent the link, as the link says it (src/lib/joinLink.ts). */
export const JoinGroup = z.object({ inviteCode: z.string().trim().min(1).max(64), by: z.string().trim().max(64).nullish() });
export type JoinGroup = z.infer<typeof JoinGroup>;

/** `joined` is false when you were already in it. */
export const GroupJoined = z.object({ groupId: z.string(), joined: z.boolean() });
export type GroupJoined = z.infer<typeof GroupJoined>;

/** What a link opens, before joining. */
export const InvitePreview = z.object({ groupId: z.string(), name: z.string(), emoji: z.string(), members: z.number().int(), alreadyIn: z.boolean() });
export type InvitePreview = z.infer<typeof InvitePreview>;

/** A link that works for 7 days; the one already out is kept while it still works. */
export const InviteLink = z.object({ inviteCode: z.string(), url: z.string(), expiresAt: z.string() });
export type InviteLink = z.infer<typeof InviteLink>;

// ── Good habits (Phase 7 step 3) ────────────────────────────

const HabitPlace = z.object({ id: z.string(), name: z.string(), emoji: z.string() });

/**
 * One thing that earned points. `kind` is one of src/lib/habits.ts's, as a plain string: an app from
 * before a new kind shows its title and points all the same.
 */
export const HabitAward = z.object({
    id: z.string(),
    kind: z.string(),
    points: z.number().int(),
    at: z.string(),
    title: z.string(),
    /** Null for a friend who joined. `open` is false once the group is deleted. */
    group: HabitPlace.extend({ open: z.boolean() }).nullable(),
});
export type HabitAward = z.infer<typeof HabitAward>;

/** What you owe in a group, and the last day to pay it without it counting as overdue. */
export const HabitOwing = z.object({ group: HabitPlace, amount: Paise, dueOn: z.string(), overdue: z.boolean() });
export type HabitOwing = z.infer<typeof HabitOwing>;

/** One of the month's three quests. `kind` only picks its picture; the title says what to do. */
export const HabitQuest = z.object({ id: z.string(), kind: z.string(), title: z.string(), have: z.number().int(), need: z.number().int(), points: z.number().int() });
export type HabitQuest = z.infer<typeof HabitQuest>;

/** A badge, earned or on the way. */
export const HabitBadge = z.object({ id: z.string(), name: z.string(), how: z.string(), have: z.number().int(), need: z.number().int(), earnedAt: z.string().nullable() });
export type HabitBadge = z.infer<typeof HabitBadge>;

/** What your points add up to (Phase 7 step 4). */
export const Standing = z.object({
    level: z.number().int(),
    /** The points this level began at, and what the next one needs: null at the top. */
    from: z.number().int(),
    next: z.number().int().nullable(),
    quests: z.array(HabitQuest),
    badges: z.array(HabitBadge),
});
export type Standing = z.infer<typeof Standing>;

/** That, with what you chose about it. */
export const Progress = Standing.extend({
    /** The finish your coins wear. */
    finish: z.string(),
    /** Whether your groups may see your badges: never your points, level or streak. */
    showBadges: z.boolean(),
    /** The highest level whose turn of the coin you've seen. */
    seen: z.number().int(),
});
export type Progress = z.infer<typeof Progress>;

/** Your points and weekly streak, only ever yours. With `on` false nothing is counted and the rest is empty. */
export const Habits = z.object({
    on: z.boolean(),
    points: z.number().int(),
    monthPoints: z.number().int(),
    streak: z.object({
        /** Weeks in a row, this one included once something happens in it. */
        weeks: z.number().int(),
        best: z.number().int(),
        thisWeek: z.enum(['counts', 'quiet', 'overdue']),
    }),
    /** How often each kind has earned points, and how many. */
    kinds: z.array(z.object({ kind: z.string(), times: z.number().int(), points: z.number().int() })),
    /** Soonest due first. */
    owing: z.array(HabitOwing),
    /** Newest first. */
    recent: z.array(HabitAward),
    /** Absent while it's off. */
    progress: Progress.optional(),
});
export type Habits = z.infer<typeof Habits>;

/** What you can change about it: any of these, at least one. */
export const HabitsChange = z
    .object({ on: z.boolean(), finish: z.enum(FINISH_IDS), showBadges: z.boolean(), seen: z.number().int().min(1).max(100) })
    .partial()
    .refine((change) => Object.values(change).some((value) => value !== undefined), 'Say what to change');
export type HabitsChange = z.infer<typeof HabitsChange>;

/** The badges people in a group chose to show there: their names, and nothing else about them. */
export const GroupBadges = z.object({ people: z.array(z.object({ userId: z.string(), badges: z.array(z.object({ id: z.string(), name: z.string() })) })) });
export type GroupBadges = z.infer<typeof GroupBadges>;

// ── Friends not on SplitIT yet (Phase 6 step 1) ─────────────

/** Someone added to a group by name. */
export const NewPlaceholder = z.object({
    name: z.string().trim().min(1, 'Give them a name').max(60),
    /** The asker's key for them: asked again after a lost answer, they aren't added twice. */
    clientId: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
});
export type NewPlaceholder = z.infer<typeof NewPlaceholder>;

/** Their claim link: whoever opens it and signs in becomes them. */
export const PlaceholderLink = z.object({ userId: z.string(), name: z.string(), url: z.string() });
export type PlaceholderLink = z.infer<typeof PlaceholderLink>;

/** `renew`: a new link, ending the old one (sent to the wrong person). */
export const PlaceholderLinkRequest = z.object({ renew: z.boolean().default(false) });
export type PlaceholderLinkRequest = z.infer<typeof PlaceholderLinkRequest>;

// ── Push notifications (Phase 3) ────────────────────────────

/** This phone's Firebase Cloud Messaging token; null stops pushes to it. */
export const PushTokenUpdate = z.object({ token: z.string().min(20).max(4096).regex(/^[\w:.-]+$/).nullable() });
export type PushTokenUpdate = z.infer<typeof PushTokenUpdate>;

// ── Sync (Phase 2 step 5) ───────────────────────────────────

/**
 * The phone keeps each of your groups whole and says which version it holds;
 * the server answers with every group you're in now and, in full, only those
 * that changed (or that the phone hasn't got). A group missing from `groupIds`
 * is one you are no longer in.
 */
export const SyncRequest = z.object({
    known: z.record(z.string().max(64), z.string().max(64)).default({}).refine((known) => Object.keys(known).length <= 500, 'Too many groups'),
});
export type SyncRequest = z.infer<typeof SyncRequest>;

const SyncPerson = Person.extend({
    upiId: z.string().nullable(),
    /** False for someone who has left but appears in the group's history. */
    isMember: z.boolean(),
    placeholder: z.boolean().optional(),
});

const SyncExpense = z.object({
    id: z.string(),
    /** Which of the group's trips it belongs to (sent since Phase 7; older copies on a phone lack it). */
    tripId: z.string().optional(),
    title: z.string(),
    category: z.string(),
    amount: Paise,
    payerId: z.string(),
    /** Several payers' parts; absent when payerId paid it all. */
    payers: Payers.optional(),
    splitType: z.string(),
    splits: z.array(Share),
    receiptUrl: z.string().nullable(),
    createdAt: z.string(),
    /** When it last changed (sent since Phase 4; older copies on a phone lack it). */
    updatedAt: z.string().optional(),
});

const SyncSettlement = z.object({
    id: z.string(),
    fromId: z.string(),
    toId: z.string(),
    amount: Paise,
    /** Only completed ones move balances; the rest are on their way. */
    status: z.string(),
    method: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: z.string(),
    /** When it last moved: for a completed one, when it was confirmed (sent since Phase 7). */
    updatedAt: z.string().optional(),
});

/** One of a group's trips: most groups have only the one they were made with, under the group's own name. */
const SyncTrip = z.object({ id: z.string(), title: z.string(), startDate: z.string().nullable(), endDate: z.string().nullable() });

export const SyncGroup = z.object({
    id: z.string(),
    /** Changes whenever anything below does. */
    version: z.string(),
    name: z.string(),
    emoji: z.string(),
    ownerId: z.string(),
    people: z.array(SyncPerson),
    /** Newest first (sent since Phase 7; older copies on a phone lack them). */
    trips: z.array(SyncTrip).optional(),
    /** Oldest first. */
    expenses: z.array(SyncExpense),
    /** Newest first, in any status. */
    settlements: z.array(SyncSettlement),
});
export type SyncGroup = z.infer<typeof SyncGroup>;

export const SyncAnswer = z.object({ groupIds: z.array(z.string()), changed: z.array(SyncGroup) });
export type SyncAnswer = z.infer<typeof SyncAnswer>;

// ── Sign-in, like real apps (Phase 2 step 4) ────────────────

const Email = z.string().trim().max(254).email('Enter a valid email address');
const SixDigits = z.string().regex(/^\d{6}$/, 'The code is 6 digits');

/** Emails a 6-digit code: to sign in without a password, to confirm a new account again, or to reset a password. */
export const EmailCodeRequest = z.object({ email: Email, purpose: z.enum(['sign_in', 'confirm_sign_up', 'password_reset']).default('sign_in') });
export type EmailCodeRequest = z.infer<typeof EmailCodeRequest>;

export const EmailCodeSignIn = z.object({
    email: Email,
    code: SixDigits,
    /** confirm_sign_up after creating an account; sign_in otherwise. */
    purpose: z.enum(['sign_in', 'confirm_sign_up']).default('sign_in'),
    device: DeviceDetails,
});
export type EmailCodeSignIn = z.infer<typeof EmailCodeSignIn>;

/** A sign-in that may be the account's first: `isNew` means the app asks for a name. */
export const CodeSession = Session.extend({ isNew: z.boolean() });
export type CodeSession = z.infer<typeof CodeSession>;

export const SignUp = z.object({
    name: z.string().trim().min(2, 'Use at least 2 characters for your name').max(60, 'Use at most 60 characters for your name'),
    email: Email,
    password: z.string().min(1).max(1000),
    device: DeviceDetails,
});
export type SignUp = z.infer<typeof SignUp>;

/** `codeSent`: a confirmation code is on its way, then EmailCodeSignIn with confirm_sign_up. Else signed in already. */
export const SignUpAnswer = z.object({ codeSent: z.boolean(), session: Session.nullable() });
export type SignUpAnswer = z.infer<typeof SignUpAnswer>;

export const PasswordResetWithCode = z.object({ email: Email, code: SixDigits, password: z.string().min(1).max(1000), device: DeviceDetails });
export type PasswordResetWithCode = z.infer<typeof PasswordResetWithCode>;

/** The code the website handed back after Google or GitHub, with the PKCE verifier only this phone holds. */
export const HandoffExchange = z.object({
    code: z.string().min(20).max(200),
    verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
    device: DeviceDetails,
});
export type HandoffExchange = z.infer<typeof HandoffExchange>;

/** The website's own profile rules (PATCH /api/me). */
export const ProfileUpdate = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    upiId: z.string().trim().max(100).regex(/^[\w.-]+@[\w]+$/, 'Invalid UPI ID format (e.g. name@bank)').optional().or(z.literal('')),
});
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;

// ── Receipt scans (POST /api/v1/receipts/scan) ──

/** The most a scanned photo may be, as a data URL: the app shrinks photos well under it. */
export const RECEIPT_IMAGE_MAX_CHARS = 4_000_000;

/** A photo of a bill, as a JPEG, PNG or WebP data URL. */
export const ReceiptScanRequest = z.object({ image: z.string().max(RECEIPT_IMAGE_MAX_CHARS) });
export type ReceiptScanRequest = z.infer<typeof ReceiptScanRequest>;

/** What a bill says, every amount in paise. `price` is a row's total (quantity × unit price). */
export const ReceiptScan = z.object({
    merchant: z.string().nullable(),
    /** As printed, YYYY-MM-DD, when the bill shows one. */
    date: z.string().nullable(),
    items: z.array(z.object({ name: z.string(), quantity: z.number(), price: z.number().int() })),
    subtotal: z.number().int(),
    /** Taxes and charges by name: CGST, SGST, Service Charge… */
    taxes: z.record(z.string(), z.number().int()),
    total: z.number().int(),
    /** ISO 4217 code of the amounts as printed. SplitIT records rupees, so anything else is shown as a warning. */
    currency: z.string(),
    category: z.string(),
    /** 0 to 1: how sure the reader is. Below about 0.5, ask the person to check. */
    confidence: z.number(),
    /** Anything that doesn't add up, said plainly. */
    notes: z.string().nullable(),
});
export type ReceiptScan = z.infer<typeof ReceiptScan>;

// ── Voice (POST /api/v1/voice/parse) ──

/** The most a spoken expense may be, as a data URL: about a minute of the app's AAC. */
export const VOICE_AUDIO_MAX_CHARS = 1_500_000;

/** A short recording of someone saying an expense, with the group it goes in. */
export const VoiceParseRequest = z.object({
    audio: z.string().max(VOICE_AUDIO_MAX_CHARS),
    groupName: z.string().trim().max(100).default(''),
    memberNames: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
    /** Who is speaking, as named in memberNames: "me" and "I" are them. */
    speakerName: z.string().trim().max(60).optional(),
});
export type VoiceParseRequest = z.infer<typeof VoiceParseRequest>;

/** A spoken expense as the website's voice entry reads it: rupees, not paise; names as in memberNames. */
export const ParsedVoice = z.object({
    amount: z.number(),
    title: z.string(),
    category: z.string().optional(),
    splitType: z.enum(['equal', 'custom']),
    members: z.array(z.object({ name: z.string(), amount: z.number().nullable().optional(), confidence: z.number() })),
    payer: z.string().nullable().optional(),
    warnings: z.array(z.string()).optional(),
    confidence: z.number(),
    rawTranscript: z.string(),
});
export type ParsedVoice = z.infer<typeof ParsedVoice>;
