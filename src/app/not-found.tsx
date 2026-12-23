import type { Metadata } from 'next';
import { AuthCard, PublicShell } from '@/components/auth/AuthKit';
import LostActions from '@/components/auth/LostActions';
import styles from '@/components/auth/auth.module.css';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
    return (
        <PublicShell>
            <AuthCard
                icon={<span className={styles.bigCode}>404</span>}
                title="This page wandered off"
                subtitle="The link may be broken, or the page has moved."
            >
                <LostActions />
            </AuthCard>
        </PublicShell>
    );
}
