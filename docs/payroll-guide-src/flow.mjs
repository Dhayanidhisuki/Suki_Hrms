// Tiny SVG flowchart builder in the style of the Recruitment flowcharts PDF.
const STYLE = {
  sys: { fill: '#EEEDFC', stroke: '#6B5FD3', title: '#3D3591', sub: '#5B52B8' },
  hr: { fill: '#E3F4EC', stroke: '#2F8F68', title: '#1D5E44', sub: '#2F7A59' },
  dec: { fill: '#F1EFEA', stroke: '#9A958C', title: '#2B2B2B', sub: '#6B6760' },
  warn: { fill: '#FDF1E4', stroke: '#C9822B', title: '#7A4A12', sub: '#9A6420' },
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function chart({ width = 720, height, nodes, edges = [], notes = [] }) {
  const N = Object.fromEntries(nodes.map((n) => [n.id, { w: 290, h: 56, ...n }]));
  const parts = [];
  parts.push(`<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9" fill="none" stroke="#555" stroke-width="1.4"/></marker></defs>`);
  const L = (n) => n.x - n.w / 2, R = (n) => n.x + n.w / 2, M = (n) => n.y + n.h / 2, B = (n) => n.y + n.h;
  for (const e of edges) {
    const a = N[e.from], b = N[e.to]; let pts;
    switch (e.type ?? 'd') {
      case 'd': pts = a.x === b.x ? [[a.x, B(a)], [b.x, b.y]] : [[a.x, B(a)], [a.x, (B(a) + b.y) / 2], [b.x, (B(a) + b.y) / 2], [b.x, b.y]]; break;
      case 'r': pts = M(a) === M(b) ? [[R(a), M(a)], [L(b), M(b)]] : [[R(a), M(a)], [(R(a) + L(b)) / 2, M(a)], [(R(a) + L(b)) / 2, M(b)], [L(b), M(b)]]; break;
      case 'l': pts = M(a) === M(b) ? [[L(a), M(a)], [R(b), M(b)]] : [[L(a), M(a)], [(L(a) + R(b)) / 2, M(a)], [(L(a) + R(b)) / 2, M(b)], [R(b), M(b)]]; break;
      case 'rd': pts = [[R(a), M(a)], [b.x, M(a)], [b.x, b.y]]; break;
      case 'ld': pts = [[L(a), M(a)], [b.x, M(a)], [b.x, b.y]]; break;
      case 'br': pts = [[a.x, B(a)], [a.x, M(b)], [R(b), M(b)]]; break; // down then into b's right side
      case 'bl': pts = [[a.x, B(a)], [a.x, M(b)], [L(b), M(b)]]; break; // down then into b's left side
      case 'bd': { const y = e.y ?? (B(a) + b.y) / 2; pts = [[a.x, B(a)], [a.x, y], [b.x, y], [b.x, b.y]]; break; }
      default: throw new Error('edge type ' + e.type);
    }
    parts.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#555" stroke-width="1.1" marker-end="url(#ah)"/>`);
    if (e.label) {
      const [x0, y0] = pts[0]; const [x1, y1] = pts[1];
      const horiz = y0 === y1;
      const lx = horiz ? (x0 + x1) / 2 : x0 + 8, ly = horiz ? y0 - 6 : (y0 + y1) / 2 + 4;
      parts.push(`<text x="${lx}" y="${ly}" font-size="11.5" fill="#555" text-anchor="${horiz ? 'middle' : 'start'}">${esc(e.label)}</text>`);
    }
  }
  for (const n of Object.values(N)) {
    const s = STYLE[n.k];
    parts.push(`<rect x="${L(n)}" y="${n.y}" width="${n.w}" height="${n.h}" rx="7" fill="${s.fill}" stroke="${s.stroke}" stroke-width="1"/>`);
    const subs = n.s ? String(n.s).split('\n') : [];
    const total = 17 + subs.length * 15;
    let ty = n.y + n.h / 2 - total / 2 + 13;
    parts.push(`<text x="${n.x}" y="${ty}" font-size="13.5" font-weight="600" fill="${s.title}" text-anchor="middle">${esc(n.t)}</text>`);
    for (const line of subs) { ty += 16; parts.push(`<text x="${n.x}" y="${ty}" font-size="11.5" fill="${s.sub}" text-anchor="middle">${esc(line)}</text>`); }
  }
  for (const t of notes) parts.push(`<text x="${t.x ?? width / 2}" y="${t.y}" font-size="11.5" fill="#666" text-anchor="${t.anchor ?? 'middle'}">${esc(t.text)}</text>`);
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, 'Segoe UI', Helvetica, Arial, sans-serif">${parts.join('')}</svg>`;
}

/** Spine list like the reference's Chart 5: one header box, rows of (left → right). */
export function spine({ width = 720, head, rows, leftW = 280, rightW = 270, rowH = 50, gap = 14, top = 10, note }) {
  const nodes = [{ id: 'h', k: head.k ?? 'dec', t: head.t, s: head.s, x: 40 + 170, y: top, w: 340, h: 56 }];
  const edges = [];
  let y = top + 56 + 22;
  const leftX = 70 + leftW / 2, rightX = width - 10 - rightW / 2;
  rows.forEach((r, i) => {
    nodes.push({ id: 'l' + i, k: r.lk ?? 'dec', t: r.l, s: r.ls, x: leftX, y, w: leftW, h: rowH });
    nodes.push({ id: 'r' + i, k: r.rk ?? 'sys', t: r.r, s: r.rs, x: rightX, y, w: rightW, h: rowH });
    edges.push({ from: 'l' + i, to: 'r' + i, type: 'r' });
    y += rowH + gap;
  });
  const svgBody = chart({ width, height: y + (note ? 30 : 0), nodes, edges, notes: note ? [{ y: y + 12, text: note }] : [] });
  // spine: vertical line from header bottom-left area down to last row, ticks into each left box
  const sx = 52; let ticks = '';
  rows.forEach((_, i) => { const yy = top + 56 + 22 + i * (rowH + gap) + rowH / 2; ticks += `<polyline points="${sx},${yy} ${70 - 1},${yy}" fill="none" stroke="#555" stroke-width="1.1" marker-end="url(#ah)"/>`; });
  const lastY = top + 56 + 22 + (rows.length - 1) * (rowH + gap) + rowH / 2;
  const spineLine = `<line x1="${sx}" y1="${top + 56}" x2="${sx}" y2="${lastY}" stroke="#555" stroke-width="1.1"/>`;
  return svgBody.replace('</svg>', spineLine + ticks + '</svg>');
}
