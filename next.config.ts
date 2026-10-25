import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['undici', 'pdfjs-dist', 'fontkit', '@napi-rs/canvas'],
  allowedDevOrigins: ['127.0.0.1'],
  // A second dev server in this folder needs its own build dir (Next locks .next/dev).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
