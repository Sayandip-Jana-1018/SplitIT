'use client';

import { useCallback } from 'react';
import { useToast } from '@/components/ui/Toast';
import { failureText } from '@/lib/networkErrors';
import { signOutAndForget } from '@/lib/signOut';

/** Signs out, or says that it couldn't: the session is still open then. */
export function useSignOut() {
    const { toast } = useToast();
    return useCallback(async () => {
        try {
            await signOutAndForget('/login');
        } catch (error) {
            toast(`You’re still signed in. ${failureText(error)}`, 'error');
        }
    }, [toast]);
}
