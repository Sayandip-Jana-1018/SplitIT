import { createHash } from 'node:crypto';

/**
 * The id of a row a phone asked for, worked out from who asked and the key the phone made for it.
 * Asked again (its answer was lost on the way), the same row is found instead of a second one made,
 * and the table's own primary key refuses two at the same moment. The person is part of it, so
 * nobody can reach, or take, an id of someone else's.
 */
export function keyedId(userId: string, key: string): string {
    return `c${createHash('sha256').update(`${userId}:${key}`).digest('hex').slice(0, 31)}`;
}
