/**
 * Keeps the home-screen widget in step with the app: your balance, when it was checked, and your
 * colours, whenever one of them changes. Signing out clears it at once. There is nothing to see here.
 */
import { useEffect } from 'react';
import { saveWidget, widgetAvailable } from '../../modules/home-widget';
import { reportError } from '~/monitoring';
import { useWidgetSnapshot } from './useSnapshot';

export function WidgetFeed() {
    return widgetAvailable ? <Feed /> : null;
}

function Feed() {
    const snapshot = useWidgetSnapshot();
    useEffect(() => {
        if (!snapshot) return;
        try {
            saveWidget(snapshot);
        } catch (error) {
            // A full phone can't keep it. The widget stays as it was, and the app goes on.
            reportError(error);
        }
    }, [snapshot]);
    return null;
}
