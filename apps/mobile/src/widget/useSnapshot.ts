/** The widget as it should read now; null while the app is still finding out who you are and what you owe. */
import { useMemo } from 'react';
import { meshColours } from '@shared/static/look';
import type { WidgetSnapshot } from '../../modules/home-widget/snapshot';
import { useAuth } from '~/auth/AuthProvider';
import { totals } from '~/data/ledger';
import { useLedger } from '~/data/LedgerProvider';
import { useLook } from '~/theme/ThemeProvider';
import { widgetSnapshot } from './snapshot';

export function useWidgetSnapshot(): WidgetSnapshot | null {
    const { status } = useAuth();
    const { ledger, loaded, syncedAt } = useLedger();
    const { tokens, paletteId, restored } = useLook();
    const { accent, accent2, onAccent } = tokens;
    return useMemo(() => {
        // The look and the groups are read from storage first: until then they are nobody's.
        if (!restored || status === 'loading' || (status === 'signed_in' && !loaded)) return null;
        const source = status === 'signed_in' ? { status, groups: ledger.groups.length, net: totals(ledger).net, checkedAt: syncedAt } : { status };
        return widgetSnapshot(source, { accent, accent2, pool: meshColours(paletteId)[1], ink: onAccent });
    }, [status, ledger, loaded, syncedAt, restored, paletteId, accent, accent2, onAccent]);
}
