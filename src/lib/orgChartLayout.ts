/**
 * Layout of the downloadable reporting-structure image (orgChartImage.ts).
 *
 * The on-screen chart puts every sibling side by side, which is fine to pan
 * but made the image a strip — 53 people came out 25,064 × 1,152 px, so any
 * viewer shrank it until no text could be read. Here the picture is kept to a
 * readable width instead:
 *   - people without reports are stacked in columns under their manager;
 *   - managers' teams sit side by side and wrap to a new row once the row is
 *     full, each row joined to the parent by one trunk line.
 * Pure geometry: no DOM, so it is unit-tested.
 */

export interface OrgLayoutNode {
  id: number;
  directReports: OrgLayoutNode[];
}

export interface OrgCard<N> {
  node: N;
  x: number;
  y: number;
  /** People under this person at every level, whether or not they are drawn. */
  teamSize: number;
}

/** A run of straight segments through these points. */
export type OrgLine = { x: number; y: number }[];

export interface OrgLayout<N> {
  cards: OrgCard<N>[];
  lines: OrgLine[];
  width: number;
  height: number;
  levels: number;
}

export const CARD_W = 272;
export const CARD_H = 104;
/** Widest row of teams; narrower widths are tried too and the best fit kept. */
export const MAX_ROW_W = 4400;
const ROW_WIDTHS = [1200, 1600, 2000, 2400, 2800, 3200, 3600, 4000, MAX_ROW_W];
/** The shape aimed for — a landscape page or screen. */
const ASPECT = 1.5;

const GAP_X = 28;
const GAP_Y = 22;
/** Parent card bottom → children. */
const DROP = 52;
/** Room left of a column of stacked people for its trunk line. */
const INDENT = 26;
/** Rows in one column of stacked people before another column starts. */
const STACK_ROWS = 6;
const MAX_STACK_COLS = 8;

interface Block<N> {
  w: number;
  h: number;
  /** Where the line from above meets this block (top edge). */
  anchorX: number;
  cards: OrgCard<N>[];
  lines: OrgLine[];
  levels: number;
}

function shiftInto<N>(from: Block<N>, dx: number, dy: number, cards: OrgCard<N>[], lines: OrgLine[]): void {
  for (const c of from.cards) cards.push({ ...c, x: c.x + dx, y: c.y + dy });
  for (const l of from.lines) lines.push(l.map((p) => ({ x: p.x + dx, y: p.y + dy })));
}

/** People without reports, in columns: a trunk left of each column, a tick to each card. */
function stackBlock<N extends OrgLayoutNode>(people: N[], joined: boolean): Block<N> {
  const cols = Math.min(MAX_STACK_COLS, Math.max(1, Math.ceil(people.length / STACK_ROWS)));
  const rows = Math.ceil(people.length / cols);
  const indent = joined ? INDENT : 0;
  const colW = indent + CARD_W;
  const cards: OrgCard<N>[] = [];
  const lines: OrgLine[] = [];
  for (let c = 0; c < cols; c++) {
    const inCol = people.slice(c * rows, (c + 1) * rows);
    const left = c * (colW + GAP_X);
    inCol.forEach((node, r) => cards.push({ node, x: left + indent, y: r * (CARD_H + GAP_Y), teamSize: 0 }));
    if (!joined || inCol.length === 0) continue;
    const trunkX = left + 8;
    const lastMid = (inCol.length - 1) * (CARD_H + GAP_Y) + CARD_H / 2;
    if (c > 0) lines.push([{ x: 8, y: -DROP / 2 }, { x: trunkX, y: -DROP / 2 }]);
    lines.push([{ x: trunkX, y: -DROP / 2 }, { x: trunkX, y: lastMid }]);
    inCol.forEach((_, r) => {
      const mid = r * (CARD_H + GAP_Y) + CARD_H / 2;
      lines.push([{ x: trunkX, y: mid }, { x: left + indent, y: mid }]);
    });
  }
  const usedCols = Math.ceil(people.length / rows);
  return { w: usedCols * colW + (usedCols - 1) * GAP_X, h: rows * CARD_H + (rows - 1) * GAP_Y, anchorX: 8, cards, lines, levels: 1 };
}

/** Blocks left to right, a new row once `maxW` is passed. */
function wrapRows<N>(blocks: Block<N>[], maxW: number): Block<N>[][] {
  const rows: Block<N>[][] = [];
  let row: Block<N>[] = [];
  let w = 0;
  for (const b of blocks) {
    if (row.length > 0 && w + GAP_X + b.w > maxW) {
      rows.push(row);
      row = [];
      w = 0;
    }
    w += (row.length > 0 ? GAP_X : 0) + b.w;
    row.push(b);
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

const rowWidth = <N>(row: Block<N>[]) => row.reduce((s, b) => s + b.w, 0) + GAP_X * (row.length - 1);

function teamOf(node: OrgLayoutNode): number {
  return node.directReports.reduce((s, c) => s + 1 + teamOf(c), 0);
}

function treeBlock<N extends OrgLayoutNode>(node: N, kidsOf: (n: N) => N[], maxW: number): Block<N> {
  const kids = kidsOf(node);
  const teamSize = teamOf(node);
  if (kids.length === 0) {
    return { w: CARD_W, h: CARD_H, anchorX: CARD_W / 2, cards: [{ node, x: 0, y: 0, teamSize }], lines: [], levels: 1 };
  }
  const leaves = kids.filter((k) => kidsOf(k).length === 0);
  const teams = kids.filter((k) => kidsOf(k).length > 0);
  const blocks: Block<N>[] = teams.map((t) => treeBlock(t, kidsOf, maxW));
  if (leaves.length > 0) blocks.push(stackBlock(leaves, true));

  const rows = wrapRows(blocks, maxW);
  // Rows after the first hang from a trunk down the left side.
  const trunkRoom = rows.length > 1 ? GAP_X : 0;
  const w = Math.max(CARD_W, trunkRoom + Math.max(...rows.map(rowWidth)));
  const cards: OrgCard<N>[] = [];
  const lines: OrgLine[] = [];

  let y = CARD_H + DROP;
  const buses: { y: number; from: number; to: number }[] = [];
  let parentX = (w - CARD_W) / 2;
  rows.forEach((row, i) => {
    const rw = rowWidth(row);
    let x = rows.length > 1 ? trunkRoom : (w - rw) / 2;
    const busY = y - DROP / 2;
    const anchors: number[] = [];
    let h = 0;
    for (const b of row) {
      shiftInto(b, x, y, cards, lines);
      anchors.push(x + b.anchorX);
      lines.push([{ x: x + b.anchorX, y: busY }, { x: x + b.anchorX, y }]);
      x += b.w + GAP_X;
      h = Math.max(h, b.h);
    }
    if (i === 0) {
      // Over the middle of its own first row.
      parentX = Math.min(Math.max((anchors[0] + anchors[anchors.length - 1]) / 2 - CARD_W / 2, 0), w - CARD_W);
    }
    buses.push({ y: busY, from: anchors[0], to: anchors[anchors.length - 1] });
    y += h + DROP;
  });

  const parentMid = parentX + CARD_W / 2;
  lines.push([{ x: parentMid, y: CARD_H }, { x: parentMid, y: buses[0].y }]);
  buses.forEach((b, i) => {
    const from = rows.length > 1 ? 4 : Math.min(b.from, parentMid);
    const to = i === 0 ? Math.max(b.to, parentMid) : b.to;
    lines.push([{ x: from, y: b.y }, { x: to, y: b.y }]);
  });
  if (rows.length > 1) lines.push([{ x: 4, y: buses[0].y }, { x: 4, y: buses[buses.length - 1].y }]);

  cards.unshift({ node, x: parentX, y: 0, teamSize });
  return { w, h: y - DROP, anchorX: parentMid, cards, lines, levels: 1 + Math.max(...blocks.map((b) => b.levels)) };
}

/**
 * Lay out every tree under `roots`. `collapsed` ids hide their reports, as on
 * screen; leave it out for the whole structure. Of the row widths tried, the
 * one that shows largest on a landscape page wins.
 */
export function layoutOrgChart<N extends OrgLayoutNode & { directReports: N[] }>(
  roots: N[],
  collapsed?: ReadonlySet<number>,
): OrgLayout<N> {
  const tries = ROW_WIDTHS.map((maxW) => layoutAt(roots, collapsed, maxW));
  const size = (l: OrgLayout<N>) => Math.max(l.width / ASPECT, l.height);
  return tries.reduce((best, l) => (size(l) < size(best) ? l : best));
}

function layoutAt<N extends OrgLayoutNode & { directReports: N[] }>(
  roots: N[],
  collapsed: ReadonlySet<number> | undefined,
  maxW: number,
): OrgLayout<N> {
  const kidsOf = (n: N): N[] => (collapsed?.has(n.id) ? [] : n.directReports);
  const blocks: Block<N>[] = roots.filter((r) => kidsOf(r).length > 0).map((r) => treeBlock(r, kidsOf, maxW));
  const lone = roots.filter((r) => kidsOf(r).length === 0);
  if (lone.length > 0) {
    const s = stackBlock(lone, false);
    // A collapsed root still reports the size of the team it hides.
    s.cards = s.cards.map((c) => ({ ...c, teamSize: teamOf(c.node) }));
    blocks.push(s);
  }
  const cards: OrgCard<N>[] = [];
  const lines: OrgLine[] = [];
  let y = 0;
  let width = 0;
  for (const row of wrapRows(blocks, maxW)) {
    let x = 0;
    let h = 0;
    for (const b of row) {
      shiftInto(b, x, y, cards, lines);
      x += b.w + GAP_X * 2;
      h = Math.max(h, b.h);
    }
    width = Math.max(width, x - GAP_X * 2);
    y += h + DROP;
  }
  return { cards, lines, width, height: Math.max(0, y - DROP), levels: Math.max(0, ...blocks.map((b) => b.levels)) };
}
