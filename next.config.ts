import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['undici', 'pdfjs-dist', 'fontkit'],
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
