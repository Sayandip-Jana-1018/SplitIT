import { redirect } from 'next/navigation';
import { joinPath } from '@/lib/joinLink';

/**
 * /invite/[code] → redirect to /join/[code]
 * This page was a duplicate of /join/[code]. We now redirect to keep a single join flow.
 */
export default async function InviteRedirectPage({
    params,
    searchParams,
}: {
    params: Promise<{ code: string }>;
    searchParams: Promise<{ by?: string | string[] }>;
}) {
    const { code } = await params;
    const { by } = await searchParams;
    redirect(joinPath(code, typeof by === 'string' ? by : null));
}
