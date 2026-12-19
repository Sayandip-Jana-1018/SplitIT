/**
 * The website's two ways to read a bill, for the scan page: the server's AI (POST /api/receipt-scan)
 * and this browser's own reader (Tesseract), which needs no server and takes over when the AI can't.
 */
import type { ReceiptScan } from '@/lib/contract/v1';
import { receiptRows } from '@/lib/receiptRows';
import { parseTransactionText, type ParsedTransaction } from '@/lib/transactionParser';

/** The server answers within 25 s; the rest is the photo's journey on a slow signal. */
const AI_TIMEOUT_MS = 40_000;

export type AiReading =
    | { ok: true; scan: ReceiptScan }
    /** `because` starts the sentence "…, so your phone read this one." */
    | { ok: false; because: string; error: string };

const BECAUSE: Record<string, string> = {
    busy: 'The AI is busy right now',
    timeout: 'The AI is slow right now',
    ai_limit: 'Today’s AI scans are used up',
    ai_unavailable: 'The AI isn’t available right now',
    unreadable: 'The AI found no total',
};

export async function readWithAi(image: string, signal?: AbortSignal): Promise<AiReading> {
    // One controller by hand: AbortSignal.any is missing on iPhones before iOS 17.4.
    const stop = new AbortController();
    let late = false;
    const timer = setTimeout(() => {
        late = true;
        stop.abort();
    }, AI_TIMEOUT_MS);
    const letGo = () => stop.abort();
    signal?.addEventListener('abort', letGo);
    try {
        const res = await fetch('/api/receipt-scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image }),
            signal: stop.signal,
        });
        const payload = (await res.json().catch(() => null)) as (ReceiptScan & { error?: string; code?: string }) | null;
        if (res.ok && payload && typeof payload.total === 'number') return { ok: true, scan: payload };
        return {
            ok: false,
            because: BECAUSE[payload?.code ?? ''] ?? 'The AI scan didn’t work this time',
            error: payload?.error || 'The AI scan didn’t work this time. Try again in a moment.',
        };
    } catch {
        return late
            ? { ok: false, because: BECAUSE.timeout, error: 'The scan took too long. Check your connection and try again.' }
            : { ok: false, because: 'Couldn’t reach the AI', error: 'Couldn’t reach SplitIT. Check your connection and try again.' };
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', letGo);
    }
}

/**
 * On-device reading loads its worker, engine and English model from this site
 * (scripts/tesseract-assets.mjs copies them in at build), not from a CDN. The
 * worker starts straight from its file, not through a blob: wrapper.
 */
const TESSERACT_FILES = {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/core',
    langPath: '/tesseract/lang',
    workerBlobURL: false,
};

/** What this browser reads in the photo, or null when it finds no text. `onProgress` gets 0 to 100. */
export async function readOnDevice(photo: Blob, onProgress: (percent: number) => void): Promise<ParsedTransaction | null> {
    const Tesseract = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng', undefined, {
        ...TESSERACT_FILES,
        logger: (message: { status: string; progress: number }) => {
            if (message.status === 'recognizing text') onProgress(Math.round(message.progress * 100));
        },
    });
    try {
        // With the lines' boxes: a bill's columns come back as separate blocks, and are put
        // back into printed rows so a label and its amount share a line (lib/receiptRows.ts).
        const { data } = await worker.recognize(photo, {}, { text: true, blocks: true });
        const lines = (data.blocks ?? []).flatMap((block) =>
            block.paragraphs.flatMap((paragraph) => paragraph.lines.map((line) => ({ text: line.text, left: line.bbox.x0, top: line.bbox.y0, right: line.bbox.x1, bottom: line.bbox.y1 }))),
        );
        const text = lines.length > 0 ? receiptRows(lines) : data.text;
        return text.trim() ? parseTransactionText(text, { fromPhoto: true }) : null;
    } finally {
        void worker.terminate();
    }
}
