'use client';

import { useEffect, useRef, type RefObject } from 'react';

let openDialogs = 0;
let previousOverflow = '';

/** What the keyboard was on before it moved to where it is now. */
let cameFrom: EventTarget | null = null;
if (typeof document !== 'undefined') {
    document.addEventListener('focusin', (event) => { cameFrom = event.relatedTarget; });
}

/**
 * Everything a dialog owes the keyboard and a screen reader: it takes the focus when it opens (to
 * `first`, or itself), keeps Tab inside, closes on Escape, and gives the focus back to what opened
 * it. It also stops the page behind from scrolling. The dialog needs `tabIndex={-1}` and
 * `data-focus-dialog`.
 */
export function useDialogFocus(open: boolean, onClose: () => void, first?: RefObject<HTMLElement | null>) {
    const ref = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);

    useEffect(() => { closeRef.current = onClose; }, [onClose]);

    useEffect(() => {
        if (!open) return;
        // A field with autoFocus already has the focus by now: give it back to what had it before.
        const focused = document.activeElement;
        const opener = focused && ref.current?.contains(focused) ? cameFrom : focused;
        const returnTarget = opener instanceof HTMLElement ? opener : null;
        if (openDialogs++ === 0) {
            previousOverflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
        }
        const frame = requestAnimationFrame(() => (first?.current ?? ref.current)?.focus({ preventScroll: true }));
        const handleKey = (event: KeyboardEvent) => {
            const dialogs = document.querySelectorAll('[data-focus-dialog]');
            if (dialogs[dialogs.length - 1] !== ref.current) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeRef.current();
            }
            if (event.key !== 'Tab' || !ref.current) return;
            const targets = Array.from(ref.current.querySelectorAll<HTMLElement>(
                'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]'
            )).filter((element) => element.getClientRects().length > 0);
            const first = targets[0];
            const last = targets[targets.length - 1];
            if (!first) { event.preventDefault(); return; }
            if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKey);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('keydown', handleKey);
            if (--openDialogs === 0) document.body.style.overflow = previousOverflow;
            if (returnTarget?.isConnected) returnTarget.focus();
        };
    }, [open, first]);

    return ref;
}
