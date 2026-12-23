'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft, House } from 'lucide-react';
import Button from '@/components/ui/Button';
import styles from './auth.module.css';

/** The two ways on from a page that isn't there. */
export default function LostActions() {
    const router = useRouter();

    return (
        <div className={styles.actions}>
            <Button fullWidth size="lg" leftIcon={<House size={18} />} onClick={() => router.push('/dashboard')}>
                Go to Home
            </Button>
            <Button fullWidth variant="ghost" leftIcon={<ArrowLeft size={16} />} onClick={() => router.back()}>
                Go back
            </Button>
        </div>
    );
}
