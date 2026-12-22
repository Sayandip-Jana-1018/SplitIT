/** One line of a stack trace: which function, in which file, where. */
export interface Frame {
    function?: string;
    file: string;
    line: number;
    column: number;
}

const MOST_FRAMES = 50;

// "    at saveExpense (https://…/chunk.js:1:2345)" and "    at https://…/chunk.js:1:2345": Chrome, Edge, Node.
const V8 = /^\s*at (?:(?:async )?(.+?) \()?(?:async )?(.+?):(\d+):(\d+)\)?\s*$/;
// "saveExpense@https://…/chunk.js:1:2345": Safari (so every iPhone) and Firefox.
const WEBKIT = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

/** The frames of an error's stack, the failing one first. Lines that aren't frames, its message included, are left out. */
export function parseStack(stack: string | undefined): Frame[] {
    const frames: Frame[] = [];
    for (const text of (stack ?? '').split('\n')) {
        if (text.length > 1_000) continue;
        const match = V8.exec(text) ?? WEBKIT.exec(text);
        if (!match) continue;
        frames.push({
            ...(match[1] ? { function: match[1].slice(0, 120) } : {}),
            file: match[2],
            line: Number(match[3]),
            column: Number(match[4]),
        });
        if (frames.length === MOST_FRAMES) break;
    }
    return frames;
}
