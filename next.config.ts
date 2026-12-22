import type { NextConfig } from 'next';
import { shipServerMaps } from './scripts/lib/serverMaps.mjs';
import { CONTENT_SECURITY_POLICY, PERMISSIONS_POLICY } from './src/lib/security/contentSecurityPolicy';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Load these from node_modules once per process instead of bundling a copy
  // into each server entry point. Separate copies split the OpenTelemetry
  // context the request log relies on, and the Redis connection.
  serverExternalPackages: ['@opentelemetry/api', '@opentelemetry/sdk-trace-node', 'ioredis'],
  // Error reports (lib/errorReports) name the real file and line. Sentry reads the pages' source
  // maps from the site, where browsers fetch them only for their developer tools (the source is
  // public on GitHub anyway); the server reads its own, so they are sent along with its functions.
  productionBrowserSourceMaps: true,
  compiler: { runAfterProductionCompile: async ({ distDir }) => { await shipServerMaps(distDir); } },
  // Which version a page is, so an error in one left open since before a fix can be told apart.
  env: { NEXT_PUBLIC_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? '' },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: 'msbynsdxjjxegrmaefgl.supabase.co',
      },
    ],
  },
  async headers() {
    return [
      {
        // The browser checks the service worker for updates; never let a CDN
        // or the browser's HTTP cache answer that check with an old copy.
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // Production only: development runs over plain HTTP and its tooling
          // uses eval. The CSP is enforced, and still reports what it blocks
          // (lib/security/contentSecurityPolicy.ts, D-108). Vercel sends its own
          // HSTS; the cluster and its edge need this one.
          ...(process.env.NODE_ENV === 'production'
            ? [
              { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
              { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
            ]
            : []),
        ],
      },
    ];
  },
  turbopack: {},
};

export default nextConfig;
