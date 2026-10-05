import { HPuzzleLoader } from "./HPuzzleLoader";

/**
 * Full-screen branded loader. Page stays visible underneath a blur scrim.
 *
 * It takes its colours from the active theme. Pass `blue` to pin it to the blue
 * palette instead — used on the login page, which is always blue.
 */
export function PageLoader({ blue = false }: { blue?: boolean }) {
  return (
    <div
      data-page-loader
      data-loader-blue={blue ? "" : undefined}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/45 backdrop-blur-md"
    >
      <HPuzzleLoader size={168} />
    </div>
  );
}
