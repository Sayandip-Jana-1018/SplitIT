import type { ReactNode } from 'react';
import { PublicShell } from '@/components/auth/AuthKit';

/** Pages anyone can open, signed in or not: the phone app and Google's sign-in link to them. */
export default function LegalLayout({ children }: { children: ReactNode }) {
    return <PublicShell>{children}</PublicShell>;
}
