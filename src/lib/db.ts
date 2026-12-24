import { PrismaClient } from '@prisma/client';

/**
 * How long a connection may take, and how long one query may go unanswered, in seconds. Without the
 * second, a request on a connection that went silent waited for ever; the browser and the phone give
 * up after 20 and 15 seconds. No query here comes near it. A limit in the address itself wins.
 */
const LIMITS = { connect_timeout: 10, socket_timeout: 10 };

export function withLimits(url: string): string {
    return Object.entries(LIMITS)
        .filter(([name]) => !url.includes(`${name}=`))
        .reduce((address, [name, seconds]) => `${address}${address.includes('?') ? '&' : '?'}${name}=${seconds}`, url);
}

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
};

// One client, and so one connection pool, per process. It lives on globalThis
// in every environment: in development so hot reloads reuse it, and in
// production because a server can evaluate this module more than once (a
// separate bundle, a separate module graph), and each evaluation would
// otherwise open a pool of its own.
export const prisma =
    globalForPrisma.prisma ??
    new PrismaClient({
        ...(process.env.DATABASE_URL ? { datasourceUrl: withLimits(process.env.DATABASE_URL) } : {}),
        log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    });

globalForPrisma.prisma = prisma;
