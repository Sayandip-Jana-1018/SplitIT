import { planSettlement } from '@/lib/settlementPlanner';
import { expenseSum, sinceSquareStart } from '@/lib/journey';
import { paidBy, paidByPerson, payersPhrase, type PayerPart } from '@/lib/payers';
import { isCompletedSettlementStatus } from '@/lib/settlementStatus';
import { compareCodeUnits } from '@/lib/splits';
import { formatCurrency } from '@/lib/utils';

export interface FinanceMember {
    id: string;
    name: string;
    image: string | null;
    upiId?: string | null;
    role?: string;
}

interface FinanceSplitSnapshot {
    userId: string;
    userName: string;
    amount: number;
}

export interface FinanceTransactionSnapshot {
    id: string;
    tripId: string;
    tripTitle: string;
    title: string;
    amount: number;
    splitType: string;
    payerId: string;
    payerName: string;
    /** Several payers' parts, adding up to the amount (src/lib/payers.ts); absent when payerId paid it all. */
    payers?: PayerPart[];
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
    splits: FinanceSplitSnapshot[];
}

export interface FinanceSettlementSnapshot {
    id: string;
    tripId: string;
    tripTitle: string;
    fromId: string;
    fromName: string;
    toId: string;
    toName: string;
    amount: number;
    status: string;
    method: string | null;
    note: string | null;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}

export interface SimplifiedTransfer {
    from: string;
    to: string;
    amount: number;
    fromName: string;
    toName: string;
    fromImage: string | null;
    toImage: string | null;
    toUpiId: string | null;
}

export interface BalanceHistoryEntry {
    id: string;
    eventType: 'expense' | 'settlement' | 'edit';
    sourceId: string;
    sourceLabel: string;
    createdAt: string;
    beforeBalance: number;
    delta: number;
    afterBalance: number;
    counterparties: string[];
    /** The sum behind the change, as one line: "Ravi paid ₹1,200 · your share ₹300". */
    sum: string;
    explanation: string;
    filterKey: 'all' | 'expenses' | 'settlements' | 'edits';
    beforeRouteSummary: string;
    afterRouteSummary: string;
}

interface BalanceHistoryCursor {
    beforeCreatedAt: string;
    beforeId: string;
}

export type BalanceHistoryFilterKey = BalanceHistoryEntry['filterKey'];
/** 'square': since your balance was last square (src/lib/journey.ts). */
export type BalanceHistoryDateRange = 'square' | 'all' | '7d' | '30d';

/** One point of the line on the Balance Journey's chart: your balance just after a change. */
interface BalanceSeriesPoint {
    id: string;
    at: string;
    eventType: BalanceHistoryEntry['eventType'];
    label: string;
    sum: string;
    delta: number;
    balance: number;
}

/** The chart's line for the chosen time, whatever the list's filter: where it starts, then each change. */
export interface BalanceSeries {
    /** Your balance just before the first point. */
    start: number;
    points: BalanceSeriesPoint[];
}

/** The most points a chart gets: the newest ones, beginning where the balance then stood. */
const SERIES_LIMIT = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

type BalanceDeltaMap = Record<string, number>;

/** The parts of an expense and a settlement that move money: enough to compute balances from database rows. */
type BalanceTransaction = Pick<FinanceTransactionSnapshot, 'payerId' | 'amount' | 'deletedAt' | 'payers'> & {
    splits: Pick<FinanceSplitSnapshot, 'userId' | 'amount'>[];
};
type BalanceSettlement = Pick<FinanceSettlementSnapshot, 'fromId' | 'toId' | 'amount' | 'status' | 'deletedAt'>;

type TimelineEvent = {
    id: string;
    sourceId: string;
    sourceLabel: string;
    eventType: 'expense' | 'settlement' | 'edit';
    filterKey: 'all' | 'expenses' | 'settlements' | 'edits';
    occurredAt: Date;
    deltaByUser: BalanceDeltaMap;
    counterparties: string[];
    sum: string;
    explanation: string;
};

type TransactionAuditDetails = {
    groupId?: string;
    tripId?: string;
    before?: FinanceTransactionSnapshot | null;
    after?: FinanceTransactionSnapshot | null;
};

function cloneBalances(balances: Record<string, number>) {
    return Object.fromEntries(Object.entries(balances).map(([userId, amount]) => [userId, amount]));
}

function createZeroBalances(memberIds: string[]) {
    return Object.fromEntries(memberIds.map((memberId) => [memberId, 0])) as Record<string, number>;
}

function applyDeltaMap(
    balances: Record<string, number>,
    deltaByUser: BalanceDeltaMap
) {
    for (const [userId, delta] of Object.entries(deltaByUser)) {
        balances[userId] = Math.round((balances[userId] || 0) + delta);
    }
}

function buildTransactionDeltaMap(snapshot: BalanceTransaction | null | undefined) {
    if (!snapshot) return {};

    const deltaByUser: BalanceDeltaMap = {};
    // Each payer gets back what they put in: the whole amount for one payer, their own part when several paid.
    for (const part of paidBy(snapshot)) {
        deltaByUser[part.userId] = (deltaByUser[part.userId] || 0) + part.amount;
    }

    for (const split of snapshot.splits) {
        deltaByUser[split.userId] = (deltaByUser[split.userId] || 0) - split.amount;
    }

    return deltaByUser;
}

function buildSettlementDeltaMap(snapshot: BalanceSettlement | null | undefined) {
    if (!snapshot || !isCompletedSettlementStatus(snapshot.status) || snapshot.deletedAt) {
        return {};
    }

    return {
        [snapshot.fromId]: snapshot.amount,
        [snapshot.toId]: -snapshot.amount,
    };
}

function diffDeltaMaps(before: BalanceDeltaMap, after: BalanceDeltaMap) {
    const userIds = new Set([...Object.keys(before), ...Object.keys(after)]);
    const diff: BalanceDeltaMap = {};

    for (const userId of userIds) {
        const delta = (after[userId] || 0) - (before[userId] || 0);
        if (Math.abs(delta) > 0) {
            diff[userId] = delta;
        }
    }

    return diff;
}

export function computeGroupBalances(params: {
    memberIds: string[];
    transactions: BalanceTransaction[];
    settlements: BalanceSettlement[];
}) {
    const balances = createZeroBalances(params.memberIds);

    for (const transaction of params.transactions) {
        if (transaction.deletedAt) continue;
        applyDeltaMap(balances, buildTransactionDeltaMap(transaction));
    }

    for (const settlement of params.settlements) {
        applyDeltaMap(balances, buildSettlementDeltaMap(settlement));
    }

    return balances;
}

/**
 * Who should pay whom to settle a group: the fewest payments, from the planner
 * in lib/settlementPlanner.ts, exact to the paisa.
 *
 * Every non-zero balance takes part, including the balance of someone who has
 * left the group: dropping it would make a real debt disappear from Settle Up.
 * `people` only supplies names, photos and UPI IDs. The accounts are sorted by
 * ID, so the same balances always give the same plan.
 */
export function simplifyGroupBalances(params: {
    balances: Record<string, number>;
    people: FinanceMember[];
}): SimplifiedTransfer[] {
    const personById = new Map(params.people.map((person) => [person.id, person]));
    const accounts = Object.keys(params.balances)
        .sort(compareCodeUnits)
        .map((id) => ({ id, amount: Math.round(params.balances[id] || 0) }))
        .filter((account) => account.amount !== 0);

    return planSettlement(accounts).transfers.map((transfer) => {
        const from = personById.get(transfer.from);
        const to = personById.get(transfer.to);
        return {
            from: transfer.from,
            to: transfer.to,
            amount: transfer.amount,
            fromName: from?.name || 'Former member',
            toName: to?.name || 'Former member',
            fromImage: from?.image || null,
            toImage: to?.image || null,
            toUpiId: to?.upiId || null,
        };
    });
}

export function summarizeUserRoute(
    transfers: SimplifiedTransfer[],
    userId: string
) {
    const outgoing = transfers
        .filter((transfer) => transfer.from === userId)
        .map((transfer) => `Pay ${transfer.toName} ${formatCurrency(transfer.amount)}`);
    const incoming = transfers
        .filter((transfer) => transfer.to === userId)
        .map((transfer) => `Receive ${formatCurrency(transfer.amount)} from ${transfer.fromName}`);

    if (outgoing.length === 0 && incoming.length === 0) {
        return 'All settled up';
    }

    const parts = [...outgoing, ...incoming];
    return parts.slice(0, 2).join(' • ');
}

export function buildBalanceHistory(params: {
    userId: string;
    members: FinanceMember[];
    transactions: FinanceTransactionSnapshot[];
    settlements: FinanceSettlementSnapshot[];
    auditLogs: {
        id: string;
        action: string;
        entityId: string;
        details: unknown;
        createdAt: Date;
    }[];
    limit: number;
    beforeCreatedAt?: string | null;
    beforeId?: string | null;
    filterKey?: BalanceHistoryFilterKey;
    dateRange?: BalanceHistoryDateRange;
}) {
    const currentBalances = computeGroupBalances({
        memberIds: params.members.map((member) => member.id),
        transactions: params.transactions.filter((transaction) => !transaction.deletedAt),
        settlements: params.settlements.filter((settlement) => !settlement.deletedAt),
    });

    const timeline = buildTimelineEvents(params);
    const runningBalances = createZeroBalances(params.members.map((member) => member.id));
    const changes: {
        event: TimelineEvent;
        balancesBefore: Record<string, number>;
        beforeBalance: number;
        afterBalance: number;
        id: string;
        createdAt: string;
        filterKey: BalanceHistoryFilterKey;
    }[] = [];
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let changeCountThisWeek = 0;

    for (const event of timeline) {
        if (Math.abs(event.deltaByUser[params.userId] || 0) < 1) {
            applyDeltaMap(runningBalances, event.deltaByUser);
            continue;
        }

        const balancesBefore = cloneBalances(runningBalances);
        const beforeBalance = runningBalances[params.userId] || 0;
        applyDeltaMap(runningBalances, event.deltaByUser);

        if (event.occurredAt.getTime() >= weekAgo) {
            changeCountThisWeek += 1;
        }

        changes.push({
            event,
            balancesBefore,
            beforeBalance,
            afterBalance: runningBalances[params.userId] || 0,
            id: event.id,
            createdAt: event.occurredAt.toISOString(),
            filterKey: event.filterKey,
        });
    }

    // The chosen time, oldest first: the chart's line, and the list before its filter and page.
    const firstInRange = rangeStartIndex(changes, params.dateRange || 'all');
    const series = params.beforeCreatedAt ? null : buildSeries(changes, firstInRange);
    const filteredChanges = changes
        .slice(firstInRange)
        .filter((change) => params.filterKey === undefined || params.filterKey === 'all' || change.filterKey === params.filterKey)
        .sort(compareBalanceHistoryEntriesDesc)
        .filter((change) => isBeforeHistoryCursor(change, params.beforeCreatedAt || null, params.beforeId || null));

    // Settle-up routes are planned only for the page being returned, not for
    // every change in the group's history.
    const limitedEntries = filteredChanges.slice(0, params.limit).map((change): BalanceHistoryEntry => {
        const { event } = change;
        const balancesAfter = cloneBalances(change.balancesBefore);
        applyDeltaMap(balancesAfter, event.deltaByUser);
        const beforeRouteSummary = summarizeUserRoute(
            simplifyGroupBalances({ balances: change.balancesBefore, people: params.members }),
            params.userId
        );
        const afterRouteSummary = summarizeUserRoute(
            simplifyGroupBalances({ balances: balancesAfter, people: params.members }),
            params.userId
        );

        return {
            id: event.id,
            eventType: event.eventType,
            sourceId: event.sourceId,
            sourceLabel: event.sourceLabel,
            createdAt: change.createdAt,
            beforeBalance: change.beforeBalance,
            delta: event.deltaByUser[params.userId] || 0,
            afterBalance: change.afterBalance,
            counterparties: event.counterparties,
            sum: event.sum,
            explanation: `${event.explanation} ${describeRouteChange(beforeRouteSummary, afterRouteSummary)}`.trim(),
            filterKey: event.filterKey,
            beforeRouteSummary,
            afterRouteSummary,
        };
    });
    const hasMore = filteredChanges.length > params.limit;
    const nextCursor = hasMore && limitedEntries.length > 0
        ? {
            beforeCreatedAt: limitedEntries[limitedEntries.length - 1].createdAt,
            beforeId: limitedEntries[limitedEntries.length - 1].id,
        } satisfies BalanceHistoryCursor
        : null;

    return {
        currentBalance: currentBalances[params.userId] || 0,
        changeCountThisWeek,
        currentRouteSummary: summarizeUserRoute(
            simplifyGroupBalances({ balances: cloneBalances(currentBalances), people: params.members }),
            params.userId
        ),
        entries: limitedEntries,
        hasMore,
        nextCursor,
        /** Only with the first page: later pages leave the chart as it is. */
        series,
    };
}

type RangeFields = { createdAt: string; beforeBalance: number; afterBalance: number };

/** Where the chosen time begins among the changes, oldest first. */
function rangeStartIndex(changes: readonly RangeFields[], dateRange: BalanceHistoryDateRange) {
    if (dateRange === 'all') return 0;
    if (dateRange === 'square') return sinceSquareStart(changes.map((change) => change.afterBalance));
    const since = Date.now() - (dateRange === '7d' ? 7 : 30) * DAY_MS;
    const first = changes.findIndex((change) => new Date(change.createdAt).getTime() >= since);
    return first === -1 ? changes.length : first;
}

function buildSeries(
    changes: readonly (RangeFields & { id: string; event: TimelineEvent })[],
    firstInRange: number
): BalanceSeries {
    const from = Math.max(firstInRange, changes.length - SERIES_LIMIT);
    const kept = changes.slice(from);
    return {
        // Nothing in the time: the line is where the balance has stood since.
        start: kept[0]?.beforeBalance ?? changes.at(-1)?.afterBalance ?? 0,
        points: kept.map((change) => ({
            id: change.id,
            at: change.createdAt,
            eventType: change.event.eventType,
            label: change.event.sourceLabel,
            sum: change.event.sum,
            delta: change.afterBalance - change.beforeBalance,
            balance: change.afterBalance,
        })),
    };
}

type HistoryOrderFields = Pick<BalanceHistoryEntry, 'id' | 'createdAt' | 'filterKey'>;

function compareBalanceHistoryEntriesDesc(a: HistoryOrderFields, b: HistoryOrderFields) {
    const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
}

function isBeforeHistoryCursor(
    entry: HistoryOrderFields,
    beforeCreatedAt: string | null,
    beforeId: string | null
) {
    if (!beforeCreatedAt) return true;

    const entryTime = new Date(entry.createdAt).getTime();
    const cursorTime = new Date(beforeCreatedAt).getTime();

    if (Number.isNaN(cursorTime)) {
        return true;
    }

    if (entryTime < cursorTime) return true;
    if (entryTime > cursorTime) return false;
    if (!beforeId) return false;

    return entry.id.localeCompare(beforeId) < 0;
}

function buildTimelineEvents(params: {
    userId: string;
    members: FinanceMember[];
    transactions: FinanceTransactionSnapshot[];
    settlements: FinanceSettlementSnapshot[];
    auditLogs: {
        id: string;
        action: string;
        entityId: string;
        details: unknown;
        createdAt: Date;
    }[];
}) {
    const memberNames = new Map(params.members.map((member) => [member.id, member.name]));
    const logsByEntity = new Map<string, {
        id: string;
        action: string;
        entityId: string;
        details: TransactionAuditDetails | null;
        createdAt: Date;
    }[]>();

    for (const log of params.auditLogs) {
        const details = parseTransactionAuditDetails(log.details);
        const logs = logsByEntity.get(log.entityId) || [];
        logs.push({ ...log, details });
        logsByEntity.set(log.entityId, logs);
    }

    const events: TimelineEvent[] = [];

    for (const transaction of params.transactions) {
        const entityLogs = (logsByEntity.get(transaction.id) || []).sort(
            (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
        );

        if (entityLogs.length === 0) {
            if (!transaction.deletedAt) {
                events.push(createTransactionCreateEvent(transaction, params.userId, memberNames));
            }
            continue;
        }

        const firstSnapshot =
            entityLogs[0]?.details?.before ||
            entityLogs[0]?.details?.after ||
            transaction;

        if (firstSnapshot) {
            events.push(createTransactionCreateEvent({
                ...firstSnapshot,
                createdAt: transaction.createdAt,
            }, params.userId, memberNames));
        }

        for (const log of entityLogs) {
            if (log.action === 'create') {
                continue;
            }

            const beforeSnapshot = log.details?.before || null;
            const afterSnapshot = log.details?.after || null;
            const deltaByUser = diffDeltaMaps(
                buildTransactionDeltaMap(beforeSnapshot),
                buildTransactionDeltaMap(afterSnapshot)
            );

            if (Object.keys(deltaByUser).length === 0) {
                continue;
            }

            const counterparties = collectTransactionCounterparties(
                beforeSnapshot || afterSnapshot,
                memberNames
            );
            const explanation = describeTransactionAuditEvent(log.action, beforeSnapshot, afterSnapshot, params.userId, memberNames);

            events.push({
                id: `transaction-log-${log.id}`,
                sourceId: log.entityId,
                sourceLabel: afterSnapshot?.title || beforeSnapshot?.title || 'Expense',
                eventType: 'edit',
                filterKey: 'edits',
                occurredAt: log.createdAt,
                deltaByUser,
                counterparties,
                sum: explanation,
                explanation,
            });
        }
    }

    for (const settlement of params.settlements) {
        if (!isCompletedSettlementStatus(settlement.status) || settlement.deletedAt) {
            continue;
        }

        events.push({
            id: `settlement-${settlement.id}`,
            sourceId: settlement.id,
            sourceLabel: `${settlement.fromName} paid ${settlement.toName}`,
            eventType: 'settlement',
            filterKey: 'settlements',
            occurredAt: settlement.updatedAt,
            deltaByUser: buildSettlementDeltaMap(settlement),
            counterparties: [settlement.fromName, settlement.toName].filter((name) => name !== 'Unknown'),
            sum: describeSettlementSum(settlement),
            explanation: describeSettlementEvent(settlement, params.userId),
        });
    }

    return events.sort((a, b) => {
        const timeDiff = a.occurredAt.getTime() - b.occurredAt.getTime();
        if (timeDiff !== 0) return timeDiff;
        return a.id.localeCompare(b.id);
    });
}

function createTransactionCreateEvent(
    snapshot: FinanceTransactionSnapshot,
    userId: string,
    memberNames: Map<string, string>
): TimelineEvent {
    return {
        id: `transaction-${snapshot.id}-create`,
        sourceId: snapshot.id,
        sourceLabel: snapshot.title,
        eventType: 'expense' as const,
        filterKey: 'expenses' as const,
        occurredAt: snapshot.createdAt,
        deltaByUser: buildTransactionDeltaMap(snapshot),
        counterparties: collectTransactionCounterparties(snapshot),
        sum: describeTransactionSum(snapshot, userId, memberNames),
        explanation: describeTransactionCreateEvent(snapshot),
    };
}

/** The sum behind an expense for one person: who paid what, and their share (src/lib/journey.ts). */
function describeTransactionSum(snapshot: FinanceTransactionSnapshot, userId: string, memberNames: Map<string, string>) {
    const firstName = (id: string) => {
        if (id === userId) return 'You';
        const name = memberNames.get(id) ?? (id === snapshot.payerId ? snapshot.payerName : '');
        return name.trim().split(/\s+/)[0] || 'Someone';
    };
    return expenseSum({
        total: snapshot.amount,
        paid: paidByPerson(snapshot, userId),
        share: snapshot.splits.filter((split) => split.userId === userId).reduce((sum, split) => sum + split.amount, 0),
        payers: payersPhrase(paidBy(snapshot), firstName),
    }, formatCurrency);
}

function collectTransactionCounterparties(
    snapshot: FinanceTransactionSnapshot | null | undefined,
    memberNames?: Map<string, string>
) {
    if (!snapshot) return [];

    const names = new Set<string>();
    for (const split of snapshot.splits) {
        const name = split.userName || memberNames?.get(split.userId) || 'Unknown';
        if (name !== snapshot.payerName) {
            names.add(name);
        }
    }
    if (snapshot.payerName) {
        names.add(snapshot.payerName);
    }
    return Array.from(names);
}

function describeTransactionCreateEvent(snapshot: FinanceTransactionSnapshot) {
    if (snapshot.splitType === 'custom') {
        return `${snapshot.payerName} added a custom split for ${snapshot.title}.`;
    }
    return `${snapshot.payerName} added ${snapshot.title}.`;
}

function describeTransactionAuditEvent(
    action: string,
    beforeSnapshot: FinanceTransactionSnapshot | null,
    afterSnapshot: FinanceTransactionSnapshot | null,
    userId: string,
    memberNames: Map<string, string>
) {
    if (action === 'delete' || !afterSnapshot) {
        return `The expense "${beforeSnapshot?.title || 'Expense'}" was deleted.`;
    }

    const beforeAmount = transactionUserImpact(beforeSnapshot, userId);
    const afterAmount = transactionUserImpact(afterSnapshot, userId);

    if ((beforeSnapshot?.amount || 0) !== (afterSnapshot?.amount || 0)) {
        return `"${afterSnapshot.title}" changed from ${formatCurrency(beforeSnapshot?.amount || 0)} to ${formatCurrency(afterSnapshot.amount)}. Your share moved from ${formatCurrency(Math.abs(beforeAmount))} to ${formatCurrency(Math.abs(afterAmount))}.`;
    }

    const beforeParticipants = participantNames(beforeSnapshot, memberNames);
    const afterParticipants = participantNames(afterSnapshot, memberNames);
    if (beforeParticipants !== afterParticipants) {
        return `"${afterSnapshot.title}" changed who was included in the split.`;
    }

    return `"${afterSnapshot.title}" was updated.`;
}

function describeSettlementEvent(
    settlement: FinanceSettlementSnapshot,
    userId: string
) {
    if (settlement.fromId === userId) {
        return `You paid ${formatCurrency(settlement.amount)} to ${settlement.toName} via ${settlement.method || 'settlement'}.`;
    }
    if (settlement.toId === userId) {
        return `${settlement.fromName} paid you ${formatCurrency(settlement.amount)} via ${settlement.method || 'settlement'}.`;
    }
    return `${settlement.fromName} settled ${formatCurrency(settlement.amount)} with ${settlement.toName}.`;
}

/** A payment as one line: "₹500 by UPI". */
function describeSettlementSum(settlement: FinanceSettlementSnapshot) {
    const method = settlement.method?.trim();
    if (!method) return formatCurrency(settlement.amount);
    return `${formatCurrency(settlement.amount)} by ${method.toLowerCase() === 'upi' ? 'UPI' : method.toLowerCase()}`;
}

function describeRouteChange(beforeRouteSummary: string, afterRouteSummary: string) {
    if (beforeRouteSummary === afterRouteSummary) {
        return '';
    }

    return `Route changed from "${beforeRouteSummary}" to "${afterRouteSummary}".`;
}

function transactionUserImpact(snapshot: FinanceTransactionSnapshot | null | undefined, userId: string) {
    if (!snapshot) return 0;
    const deltaByUser = buildTransactionDeltaMap(snapshot);
    return deltaByUser[userId] || 0;
}

function participantNames(
    snapshot: FinanceTransactionSnapshot | null | undefined,
    memberNames: Map<string, string>
) {
    if (!snapshot) return '';
    return snapshot.splits
        .map((split) => split.userName || memberNames.get(split.userId) || split.userId)
        .sort(compareCodeUnits)
        .join('|');
}

function parseTransactionAuditDetails(details: unknown): TransactionAuditDetails | null {
    if (!details || typeof details !== 'object' || Array.isArray(details)) {
        return null;
    }

    const record = details as Record<string, unknown>;
    return {
        groupId: typeof record.groupId === 'string' ? record.groupId : undefined,
        tripId: typeof record.tripId === 'string' ? record.tripId : undefined,
        before: normalizeTransactionSnapshot(record.before),
        after: normalizeTransactionSnapshot(record.after),
    };
}

function normalizeTransactionSnapshot(value: unknown): FinanceTransactionSnapshot | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }

    const record = value as Record<string, unknown>;
    const splits = Array.isArray(record.splits) ? record.splits : [];

    return {
        id: typeof record.id === 'string' ? record.id : '',
        tripId: typeof record.tripId === 'string' ? record.tripId : '',
        tripTitle: typeof record.tripTitle === 'string' ? record.tripTitle : 'Trip',
        title: typeof record.title === 'string' ? record.title : 'Expense',
        amount: typeof record.amount === 'number' ? record.amount : 0,
        splitType: typeof record.splitType === 'string' ? record.splitType : 'equal',
        payerId: typeof record.payerId === 'string' ? record.payerId : '',
        payerName: typeof record.payerName === 'string' ? record.payerName : 'Unknown',
        createdAt: toDate(record.createdAt),
        updatedAt: toDate(record.updatedAt),
        deletedAt: record.deletedAt ? toDate(record.deletedAt) : null,
        splits: splits
            .map((split) => {
                if (!split || typeof split !== 'object' || Array.isArray(split)) {
                    return null;
                }
                const splitRecord = split as Record<string, unknown>;
                return {
                    userId: typeof splitRecord.userId === 'string' ? splitRecord.userId : '',
                    userName: typeof splitRecord.userName === 'string' ? splitRecord.userName : 'Unknown',
                    amount: typeof splitRecord.amount === 'number' ? splitRecord.amount : 0,
                };
            })
            .filter((split): split is FinanceSplitSnapshot => Boolean(split?.userId)),
        // Saved before several payers existed, a snapshot has none: payerId paid it all, as then.
        ...(Array.isArray(record.payers)
            ? {
                  payers: record.payers
                      .map((part) => (part && typeof part === 'object' ? (part as Record<string, unknown>) : null))
                      .filter((part): part is Record<string, unknown> => Boolean(part && typeof part.userId === 'string' && typeof part.amount === 'number'))
                      .map((part) => ({ userId: part.userId as string, amount: part.amount as number })),
              }
            : {}),
    };
}

function toDate(value: unknown) {
    if (value instanceof Date) return value;
    if (typeof value === 'string' || typeof value === 'number') return new Date(value);
    return new Date();
}
