import { describe, expect, it } from 'vitest';
import { CARD_H, CARD_W, MAX_ROW_W, layoutOrgChart, type OrgLayoutNode } from './orgChartLayout';

interface N extends OrgLayoutNode {
  directReports: N[];
}

let next = 0;
const node = (...directReports: N[]): N => ({ id: ++next, directReports });
const people = (n: number) => Array.from({ length: n }, () => node());

function overlaps(cards: { x: number; y: number }[]): number {
  let n = 0;
  for (let i = 0; i < cards.length; i++)
    for (let j = i + 1; j < cards.length; j++)
      if (Math.abs(cards[i].x - cards[j].x) < CARD_W && Math.abs(cards[i].y - cards[j].y) < CARD_H) n++;
  return n;
}

describe('layoutOrgChart', () => {
  it('draws everyone once, without overlaps, inside the picture', () => {
    const root = node(node(...people(9)), node(node(...people(20)), ...people(3)), ...people(14));
    const l = layoutOrgChart([root, ...people(4)]);
    expect(l.cards).toHaveLength(1 + 1 + 9 + 1 + 1 + 20 + 3 + 14 + 4);
    expect(new Set(l.cards.map((c) => c.node.id)).size).toBe(l.cards.length);
    expect(overlaps(l.cards)).toBe(0);
    for (const c of l.cards) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + CARD_W).toBeLessThanOrEqual(l.width + 0.01);
      expect(c.y + CARD_H).toBeLessThanOrEqual(l.height + 0.01);
    }
    expect(l.levels).toBe(4);
  });

  it('keeps a large company readable instead of one long strip', () => {
    const managers = Array.from({ length: 60 }, () => node(...people(10)));
    const l = layoutOrgChart([node(...managers)]);
    expect(l.cards).toHaveLength(661);
    expect(overlaps(l.cards)).toBe(0);
    expect(l.width).toBeLessThanOrEqual(MAX_ROW_W + 100);
    expect(l.width / l.height).toBeLessThan(3);
  });

  it('keeps collapsed branches closed but counts their team', () => {
    const boss = node(...people(5));
    const l = layoutOrgChart([boss, ...people(2)], new Set([boss.id]));
    expect(l.cards).toHaveLength(3);
    expect(l.cards.find((c) => c.node.id === boss.id)?.teamSize).toBe(5);
  });

  it('handles no employees', () => {
    expect(layoutOrgChart<N>([])).toEqual({ cards: [], lines: [], width: 0, height: 0, levels: 0 });
  });
});
