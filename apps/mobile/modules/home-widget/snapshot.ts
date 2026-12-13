/** What the widget shows. Colours are `#RRGGBB`. */
export interface WidgetSnapshot {
    /** "You are owed", or what there is to say when there's no balance to show. */
    label: string;
    /** "₹1,240.00"; null when there is none to show. */
    amount: string | null;
    /** When it was last checked with the server: "13 Dec, 3:40 pm". */
    checked: string | null;
    /** Whether Add expense is offered. */
    add: boolean;
    accent: string;
    accent2: string;
    pool: string;
    ink: string;
}
