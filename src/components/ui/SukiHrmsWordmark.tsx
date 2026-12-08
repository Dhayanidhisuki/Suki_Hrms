"use client";

import { useId } from "react";

/**
 * Suki HRMS wordmark, inline.
 *
 * The /branding/suki-hrms-*.svg files are one flat asset per theme, drawn for a
 * black plate — the "SUKI" word is painted white, so an <img> of them needs a
 * dark box behind it and can never follow the UI's colours. Inlining the same
 * artwork lets the mark take its accent from whichever theme is being applied
 * and the wordmark from the surface's own text colour, so it sits on a light or
 * dark dialog with no backdrop.
 */
export function SukiHrmsWordmark({
  accent,
  className = "",
  title = "Suki HRMS",
  variant = "full",
  gradient = false,
  style,
}: {
  /** Accent the mark and the HRMS letters are drawn in. Defaults to the live theme. */
  accent?: string;
  className?: string;
  title?: string;
  /** "mark" crops to the chevron glyph alone — for a collapsed rail or a favicon slot. */
  variant?: "full" | "mark";
  /**
   * Paint the mark from the theme's logo colours (--logo-grad-1/2/3), the ones the
   * loading logo uses: the left half of the H runs dark to bright, the right half
   * pale to bright, and the letters follow the light half. The pale end is near-white,
   * so use it on dark surfaces only.
   * Pass "light" for a light surface: the mark is drawn the same way, but the letters
   * run dark to bright instead, so they stay readable on white.
   */
  gradient?: boolean | "light";
  /** Inline style on the <svg> — e.g. to pin --logo-grad-* to a fixed palette regardless of theme. */
  style?: React.CSSProperties;
}) {
  // Gradient ids are per instance: with fixed ids, a second logo on the page
  // (e.g. the login page's mobile one) pointed at the defs of a copy hidden by
  // display:none and painted nothing.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradientId = `suki-hrms-accent-${uid}`;
  const brandLeft = `suki-hrms-brand-left-${uid}`;
  const brandRight = `suki-hrms-brand-right-${uid}`;
  const brandText = `suki-hrms-brand-text-${uid}`;
  const brandTextLight = `suki-hrms-brand-text-light-${uid}`;
  // Gradient mode: each half of the H mark gets its own left-to-right fall, and the
  // letters take the light half's fall, so they stay readable on a dark surface.
  const leftFill = gradient ? `url(#${brandLeft})` : `url(#${gradientId})`;
  const rightFill = gradient ? `url(#${brandRight})` : `url(#${gradientId})`;
  const textFill = gradient ? (gradient === "light" ? `url(#${brandTextLight})` : `url(#${brandText})`) : `url(#${gradientId})`;
  const from = accent ?? "var(--primary)";
  // Second stop keeps the original art's light-to-dark fall without a second colour token.
  const to = `color-mix(in srgb, ${accent ?? "var(--primary)"} 55%, #000)`;

  // The chevron glyph occupies x 0–434 of the full 1138-wide artwork.
  const viewBox = variant === "mark" ? "0 0 434 535" : "0 0 1138 535";

  return (
    <svg
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={style}
      role="img"
      aria-label={title}
    >
      <path d="M761.405 296.465L697 360.519V422L828.973 290.746L791.02 253H697V296.465H761.405Z" fill={textFill} />
      <path d="M856 414.565L785.557 344.506L754.936 374.96L794.758 414.565H856Z" fill={textFill} />
      <path d="M843 299.92V360.44L892.512 423L941.683 360.44V423H983V253L892.512 360.44L843 299.92Z" fill={textFill} />
      <path d="M508 357.526V253H568.767V294.517L508 357.526H548.207L607.147 294.517V253H667V316.986V422H607.147V380.971L667 316.986H628.621L568.767 380.971V422H508V357.526Z" fill={textFill} />
      <path d="M1128.94 275.169L1103.48 301.881C1084.03 284.4 1061.76 287.379 1060.88 300.261C1060.49 305.988 1065.25 310.356 1070.62 312.403C1081.04 316.379 1099.22 321.842 1112.73 328.586C1124.99 334.702 1133.03 343.139 1136.32 356.555C1140.26 372.646 1136.31 390.303 1126.42 403.595C1113.69 420.702 1097.56 420.92 1079.07 423L1046.46 378.211C1057.33 384.836 1066.3 386.653 1076.24 385.789C1084.96 385.031 1096.52 380.317 1094.53 371.8C1091.5 358.886 1057.82 352.978 1057.82 352.978C1057.82 352.978 1016.58 347.522 1016.58 301.881C1016.58 256.24 1084.54 232.899 1128.94 275.169Z" fill={textFill} />
      <path d="M1013 360.548V401.342H1043.72L1013 360.548Z" fill={textFill} />
      <path d="M293.868 535L434 362.257V0L217 267.5H293.868V535Z" fill={rightFill} />
      <path d="M140.132 0L0 172.743V535L217 267.5H140.132V0Z" fill={leftFill} />
      {variant === "full" && (
        <path d="M550.697 156.266C550.366 153.164 548.969 150.75 546.507 149.021C544.069 147.293 540.896 146.429 536.99 146.429C534.244 146.429 531.888 146.843 529.923 147.672C527.958 148.5 526.455 149.625 525.413 151.045C524.372 152.466 523.839 154.088 523.815 155.911C523.815 157.426 524.159 158.74 524.845 159.852C525.555 160.965 526.514 161.912 527.722 162.693C528.929 163.451 530.267 164.09 531.734 164.611C533.202 165.132 534.682 165.57 536.173 165.925L542.991 167.629C545.738 168.268 548.377 169.133 550.911 170.222C553.467 171.311 555.752 172.684 557.764 174.341C559.8 175.998 561.41 177.999 562.594 180.342C563.777 182.686 564.369 185.432 564.369 188.581C564.369 192.842 563.28 196.595 561.102 199.838C558.924 203.058 555.776 205.579 551.656 207.402C547.561 209.201 542.601 210.101 536.777 210.101C531.119 210.101 526.206 209.225 522.04 207.473C517.897 205.721 514.653 203.164 512.31 199.803C509.99 196.441 508.735 192.345 508.545 187.516H521.507C521.696 190.049 522.478 192.156 523.851 193.837C525.224 195.518 527.011 196.772 529.213 197.601C531.438 198.429 533.924 198.844 536.67 198.844C539.535 198.844 542.045 198.418 544.199 197.565C546.377 196.689 548.081 195.482 549.312 193.943C550.544 192.381 551.171 190.558 551.195 188.474C551.171 186.58 550.615 185.018 549.526 183.787C548.437 182.532 546.91 181.491 544.945 180.662C543.003 179.81 540.731 179.052 538.126 178.389L529.852 176.259C523.863 174.72 519.128 172.388 515.648 169.263C512.191 166.114 510.463 161.936 510.463 156.727C510.463 152.442 511.623 148.69 513.943 145.47C516.287 142.25 519.471 139.753 523.496 137.977C527.52 136.178 532.078 135.278 537.168 135.278C542.329 135.278 546.85 136.178 550.733 137.977C554.639 139.753 557.705 142.227 559.93 145.399C562.156 148.548 563.304 152.17 563.375 156.266H550.697ZM641.96 136.273H655.135V183.787C655.135 188.995 653.904 193.576 651.441 197.53C649.003 201.483 645.57 204.573 641.143 206.798C636.716 209 631.543 210.101 625.625 210.101C619.682 210.101 614.498 209 610.071 206.798C605.644 204.573 602.211 201.483 599.772 197.53C597.334 193.576 596.115 188.995 596.115 183.787V136.273H609.289V182.686C609.289 185.716 609.952 188.415 611.278 190.783C612.627 193.15 614.521 195.009 616.96 196.358C619.398 197.684 622.287 198.347 625.625 198.347C628.963 198.347 631.851 197.684 634.289 196.358C636.752 195.009 638.645 193.15 639.971 190.783C641.297 188.415 641.96 185.716 641.96 182.686V136.273ZM689.455 209V136.273H702.629V169.689H703.517L731.891 136.273H747.977L719.852 168.908L748.226 209H732.388L710.69 177.821L702.629 187.338V209H689.455ZM790.305 136.273V209H777.13V136.273H790.305Z" fill="currentColor" />
      )}
      <defs>
        {gradient ? (
          <>
            {/* Left half: theme's darkest colour to its bright colour at the join. */}
            <linearGradient id={brandLeft} x1="0" y1="0" x2="217" y2="0" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: "var(--logo-grad-1, #071c58)" }} />
              <stop offset="0.6" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-1, #071c58) 70%, var(--logo-grad-2, #208bf8))" }} />
              <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-1, #071c58) 35%, var(--logo-grad-2, #208bf8))" }} />
            </linearGradient>
            {/* Right half: pale at the join, through light, to the bright colour at the outer edge. */}
            <linearGradient id={brandRight} x1="217" y1="0" x2="434" y2="0" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: "var(--logo-grad-3, #bfecff)" }} />
              <stop offset="0.4" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-3, #bfecff) 60%, var(--logo-grad-2, #208bf8))" }} />
              <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-2, #208bf8) 80%, var(--logo-grad-3, #bfecff))" }} />
            </linearGradient>
            {/* HRMS letters: the light half's fall, stretched across the word. */}
            <linearGradient id={brandText} x1="508" y1="0" x2="1138" y2="0" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: "var(--logo-grad-3, #bfecff)" }} />
              <stop offset="0.5" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-3, #bfecff) 60%, var(--logo-grad-2, #208bf8))" }} />
              <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-2, #208bf8) 80%, var(--logo-grad-3, #bfecff))" }} />
            </linearGradient>
            {/* Light surface: the letters run dark to bright, like the left half of the mark. */}
            <linearGradient id={brandTextLight} x1="508" y1="0" x2="1138" y2="0" gradientUnits="userSpaceOnUse">
              <stop style={{ stopColor: "var(--logo-grad-1, #071c58)" }} />
              <stop offset="0.5" style={{ stopColor: "color-mix(in srgb, var(--logo-grad-1, #071c58) 45%, var(--logo-grad-2, #208bf8))" }} />
              <stop offset="1" style={{ stopColor: "var(--logo-grad-2, #208bf8)" }} />
            </linearGradient>
          </>
        ) : (
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="535" gradientUnits="userSpaceOnUse">
            <stop stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        )}
      </defs>
    </svg>
  );
}
