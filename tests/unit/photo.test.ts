import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataUrlOf, readyPhoto } from '@/lib/photo';

const drawn = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() };
const sizes: [number, number][] = [];
let context: typeof drawn | null = drawn;
let output: Blob | null = new Blob(['small'], { type: 'image/jpeg' });
const close = vi.fn();
const createImageBitmap = vi.fn();
const photo = new File(['a large photo'], 'IMG_0001.HEIC', { type: '' });

beforeEach(() => {
    context = drawn;
    output = new Blob(['small'], { type: 'image/jpeg' });
    sizes.length = 0;
    createImageBitmap.mockResolvedValue({ width: 3024, height: 4032, close });
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    vi.stubGlobal('document', { createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => context,
        toBlob(this: { width: number; height: number }, done: (blob: Blob | null) => void) { sizes.push([this.width, this.height]); done(output); },
    }) });
});

afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('readyPhoto', () => {
    it('makes a phone’s photo 2,048 pixels tall, the right way up, as a JPEG', async () => {
        const ready = await readyPhoto(photo);
        expect(createImageBitmap).toHaveBeenCalledWith(photo, { imageOrientation: 'from-image' });
        expect(sizes).toEqual([[1536, 2048]]);
        expect(ready).toMatchObject({ name: 'receipt.jpg', type: 'image/jpeg' });
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('never makes a small picture larger', async () => {
        createImageBitmap.mockResolvedValue({ width: 800, height: 600, close });
        await readyPhoto(photo);
        expect(sizes).toEqual([[800, 600]]);
    });

    describe('when the browser has no quick way to open it', () => {
        const decode = vi.fn();
        beforeEach(() => {
            createImageBitmap.mockRejectedValue(new Error('unsupported'));
            vi.stubGlobal('Image', class { src = ''; naturalWidth = 1000; naturalHeight = 500; decode = decode; });
            vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo');
            vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        });

        it('opens it as any picture on a page', async () => {
            decode.mockResolvedValue(undefined);
            expect(await readyPhoto(photo)).toBeInstanceOf(File);
            expect(sizes).toEqual([[1000, 500]]);
            expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
        });

        it('is null when that fails too', async () => {
            decode.mockRejectedValue(new Error('EncodingError'));
            expect(await readyPhoto(photo)).toBeNull();
            expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
        });
    });

    it('is null when it cannot be drawn or saved, or outside a browser', async () => {
        context = null;
        expect(await readyPhoto(photo)).toBeNull();
        context = drawn;
        output = null;
        expect(await readyPhoto(photo)).toBeNull();
        vi.stubGlobal('document', undefined);
        expect(await readyPhoto(photo)).toBeNull();
    });
});

describe('dataUrlOf', () => {
    it('reads a file, and says so when it cannot', async () => {
        let fails = false;
        vi.stubGlobal('FileReader', class {
            result = 'data:image/jpeg;base64,AAAA';
            error = null;
            onload?: () => void;
            onerror?: () => void;
            readAsDataURL() { queueMicrotask(() => (fails ? this.onerror : this.onload)?.()); }
        });
        expect(await dataUrlOf(photo)).toBe('data:image/jpeg;base64,AAAA');
        fails = true;
        await expect(dataUrlOf(photo)).rejects.toThrow('Couldn’t read the image');
    });
});
