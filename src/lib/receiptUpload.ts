/**
 * Uploads a receipt photo from the browser and returns what its expense should
 * record, or null when it couldn't be saved.
 *
 * The server signs a one-time upload URL for a new object in the signed-in
 * user's own folder, in the private bucket, and the photo is PUT straight to
 * storage with it. The browser needs no storage client, URL or key of its own,
 * so the same image works on Vercel, in Docker and on Kubernetes without
 * build-time settings. The returned reference opens nothing by itself: the
 * server turns it into a short-lived signed link for people who may see it.
 */

import { readyPhoto } from '@/lib/photo';

/** Saving the photo never holds an expense up for longer than this. */
const UPLOAD_TIMEOUT_MS = 20_000;

/**
 * The photo as it is stored (lib/photo.ts). The original goes up when it is
 * already smaller, or when the browser can't redraw it (then the server's size
 * limit still applies).
 */
async function shrinkForUpload(file: File): Promise<File> {
    const ready = await readyPhoto(file);
    return ready && ready.size < file.size ? ready : file;
}

export async function uploadReceipt(original: File, fetchImpl: typeof fetch = fetch): Promise<string | null> {
    try {
        const file = await shrinkForUpload(original);
        const signal = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);
        const signed = await fetchImpl('/api/receipts/upload-url', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ contentType: file.type, size: file.size }),
            signal,
        });
        if (!signed.ok) {
            console.error('Receipt upload was refused:', signed.status);
            return null;
        }
        const { data } = (await signed.json()) as { data: { uploadUrl: string; receiptUrl: string } };

        const upload = await fetchImpl(data.uploadUrl, {
            method: 'PUT',
            headers: {
                'content-type': file.type,
                // Every upload gets a new random name, so the object never changes.
                'cache-control': 'max-age=31536000',
                'x-upsert': 'false',
            },
            body: file,
            signal,
        });
        if (!upload.ok) {
            console.error('Receipt upload failed:', upload.status);
            return null;
        }
        return data.receiptUrl;
    } catch (err) {
        console.error('Failed to upload receipt:', err);
        return null;
    }
}
