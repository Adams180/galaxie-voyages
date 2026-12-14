import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() {
    return [
      { source:"/:lang(en|fr)/admin/:path*", headers:[
        { key:"X-Robots-Tag", value:"noindex, nofollow" },
        { key:"Referrer-Policy", value:"no-referrer" },
        { key:"X-Frame-Options", value:"DENY" },
      ] },
      { source:"/:lang(en|fr)/lost-found", headers:[
        { key:"Referrer-Policy", value:"no-referrer" },
        { key:"X-Frame-Options", value:"DENY" },
      ] },
    ];
  },
  images: {
    // Historic news images render directly. Only official Blob sources may use the optimizer.
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
  },
};

export default nextConfig;
