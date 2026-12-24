'use client';

import { useState, useEffect } from 'react';
import { wearFinish } from '@/lib/coinFinish';
import { webFetch } from '@/lib/webFetch';

interface CurrentUser {
    id: string;
    name: string | null;
    email: string;
    image: string | null;
    phone: string | null;
    upiId: string | null;
    createdAt: string;
    /** The finish your coins wear (src/lib/finishes.ts). */
    finish?: string;
}

// Module-level cache so the user is fetched only once per session
let cachedUser: CurrentUser | null = null;
let fetchPromise: Promise<CurrentUser | null> | null = null;

async function fetchUser(): Promise<CurrentUser | null> {
    try {
        const res = await webFetch('/api/me');
        if (!res.ok) {
            fetchPromise = null; // Allow retry on next mount
            return null;
        }
        const user: CurrentUser = await res.json();
        wearFinish(user.finish);
        return user;
    } catch {
        fetchPromise = null; // Allow retry on next mount
        return null;
    }
}

/**
 * Hook to get the current authenticated user.
 * Caches the result in-memory so it's only fetched once per page session.
 * `failed`: it couldn't be loaded, which is not the same as a profile with nothing in it.
 */
export function useCurrentUser() {
    const [user, setUser] = useState<CurrentUser | null>(cachedUser);
    const [loading, setLoading] = useState(!cachedUser);

    useEffect(() => {
        if (cachedUser) {
            const t = setTimeout(() => {
                setUser(cachedUser);
                setLoading(false);
            }, 0);
            return () => clearTimeout(t);
        }

        if (!fetchPromise) {
            fetchPromise = fetchUser();
        }

        void fetchPromise.then((u) => {
            cachedUser = u;
            setUser(u);
            setLoading(false);
        });
    }, []);

    const refresh = async () => {
        setLoading(true);
        cachedUser = null;
        fetchPromise = null;
        const u = await fetchUser();
        cachedUser = u;
        fetchPromise = null;
        setUser(u);
        setLoading(false);
    };

    return { user, loading, failed: !loading && user === null, refresh };
}
