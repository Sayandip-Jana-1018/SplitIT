'use client';

import { mutate } from 'swr';
import { emitRestrictedNetworkSignal, NetworkTaggedError, toNetworkTaggedError } from '@/lib/networkErrors';
import { webFetch } from '@/lib/webFetch';

/**
 * Shared SWR fetcher: tags failures so screens can render the right error copy.
 * An answer that isn't SplitIT's (a network's own page) is a failure too, never
 * an empty list: "no expenses yet" must not stand in for "couldn't be read".
 */
export async function fetcher<T = unknown>(url: string): Promise<T> {
    try {
        const response = await webFetch(url);
        if (!response.ok) throw toNetworkTaggedError({ response });
        return await response.json().catch(() => {
            throw new NetworkTaggedError('restricted');
        }) as T;
    } catch (error) {
        if (error instanceof NetworkTaggedError && error.variant === 'restricted') emitRestrictedNetworkSignal();
        throw error;
    }
}

const MONEY_KEY_PREFIXES = [
    '/api/groups',
    '/api/transactions',
    '/api/settlements',
    '/api/analytics',
    '/api/search',
    '/api/personal',
    '/api/recurring',
    '/api/habits',
];

/**
 * Revalidate every cached money-related query. Call after any write
 * (new expense, edit, delete, settlement) so balances never go stale.
 */
export function refreshMoneyData() {
    return mutate(
        (key) => typeof key === 'string' && MONEY_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)),
        undefined,
        { revalidate: true }
    );
}
