/**
 * runThemeTransition — performs a theme/mode swap inside a View Transition
 * so the new palette expands as a circle from the interaction point (the
 * theme-reveal effect). The reveal origin is passed through
 * --theme-transition-x/y on <html> and consumed by the ::view-transition-new
 * keyframes in globals.css.
 *
 * Browsers without document.startViewTransition fall back to the
 * .theme-transition colour fade — enabled ONLY in that branch so the two
 * effects never play at once.
 */
export function runThemeTransition(apply: () => void, x?: number, y?: number) {
  const doc = document as Document & {
    startViewTransition?: (update: () => void) => { finished: Promise<void> };
  };

  const root = document.documentElement;

  if (typeof doc.startViewTransition !== 'function') {
    // No View Transitions — soften the swap with the colour fade instead.
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 450);
    apply();
    return;
  }

  root.style.setProperty(
    '--theme-transition-x',
    x != null ? `${x}px` : '50vw'
  );
  root.style.setProperty(
    '--theme-transition-y',
    y != null ? `${y}px` : '45vh'
  );

  doc.startViewTransition(() => {
    apply();
  });
}
