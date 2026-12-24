'use client';

import { useEffect } from 'react';
import { useToast } from '@/components/ui/Toast';

/**
 * Stands in for a part of the page that loads by itself and couldn't be downloaded: the bell,
 * search, the assistant, the tour. The page does without it; before, one missing part replaced the
 * whole page with an error. One that is opened says why nothing shows.
 */
function MissingPart({ open = false, onOpenChange }: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
    const { toast } = useToast();
    useEffect(() => {
        if (!open) return;
        toast('That part of SplitIT didn’t load. Check your connection, then reload the page.', 'error');
        onOpenChange?.(false);
    }, [open, onOpenChange, toast]);
    return null;
}

/** `import('…').catch(goWithout)`, inside a `dynamic()`. */
export const goWithout = () => ({ default: MissingPart });
