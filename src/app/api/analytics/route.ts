import { NextResponse } from 'next/server';
import { paidBy } from '@/lib/payers';
import { prisma } from '@/lib/db';
import { auth } from '@/lib/auth';
import { logger } from '@/lib/logger';
import { istMonthKey, istMonthStart } from '@/lib/indiaTime';
import { formatCurrency } from '@/lib/utils';

const CATEGORY_LABELS: Record<string, string> = {
    food: 'Food',
    transport: 'Transport',
    stay: 'Stay',
    shopping: 'Shopping',
    tickets: 'Tickets',
    entertainment: 'Entertainment',
    general: 'General',
    utilities: 'Utilities',
    bills: 'Bills',
    groceries: 'Groceries',
    fuel: 'Fuel',
    medical: 'Medical',
    health: 'Health',
    education: 'Education',
    other: 'Other',
};

/** `?groupId=personal`: what you spent alone (Phase 6 step 3), beside the groups. */
const PERSONAL_ID = 'personal';

/** Your personal expenses (src/lib/services/personal.ts) in the same shape as a group's analytics. */
async function personalAnalytics(userId: string, now: Date) {
    const rows = await prisma.personalExpense.findMany({
        where: { userId, date: { gte: istMonthStart(now, -5) } },
        select: { amount: true, category: true, date: true },
    });
    const currentMonth = istMonthKey(now);
    const lastMonth = istMonthKey(istMonthStart(now, -1));
    const monthlyMap = new Map<string, number>();
    const categoryMap = new Map<string, number>();
    const lastMonthCategoryMap = new Map<string, number>();
    let total = 0;
    let count = 0;
    for (const row of rows) {
        const key = istMonthKey(row.date);
        monthlyMap.set(key, (monthlyMap.get(key) || 0) + row.amount);
        if (key === currentMonth) {
            categoryMap.set(row.category, (categoryMap.get(row.category) || 0) + row.amount);
            total += row.amount;
            count += 1;
        }
        if (key === lastMonth) lastMonthCategoryMap.set(row.category, (lastMonthCategoryMap.get(row.category) || 0) + row.amount);
    }
    const monthlyTrend = [];
    for (let i = 5; i >= 0; i -= 1) {
        const key = istMonthKey(istMonthStart(now, -i));
        monthlyTrend.push({ month: key, total: monthlyMap.get(key) || 0 });
    }
    const categoryBreakdown = Array.from(categoryMap.entries())
        .map(([category, amount]) => ({ category, label: CATEGORY_LABELS[category] || category, amount, percentage: total > 0 ? Math.round((amount / total) * 100) : 0 }))
        .sort((a, b) => b.amount - a.amount);

    const insights: { type: string; message: string; severity: 'info' | 'warning' | 'success' }[] = [];
    const previous = monthlyTrend[monthlyTrend.length - 2]?.total || 0;
    if (previous > 0) {
        const change = Math.round(((total - previous) / previous) * 100);
        if (change >= 15) insights.push({ type: 'monthly-up', message: `You’ve spent ${change}% more on yourself than last month.`, severity: 'info' });
        else if (change <= -15) insights.push({ type: 'monthly-down', message: `You’ve spent ${Math.abs(change)}% less on yourself than last month.`, severity: 'success' });
    }
    if (categoryBreakdown.length > 0) {
        const top = categoryBreakdown[0];
        const before = lastMonthCategoryMap.get(top.category) || 0;
        const change = before > 0 ? Math.round(((top.amount - before) / before) * 100) : 0;
        insights.push({
            type: 'top-category',
            message: `${top.label} is ${top.percentage}% of what you spent alone this month${before > 0 && Math.abs(change) >= 10 ? `, ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% from last month` : ''}.`,
            severity: change > 20 ? 'warning' : 'info',
        });
    }
    return {
        monthlyTrend,
        categoryBreakdown,
        memberSpending: [],
        insights,
        currentMonth,
        totalThisMonth: total,
        transactionCount: count,
        memberCount: 1,
        groupName: 'Personal',
        groupEmoji: '👤',
    };
}

export async function GET(req: Request) {
    try {
        const session = await auth();
        if (!session?.user?.email) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const requestedGroupId = searchParams.get('groupId');

        const user = await prisma.user.findUnique({ where: { email: session.user.email } });
        if (!user) {
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const availableGroups = await prisma.group.findMany({
            where: {
                deletedAt: null,
                OR: [
                    { ownerId: user.id },
                    { members: { some: { userId: user.id } } },
                ],
            },
            include: {
                owner: { select: { id: true, name: true, image: true } },
                members: {
                    include: { user: { select: { id: true, name: true, image: true } } },
                },
                trips: {
                    select: {
                        id: true,
                        transactions: {
                            where: { deletedAt: null },
                            select: { amount: true },
                        },
                    },
                },
            },
            orderBy: { updatedAt: 'desc' },
        });

        const groupOptions = availableGroups.map((group) => ({
            id: group.id,
            name: group.name,
            emoji: group.emoji,
            memberCount: new Set([group.ownerId, ...group.members.map((member) => member.userId)]).size,
            totalSpent: group.trips.reduce(
                (sum, trip) => sum + trip.transactions.reduce((tripSum, transaction) => tripSum + transaction.amount, 0),
                0
            ),
        }));

        // Personal is offered beside the groups once there is something in it.
        const personalCount = await prisma.personalExpense.count({ where: { userId: user.id } });
        if (requestedGroupId === PERSONAL_ID || (groupOptions.length === 0 && personalCount > 0)) {
            return NextResponse.json({ groups: groupOptions, personalCount, selectedGroupId: PERSONAL_ID, data: await personalAnalytics(user.id, new Date()) });
        }

        if (groupOptions.length === 0) {
            return NextResponse.json({
                groups: [],
                personalCount,
                selectedGroupId: null,
                data: {
                    monthlyTrend: [],
                    categoryBreakdown: [],
                    memberSpending: [],
                    insights: [],
                    currentMonth: istMonthKey(new Date()),
                    totalThisMonth: 0,
                    transactionCount: 0,
                    memberCount: 0,
                    groupName: null,
                    groupEmoji: null,
                },
            });
        }

        const selectedGroup =
            (requestedGroupId && availableGroups.find((group) => group.id === requestedGroupId)) ||
            availableGroups[0];

        if (!selectedGroup) {
            return NextResponse.json({ error: 'Group not found' }, { status: 404 });
        }

        const tripIds = selectedGroup.trips.map((trip) => trip.id);
        // Months as India counts them (lib/indiaTime.ts): the chart's six months,
        // this month's settlements, and every total below start at midnight IST.
        const now = new Date();
        const chartStart = istMonthStart(now, -5);

        const [transactions, currentMonthSettlements] = await Promise.all([
            prisma.transaction.findMany({
                where: {
                    tripId: { in: tripIds },
                    deletedAt: null,
                    date: { gte: chartStart },
                },
                include: {
                    splits: true,
                    payer: { select: { id: true, name: true, image: true } },
                    payers: { select: { userId: true, amount: true } },
                },
                orderBy: { date: 'asc' },
            }),
            prisma.settlement.findMany({
                where: {
                    tripId: { in: tripIds },
                    status: { in: ['completed', 'confirmed'] },
                    deletedAt: null,
                    createdAt: { gte: istMonthStart(now) },
                },
                select: { amount: true },
            }),
        ]);

        const currentMonth = istMonthKey(now);
        const lastMonth = istMonthKey(istMonthStart(now, -1));

        const monthlyMap = new Map<string, number>();
        const categoryMap = new Map<string, number>();
        const lastMonthCategoryMap = new Map<string, number>();
        const memberSpendMap = new Map<string, { name: string; image: string | null; amount: number }>();
        let currentMonthTotal = 0;

        memberSpendMap.set(selectedGroup.owner.id, {
            name: selectedGroup.owner.name || 'Unknown',
            image: selectedGroup.owner.image || null,
            amount: 0,
        });
        for (const member of selectedGroup.members) {
            memberSpendMap.set(member.user.id, {
                name: member.user.name || 'Unknown',
                image: member.user.image || null,
                amount: 0,
            });
        }

        for (const transaction of transactions) {
            const key = istMonthKey(new Date(transaction.date));
            monthlyMap.set(key, (monthlyMap.get(key) || 0) + transaction.amount);

            // Each payer's own part: the whole amount for one payer (Phase 6 step 2).
            for (const part of paidBy(transaction)) {
                if (!memberSpendMap.has(part.userId)) {
                    const main = part.userId === transaction.payerId;
                    memberSpendMap.set(part.userId, {
                        name: main ? transaction.payer.name || 'Unknown' : 'Former member',
                        image: main ? transaction.payer.image || null : null,
                        amount: 0,
                    });
                }
                memberSpendMap.get(part.userId)!.amount += part.amount;
            }

            if (key === currentMonth) {
                const category = transaction.category || 'general';
                categoryMap.set(category, (categoryMap.get(category) || 0) + transaction.amount);
                currentMonthTotal += transaction.amount;
            }

            if (key === lastMonth) {
                const category = transaction.category || 'general';
                lastMonthCategoryMap.set(category, (lastMonthCategoryMap.get(category) || 0) + transaction.amount);
            }
        }

        const monthlyTrend = [];
        for (let i = 5; i >= 0; i -= 1) {
            const key = istMonthKey(istMonthStart(now, -i));
            monthlyTrend.push({ month: key, total: monthlyMap.get(key) || 0 });
        }

        const categoryBreakdown = Array.from(categoryMap.entries())
            .map(([category, amount]) => ({
                category,
                label: CATEGORY_LABELS[category] || category,
                amount,
                percentage: currentMonthTotal > 0 ? Math.round((amount / currentMonthTotal) * 100) : 0,
            }))
            .sort((a, b) => b.amount - a.amount);

        const memberSpending = Array.from(memberSpendMap.values())
            .filter((member) => member.amount > 0)
            .sort((a, b) => b.amount - a.amount);

        const insights: { type: string; message: string; severity: 'info' | 'warning' | 'success' }[] = [];

        const thisMonthTotal = monthlyTrend[monthlyTrend.length - 1]?.total || 0;
        const previousMonthTotal = monthlyTrend[monthlyTrend.length - 2]?.total || 0;
        if (previousMonthTotal > 0) {
            const change = Math.round(((thisMonthTotal - previousMonthTotal) / previousMonthTotal) * 100);
            if (change >= 15) {
                insights.push({
                    type: 'monthly-up',
                    message: `${selectedGroup.name} is up ${change}% versus last month.`,
                    severity: 'info',
                });
            } else if (change <= -15) {
                insights.push({
                    type: 'monthly-down',
                    message: `${selectedGroup.name} is down ${Math.abs(change)}% versus last month.`,
                    severity: 'success',
                });
            }
        }

        if (categoryBreakdown.length > 0) {
            const topCategory = categoryBreakdown[0];
            const lastMonthAmount = lastMonthCategoryMap.get(topCategory.category) || 0;
            if (lastMonthAmount > 0) {
                const categoryChange = Math.round(((topCategory.amount - lastMonthAmount) / lastMonthAmount) * 100);
                insights.push({
                    type: 'top-category',
                    message: `${topCategory.label} leads this month at ${topCategory.percentage}% of group spend${Math.abs(categoryChange) >= 10 ? `, ${categoryChange > 0 ? 'up' : 'down'} ${Math.abs(categoryChange)}% from last month` : ''}.`,
                    severity: categoryChange > 20 ? 'warning' : 'info',
                });
            } else {
                insights.push({
                    type: 'top-category',
                    message: `${topCategory.label} leads this month at ${topCategory.percentage}% of group spend.`,
                    severity: 'info',
                });
            }
        }

        if (memberSpending.length > 0) {
            const topPayer = memberSpending[0];
            insights.push({
                type: 'top-payer',
                message: `${topPayer.name} has paid the most so far with ${formatCurrency(topPayer.amount)}.`,
                severity: 'success',
            });
        }

        const settlementTotal = currentMonthSettlements.reduce((sum, settlement) => sum + settlement.amount, 0);
        if (settlementTotal > 0) {
            insights.push({
                type: 'settlements',
                message: `${formatCurrency(settlementTotal)} settled inside ${selectedGroup.name} this month.`,
                severity: 'info',
            });
        }

        return NextResponse.json({
            groups: groupOptions,
            personalCount,
            selectedGroupId: selectedGroup.id,
            data: {
                monthlyTrend,
                categoryBreakdown,
                memberSpending,
                insights,
                currentMonth,
                totalThisMonth: currentMonthTotal,
                transactionCount: transactions.filter((transaction) => istMonthKey(new Date(transaction.date)) === currentMonth).length,
                memberCount: new Set([selectedGroup.ownerId, ...selectedGroup.members.map((member) => member.userId)]).size,
                groupName: selectedGroup.name,
                groupEmoji: selectedGroup.emoji,
            },
        });
    } catch (error) {
        logger.error('Analytics GET error', { err: error });
        return NextResponse.json({ error: 'Failed to compute analytics' }, { status: 500 });
    }
}

