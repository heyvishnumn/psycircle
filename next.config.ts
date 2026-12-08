import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // One address for everyone: www.psyhuddle.com sends visitors to psyhuddle.com (path and query kept),
  // so sign-ins, the installed app and shared links all live on the same site.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.psyhuddle.com" }],
        destination: "https://psyhuddle.com/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
