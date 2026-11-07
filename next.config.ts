import type { NextConfig } from "next";

/**
 * Security headers on every response (security audit 2026-11-07, M7).
 * - frame-ancestors / X-Frame-Options: the app cannot be embedded in another
 *   site (clickjacking on Approve / Run payroll buttons).
 * - HSTS: browsers only ever talk to the app over HTTPS once they have seen
 *   it once (ignored by browsers on plain-http localhost).
 * - nosniff: a file is never run as a different type than it was served as.
 * - Referrer-Policy: portal / reset tokens in a URL never leak to other sites.
 * - Permissions-Policy: camera and location only for this app (attendance
 *   punch + visitor photo); microphone, payment, USB etc. never.
 * The Content-Security-Policy is limited to frame-ancestors, base-uri,
 * object-src and form-action for now — a full script-src policy needs the
 * inline theme script hashed first and is a follow-up.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" }, // in-app PDF previews use same-origin iframes
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ['undici', 'pdfjs-dist', 'fontkit', '@napi-rs/canvas', '@vladmandic/human', '@tensorflow/tfjs-core', '@tensorflow/tfjs-converter', '@tensorflow/tfjs-backend-wasm', 'jpeg-js', 'pngjs'],
  allowedDevOrigins: ['127.0.0.1'],
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  // A second dev server in this folder needs its own build dir (Next locks .next/dev).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
