"use client";

/**
 * Map for Field Tracking (Leaflet + OpenStreetMap tiles). Loaded in the
 * browser only. Draws, depending on what it is given:
 *  - the day route as a line, with punch-in (green) and punch-out (red)
 *    points, stops (amber) and site visits (blue);
 *  - or live markers: each tracked employee's last known position.
 * Markers are vector circles, so no image assets are needed.
 */

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type { LatLngExpression, Map as LeafletMap, LayerGroup } from "leaflet";

export interface MapPoint { lat: number; lon: number; label?: string }
export interface RouteMapProps {
  route?: { lat: number; lon: number }[];
  start?: MapPoint | null;
  end?: MapPoint | null;
  stops?: MapPoint[];
  visits?: MapPoint[];
  live?: MapPoint[];
  height?: number;
}

const COLORS = { route: "#2563eb", start: "#16a34a", end: "#dc2626", stop: "#d97706", visit: "#0891b2", live: "#7c3aed" };

export default function RouteMap({ route = [], start, end, stops = [], visits = [], live = [], height = 420 }: RouteMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([20.59, 78.96], 5);
        // OpenStreetMap's tile usage policy requires a valid Referer on every
        // tile request, or it serves an "Access blocked" (403) tile. The site
        // sends no referrer to other sites (Referrer-Policy: same-origin in
        // next.config.ts — reset/portal tokens in a URL must never leak), so
        // the map tiles alone send this site's bare origin: no path, no query.
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          referrerPolicy: "origin",
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
        }).addTo(map.current);
      }
      layer.current?.remove();
      const group = L.layerGroup().addTo(map.current);
      layer.current = group;
      const bounds: LatLngExpression[] = [];
      const dot = (p: MapPoint, color: string, radius: number, label?: string) => {
        const m = L.circleMarker([p.lat, p.lon], { radius, color: "#ffffff", weight: 2, fillColor: color, fillOpacity: 1 }).addTo(group);
        if (label ?? p.label) m.bindTooltip(label ?? p.label ?? "");
        bounds.push([p.lat, p.lon]);
      };

      if (route.length > 1) {
        const line = route.map((p) => [p.lat, p.lon] as [number, number]);
        L.polyline(line, { color: COLORS.route, weight: 4, opacity: 0.8 }).addTo(group);
        bounds.push(...line);
      } else if (route.length === 1) {
        dot(route[0]!, COLORS.route, 5, "Position");
      }
      for (const s of stops) dot(s, COLORS.stop, 7, s.label);
      for (const v of visits) dot(v, COLORS.visit, 7, v.label);
      if (start) dot(start, COLORS.start, 8, start.label ?? "Punch in");
      if (end) dot(end, COLORS.end, 8, end.label ?? "Punch out");
      for (const p of live) dot(p, COLORS.live, 8, p.label);

      if (bounds.length) map.current.fitBounds(L.latLngBounds(bounds), { padding: [30, 30], maxZoom: 16 });
      setTimeout(() => map.current?.invalidateSize(), 50);
    })();
    return () => { cancelled = true; };
  }, [route, start, end, stops, visits, live]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-main)]">
      <div ref={el} style={{ height }} className="w-full" />
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-muted)]">
        {live.length > 0 ? (
          <Legend color={COLORS.live} label="Last known position" />
        ) : (
          <>
            <Legend color={COLORS.start} label="Punch in" />
            <Legend color={COLORS.end} label="Punch out" />
            <Legend color={COLORS.route} label="Route" />
            <Legend color={COLORS.stop} label="Stop (10+ min)" />
            <Legend color={COLORS.visit} label="Site visit" />
          </>
        )}
      </div>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
