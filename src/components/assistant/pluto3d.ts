/**
 * Gives Pluto's flat Lottie ball a 3D look, by editing the animation data
 * before it is drawn — so the shading squashes, jumps and rolls with the ball
 * and costs nothing per frame (no SVG filters):
 *  - body: a lit sphere — indigo highlight top-left, falling to near-black,
 *    with a violet rim light on the far edge, plus a soft gloss spot;
 *  - eyes: a pink-white core with two wider, fainter strokes as the glow.
 */

type Shape = { ty: string; nm?: string; it?: Shape[]; [key: string]: unknown };
type Layer = { nm: string; cl?: string; shapes?: Shape[] };

const still = <T,>(k: T) => ({ a: 0, k });

/** offset, r, g, b — lit from the top-left; the last stops are the rim light. */
const BODY_STOPS = [
  0, 0.47, 0.5, 0.95,
  0.3, 0.17, 0.18, 0.46,
  0.62, 0.04, 0.045, 0.14,
  0.9, 0.02, 0.02, 0.07,
  1, 0.4, 0.22, 0.72,
];

const BODY_FILL: Shape = {
  ty: 'gf',
  nm: 'Sphere',
  t: 2, // radial
  s: still([-42, -58]),
  e: still([84, 82]),
  g: { p: BODY_STOPS.length / 4, k: still(BODY_STOPS) },
  o: still(100),
  h: still(0),
  a: still(0),
  r: 1,
  bm: 0,
};

const GLOSS: Shape = {
  ty: 'gr',
  nm: 'Gloss',
  it: [
    { ty: 'el', nm: 'Gloss path', d: 1, p: still([0, 0]), s: still([92, 40]) },
    { ty: 'fl', nm: 'Gloss fill', c: still([1, 1, 1]), o: still(20), r: 1, bm: 0 },
    { ty: 'tr', a: still([0, 0]), p: still([-40, -78]), s: still([100, 100]), r: still(-32), o: still(100), sk: still(0), sa: still(0) },
  ],
};

const EYE_CORE = [1, 0.93, 1];
const EYE_GLOW = [1, 0.3, 0.86];

function sculptBody(layer: Layer) {
  const group = layer.shapes?.find((s) => s.ty === 'gr');
  const fill = group?.it?.findIndex((s) => s.ty === 'fl') ?? -1;
  if (!group?.it || fill < 0) return;
  group.it[fill] = BODY_FILL;
  group.it.unshift(GLOSS); // first = drawn on top
}

function glowEyes(layer: Layer) {
  for (const group of layer.shapes ?? []) {
    const at = group.it?.findIndex((s) => s.ty === 'st') ?? -1;
    if (!group.it || at < 0) continue;
    const core = group.it[at];
    core.c = still(EYE_CORE);
    const halo = (w: number, o: number): Shape => ({ ...core, nm: 'Glow', c: still(EYE_GLOW), w: still(w), o: still(o) });
    group.it.splice(at + 1, 0, halo(32, 42), halo(48, 16)); // after the core = underneath it
  }
}

/** Edits the animation data in place, once. Also names the eyes' SVG group for the blink in pluto.css. */
export function sculptPluto(data: { layers: Layer[]; sculpted?: boolean }) {
  if (data.sculpted) return;
  data.sculpted = true;
  for (const layer of data.layers) {
    if (layer.nm === 'inner') sculptBody(layer);
    if (layer.nm === 'Shape Layer 1') {
      layer.cl = 'pluto-eyes';
      glowEyes(layer);
    }
  }
}
