/**
 * Sharing a trip's recap as the server's picture: drawn in your palette, kept in the phone's cache
 * for the app you send it to, and replaced by the next one.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { canSendPicture, sendPicture } from '../../modules/share-intent';
import { api } from '~/api';

/** In the installed Android app; elsewhere the recap goes as words. */
export const canShareRecapPicture = canSendPicture;

/** Throws when it can't be drawn or sent. `wanted` is asked once it's drawn: you may have left by then. */
export async function shareRecapPicture(groupId: string, of: Parameters<typeof api.recapPicture>[1], wanted: () => boolean): Promise<void> {
    const picture = await api.recapPicture(groupId, of);
    if (!wanted()) return;
    const folder = new Directory(Paths.cache, 'recap');
    if (folder.exists) folder.delete();
    folder.create({ intermediates: true });
    // A name of its own each time: a share sheet keeps showing the last picture it saw by a name.
    const file = new File(folder, `splitit-trip-recap-${Date.now()}.png`);
    file.create();
    await file.write(new Uint8Array(picture));
    if (!sendPicture(file.contentUri)) throw new Error('Nothing to share it from');
}
