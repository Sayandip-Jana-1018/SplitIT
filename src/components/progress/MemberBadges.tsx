'use client';

import { useState } from 'react';
import type { GroupBadges } from '@/lib/contract/v1';
import { BadgeMedal } from './BadgeMedal';
import styles from './progress.module.css';

/** The badges a member chose to show in their groups, small, under their name; a tap says their names. */
export function MemberBadges({ badges }: Readonly<{ badges: GroupBadges['people'][number]['badges'] }>) {
    const [named, setNamed] = useState(false);
    const names = badges.map((badge) => badge.name).join(', ');
    return (
        <button type="button" className={styles.member} aria-label={`Badges: ${names}`} aria-expanded={named} title={names} onClick={() => setNamed(!named)}>
            <span className={styles.memberMedals}>
                {badges.map((badge) => <BadgeMedal key={badge.id} id={badge.id} size={26} have={1} need={1} earned />)}
            </span>
            {named && <span className={styles.memberNames}>{names}</span>}
        </button>
    );
}
