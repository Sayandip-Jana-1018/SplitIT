import { finishOf } from '@/lib/finishes';

/**
 * Puts a coin finish on this browser: `data-finish` on <html>, which the stylesheet and the glass
 * engine both read. It is remembered so the next page opens with it (the script in src/app/layout.tsx
 * puts it on before the first paint); the account's own choice, from /api/me, has the last word.
 */
const KEY = 'SplitX-finish';

export function wearFinish(id: string | null | undefined) {
    if (typeof document === 'undefined') return;
    const finish = finishOf(id).id;
    const classic = finish === 'classic';
    if (classic) document.documentElement.removeAttribute('data-finish');
    else document.documentElement.setAttribute('data-finish', finish);
    try {
        if (classic) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, finish);
    } catch {
        // Storage blocked: this page still wears it, and the next asks the account again.
    }
}
