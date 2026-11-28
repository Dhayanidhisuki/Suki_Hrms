"use client";

import { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AnimatedCountUp } from "./AnimatedCountUp";
import KPICard, { type KPITone, type KPITrendDirection } from "./KPICard";

export interface ModuleKpiItem {
  id: string;
  label: string;
  value: number | string;
  subtext?: string;
  /** Native browser tooltip — clarifies filter when counts can coincide */
  title?: string;
  icon?: LucideIcon;
  iconBg?: string;
  iconColor?: string;
  badge?: { label: string; type: "success" | "warning" | "danger" | "info" | "neutral" };
}

function toneFromBadge(type: NonNullable<ModuleKpiItem["badge"]>["type"] | undefined): KPITone {
  if (type === "success" || type === "warning" || type === "danger" || type === "info") {
    return type;
  }
  return "info";
}

function trendDirection(type: NonNullable<ModuleKpiItem["badge"]>["type"]): KPITrendDirection {
  if (type === "danger") return "down";
  if (type === "warning") return "neutral";
  return "up";
}

export function ModuleKpiRow({
  items,
  variant = "default",
  columns = 4,
  className = "",
  wrapItem,
  wrapSubtext = false,
}: {
  items: ModuleKpiItem[];
  /** simple = label + number only, equal 4-col grid (History Card) */
  variant?: "default" | "simple";
  /** Grid columns — use 2 for chart-beside KPI panels, 5 for a 5-card row */
  columns?: 2 | 4 | 5;
  className?: string;
  /**
   * Opt-in: wraps each default-variant card (e.g. to add a hide button). The
   * wrapper must carry the key. Absent, cards render exactly as before.
   */
  wrapItem?: (item: ModuleKpiItem, card: ReactNode) => ReactNode;
  /** Opt-in: card footers wrap to two lines instead of being cut off (narrow 5-across rows). */
  wrapSubtext?: boolean;
}) {
  if (variant === "simple") {
    const lgCols = columns === 4 ? "lg:grid-cols-4" : columns === 5 ? "lg:grid-cols-5" : "";
    return (
      <div
        data-tour-auto="kpis"
        className={`grid grid-cols-2 ${lgCols} gap-3 mb-6 ${className}`}
      >
        {items.map((item) => (
          <div
            key={item.id}
            title={item.title ?? item.subtext}
            className="relative flex min-h-[88px] flex-col justify-center overflow-hidden rounded-2xl border p-4 transition-all duration-200 hover:-translate-y-0.5"
            style={{
              background:
                'linear-gradient(135deg, color-mix(in srgb, var(--primary) 10%, var(--bg-card)) 0%, var(--bg-card) 88%)',
              borderColor: 'color-mix(in srgb, var(--primary) 14%, var(--border-main))',
              boxShadow:
                '0 6px 18px -8px color-mix(in srgb, var(--primary) 38%, transparent), 0 1px 2px rgba(16,24,40,0.05)',
            }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-0 h-[40px] w-[60px] rounded-bl-[24px]"
              style={{ backgroundColor: 'color-mix(in srgb, var(--primary) 9%, transparent)' }}
            />
            <p className="text-[12px] font-medium text-[var(--text-muted)] leading-tight">
              {item.label}
            </p>
            <p className="mt-1.5 text-[22px] font-medium leading-none tabular-nums tracking-tight text-[var(--text-primary)]">
              <AnimatedCountUp value={item.value} />
            </p>
          </div>
        ))}
      </div>
    );
  }

  const gridCols =
    columns === 2
      ? "grid-cols-2 gap-4"
      : columns === 5
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4";

  return (
    <div data-tour-auto="kpis" className={`grid ${gridCols} mb-6 items-stretch ${className}`}>
      {items.map((item) => {
        const Icon = item.icon;
        const tone = toneFromBadge(item.badge?.type);
        const card = (
          <KPICard
            key={item.id}
            label={item.label}
            value={item.value}
            title={item.title}
            tone={tone}
            icon={Icon ? <Icon /> : undefined}
            subtitle={item.badge ? undefined : item.subtext}
            wrapFooter={wrapSubtext}
            trend={
              item.badge
                ? {
                    direction: trendDirection(item.badge.type),
                    value: item.badge.label,
                    label: item.subtext,
                  }
                : undefined
            }
          />
        );
        return wrapItem ? wrapItem(item, card) : card;
      })}
    </div>
  );
}
