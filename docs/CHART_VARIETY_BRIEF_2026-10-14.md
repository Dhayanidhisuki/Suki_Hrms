# Chart variety — brief (2026-10-14)

Problem: dashboards and reports draw almost every category/period breakdown with the same
`ReportBarChart` design. Goal: pick the chart type that fits each chart's data, so the app
uses line, area, pie/donut, radial, lollipop, ranked-list, share-bar, treemap, bullet and
(where a bar is still the right tool) a different bar flavour — without losing any behaviour.

## Menu (all drop-in; read the component files for props)

Existing — `src/components/ui/ReportCharts.tsx`:
`ReportBarChart` (plain), `ReportBulletChart` (capsule in a track), `ReportStackedBarChart`,
`ReportGroupedBarChart`, `ReportLineChart`, `ReportMultiLineChart`, `ReportAreaChart`, `ReportDonutChart`, `ReportChartCard` (card + definite plot height — always wrap charts in it).

New — `src/components/ui/ReportRanked.tsx`: `ReportRankedList` (rows: label + capsule meter + count + %; never drops a label), `ReportShareBar` (one segmented 100% bar + legend; few categories), `ReportTreemap` (area = count; ≤ ~12 tiles).
New — `src/components/ui/ReportVariety.tsx`: `ReportLollipopChart` (stem + dot; takes xKey/yKey/color/colorKey/valueFormatter/axisFormatter/onBarClick like ReportBarChart), `ReportPieChart` (nameKey/valueKey/colorKey), `ReportRadialChart` (3–6 categories; nameKey/valueKey).

## Choose by what the data is

| Data | Prefer |
|---|---|
| Value over time (months, days, FY periods, dates) | `ReportLineChart` / `ReportAreaChart` (single series), `ReportMultiLineChart` (several series), `ReportLollipopChart` for a short series of discrete periods |
| Part of a whole, ≤ 6 categories (status, type, gender, outcome) | `ReportDonutChart`, `ReportPieChart`, `ReportRadialChart`, `ReportShareBar` |
| Many categories ranked by size (departments, designations, employees, components) | `ReportRankedList`, `ReportTreemap`, `ReportBulletChart` |
| Planned vs actual / value vs ceiling | `ReportBulletChart` |
| Several series per category (grouped) | keep `ReportGroupedBarChart` only if series comparison per category is the point; for ordered x use `ReportMultiLineChart`; otherwise a `ReportRankedList` per series is not needed — decide case by case |
| Composition per period (stacked over time) | stacked `ReportAreaChart` if it supports series (check), else keep `ReportStackedBarChart` |

## Rules

1. **Variety within a page:** no two charts on one page may share a type; at most ONE bar-family chart (`ReportBarChart`/`Stacked`/`Grouped`) per page, and only when nothing else fits (e.g. dense categorical comparison with a value axis that matters).
2. **Fit first, variety second:** don't draw a trend as a pie or a 12-category ranking as a pie. A pie/donut/radial is only for ≤ 6 parts of one whole (≥ 7 → ranked list/treemap).
3. **Keep behaviour:** tooltips + `valueFormatter`/`axisFormatter` (currency, minutes, %), per-point colours (`colorKey`), click-to-drill (`onBarClick`) and any filter state a chart drives must still work. If a replacement can't carry click-to-drill, keep the bar for that chart and say so. `ReportRankedList`/`ShareBar`/`Treemap`/`Pie`/`Radial` have no click handler.
4. **Don't touch:** `src/components/ui/ReportCharts.tsx`, `ReportRanked.tsx`, `ReportVariety.tsx` (report if a shared component needs a change); the home dashboard `src/components/dashboard/overview/*` (recently redesigned) and `AttendanceGauge`; API routes / Prisma / auth / `src/lib/**`.
5. Already converted: `src/app/dashboard/headcount/page.tsx` (ranked list + share bar + treemap).
6. UI only. No git commands. Don't start servers or log in. Keep the existing code style; no unrelated refactors. Keep chart titles/subtitles/card heights unless a new chart genuinely needs a different `height` (e.g. a pie wants ~280).

## Verify

`npx tsc --noEmit -p . 2>&1 | grep -v '^\.next/'` (no errors in your files) and `npx eslint <files you touched>` (pre-existing `react-hooks/set-state-in-effect` errors aren't yours).

## Report

Table per page: chart title → old type → new type → why. Plus: charts deliberately left as bars (why), anything that lost interactivity, files touched.
