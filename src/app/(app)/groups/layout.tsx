import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: { default: 'Groups', template: '%s · SplitIT' } };

export default function Layout({ children }: { children: ReactNode }) {
    return children;
}
