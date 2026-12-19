/**
 * A photo made ready to send or read, in the browser: the right way up, at most MAX_SIDE pixels
 * on its long side, as a JPEG of a few hundred KB. An iPhone's photo is 12 to 48 megapixels, which
 * takes minutes to upload on a restaurant's signal, is refused for its size, and is slow to read.
 */

/** A receipt stays legible at this size, and the reading models look at no more. */
const MAX_SIDE = 2048;

type Picture = { source: CanvasImageSource; width: number; height: number; close: () => void };

/** Through an <img>: it opens whatever this browser can show, HEIC on an iPhone included. */
async function openAsImage(file: Blob): Promise<Picture> {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
}

async function open(file: Blob): Promise<Picture> {
    try {
        // Turned as the camera was held: some browsers leave a photo on its side unless told.
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
        return openAsImage(file);
    }
}

/** The photo, ready; null when this browser can't open it. */
export async function readyPhoto(file: Blob, name = 'receipt.jpg'): Promise<File | null> {
    if (typeof document === 'undefined') return null;
    try {
        const picture = await open(file);
        try {
            const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(picture.width * scale);
            canvas.height = Math.round(picture.height * scale);
            const context = canvas.getContext('2d');
            if (!context) return null;
            // JPEG has no transparency: a see-through screenshot would otherwise turn black.
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(picture.source, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
            // iPhones hold canvases to a budget of memory: this one is given back at once.
            canvas.width = 0;
            canvas.height = 0;
            return blob ? new File([blob], name, { type: 'image/jpeg' }) : null;
        } finally {
            picture.close();
        }
    } catch {
        return null;
    }
}

/** A file as a data: URL. */
export function dataUrlOf(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Couldn’t read the image', { cause: reader.error }));
        reader.readAsDataURL(file);
    });
}
