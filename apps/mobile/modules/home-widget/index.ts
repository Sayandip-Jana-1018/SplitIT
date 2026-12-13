/**
 * The home-screen widget and the Quick Settings tile (Android). The native side is ./android
 * (BalanceWidget.kt draws, AddExpenseTile.kt opens a new expense); what the widget says is written
 * by the app (src/widget/snapshot.ts). Elsewhere (the web preview, iPhone, whose home-screen web
 * apps get no widgets) there is no module, and neither is offered.
 */
import { requireOptionalNativeModule } from 'expo';
import type { WidgetSnapshot } from './snapshot';

export interface WidgetStatus {
    /** How many are on the home screen. */
    placed: number;
    /** Whether the amount is hidden, here or with the widget's own eye. */
    hidden: boolean;
    /** Whether this phone lets the app ask to add the widget (most home screens since Android 8). */
    canPlace: boolean;
    /** Whether it lets the app ask to add the tile (Android 13 and up). */
    canAddTile: boolean;
}

interface HomeWidgetNative {
    save(snapshot: string): void;
    setHidden(hidden: boolean): void;
    status(): WidgetStatus;
    place(): boolean;
    addTile(): Promise<'added' | 'already' | 'no'>;
}

const native = requireOptionalNativeModule<HomeWidgetNative>('HomeWidget');

/** Whether this phone can have them at all (Android, in the installed app). */
export const widgetAvailable = native !== null;

export function widgetStatus(): WidgetStatus | null {
    return native?.status() ?? null;
}

/** Keeps what the widget shows, and draws it again if that changed. */
export function saveWidget(snapshot: WidgetSnapshot): void {
    native?.save(JSON.stringify(snapshot));
}

export function setWidgetHidden(hidden: boolean): void {
    native?.setHidden(hidden);
}

/** Opens Android's own "Add to home screen" sheet; false where the home screen has none. */
export function placeWidget(): boolean {
    return native?.place() ?? false;
}

/** Opens Android's own "Add tile" sheet, and says how it was answered. */
export function addTile(): Promise<'added' | 'already' | 'no'> {
    return native?.addTile() ?? Promise.resolve('no');
}
