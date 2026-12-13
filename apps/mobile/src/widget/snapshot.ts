/**
 * What the home-screen widget says, worked out here so its words are Home's and change with an
 * over-the-air update (modules/home-widget draws them). It only ever shows your own real balance:
 * signed out or in the demo it says how to get one, never made-up money.
 */
import type { WidgetSnapshot } from '../../modules/home-widget/snapshot';
import { balanceLabel, rupees } from '../ui/money';

export type WidgetSource =
    | { status: 'signed_out' }
    | { status: 'demo' }
    /** `checkedAt`: when your groups last came from the server, in milliseconds. */
    | { status: 'signed_in'; groups: number; net: number; checkedAt: number | null };

type Words = Pick<WidgetSnapshot, 'label' | 'amount' | 'checked' | 'add'>;
export type WidgetColours = Pick<WidgetSnapshot, 'accent' | 'accent2' | 'pool' | 'ink'>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "13 Dec, 3:40 pm": always the day too, since the widget may be read days later. */
export function checkedWords(at: number): string {
    const date = new Date(at);
    const hours = date.getHours();
    return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
}

export function widgetWords(source: WidgetSource): Words {
    if (source.status === 'signed_out') return { label: 'Sign in to see your balance', amount: null, checked: null, add: false };
    if (source.status === 'demo') return { label: 'Sign in to see your own balance', amount: null, checked: null, add: true };
    if (source.groups === 0) return { label: 'No groups yet', amount: null, checked: null, add: true };
    return { label: balanceLabel(source.net), amount: rupees(source.net), checked: source.checkedAt === null ? null : checkedWords(source.checkedAt), add: true };
}

/** `rgb(119,76,213)` as `#774CD5`, the one way of writing a colour Android reads. `#RRGGBB` stays as it is. */
export function hexColour(colour: string): string {
    const parts = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour);
    return parts ? `#${parts.slice(1).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}` : colour;
}

export function widgetSnapshot(source: WidgetSource, colours: WidgetColours): WidgetSnapshot {
    return {
        ...widgetWords(source),
        accent: hexColour(colours.accent),
        accent2: hexColour(colours.accent2),
        pool: hexColour(colours.pool),
        ink: hexColour(colours.ink),
    };
}
