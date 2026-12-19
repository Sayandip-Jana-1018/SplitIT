import type { ReactNode } from 'react';
import Link from 'next/link';
import { LEGAL_PAGES, LEGAL_UPDATED, type LegalPath } from '@/lib/legal';
import styles from './legal.module.css';

/** One of the public pages about SplitIT itself: a title, its cards, and the way to the others. */
export function LegalPage({ path, title, lead, dated, children }: {
    path: LegalPath;
    title: string;
    lead: ReactNode;
    /** Shows when the words last changed. */
    dated?: boolean;
    children: ReactNode;
}) {
    return (
        <article className={styles.page}>
            <header className={styles.head}>
                <h1 className={styles.title}>{title}</h1>
                <p className={styles.lead}>{lead}</p>
                {dated && <p className={styles.updated}>Last updated {LEGAL_UPDATED}</p>}
            </header>
            {children}
            <nav className={styles.others} aria-label="About SplitIT">
                {LEGAL_PAGES.map((page) => (
                    <Link key={page.href} href={page.href} aria-current={page.href === path ? 'page' : undefined}>{page.label}</Link>
                ))}
            </nav>
        </article>
    );
}

/** A glass card of short points under one heading. Frosted in CSS: these cards can be taller than the screen. */
export function LegalCard({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className={styles.card} data-glass="reg" data-glass-mode="css">
            <h2 className={styles.cardTitle}>{title}</h2>
            {children}
        </section>
    );
}

export function Point({ title, children }: { title?: string; children: ReactNode }) {
    return (
        <div className={styles.point}>
            {title && <h3 className={styles.pointTitle}>{title}</h3>}
            <p className={styles.text}>{children}</p>
        </div>
    );
}

/** The one thing to do on a page: write to us, open settings. */
export function LegalAction({ href, children }: { href: string; children: ReactNode }) {
    return href.startsWith('/')
        ? <Link href={href} className={styles.action} data-glass="accent">{children}</Link>
        : <a href={href} className={styles.action} data-glass="accent">{children}</a>;
}
