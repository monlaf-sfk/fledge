import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Profile images are resized in the browser; this covers the upload payload.
  experimental: {
    serverActions: { bodySizeLimit: "3mb" },
  },
  // PostHog through our own domain, so ad blockers do not drop analytics events.
  async rewrites() {
    return [
      { source: "/ingest/static/:path*", destination: "https://eu-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/:path*", destination: "https://eu.i.posthog.com/:path*" },
    ];
  },
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
