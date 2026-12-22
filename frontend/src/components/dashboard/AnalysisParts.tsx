import { useState } from "react";
import { Card } from "@/components/dashboard/ui";
import { formatMetric, metricLabel } from "@/lib/format";

/** Row shape shared by Instagram `RangeRow` and TikTok `TikTokAnalysisRow`. */
export type AnalysisRow = {
  metric: string;
  value: number;
  usual_min: number;
  usual_max: number;
  status: "above" | "below" | "inside";
  rank: number;
  band_start: number;
  band_end: number;
  marker: number;
};

const markerColors: Record<AnalysisRow["status"], string> = {
  above: "#15803D",
  below: "#92400E",
  inside: "#076BD1",
};

export function Headline({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[20px] font-black leading-none sm:text-[26px]">{value}</p>
      <p className="mt-2 text-[12px] text-muted sm:text-[13px]">{label}</p>
    </div>
  );
}

export function AnalysisPostMeta({
  description,
  refreshed,
  disabled = false,
  onRefresh,
}: {
  description: string;
  refreshed: boolean;
  disabled?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <div className="mt-auto flex items-end justify-between gap-2 pt-2 text-xs leading-snug sm:text-[13px]">
      <p className="min-w-0 break-words text-muted">{description}</p>
      {onRefresh ? (
        <button
          type="button"
          aria-label={refreshed ? "Refreshed" : "Refresh metrics"}
          disabled={refreshed || disabled}
          onClick={onRefresh}
          className="relative shrink-0 whitespace-nowrap text-right font-semibold text-primary after:absolute after:inset-x-0 after:-inset-y-2 disabled:opacity-50"
        >
          {refreshed ? (
            "Refreshed"
          ) : (
            <>
              <span className="sm:hidden">Refresh</span>
              <span className="hidden sm:inline">Refresh metrics</span>
            </>
          )}
        </button>
      ) : null}
    </div>
  );
}

export function FindingCard({
  title,
  positive = false,
  rows,
  empty,
  labels = metricLabel,
}: {
  title: string;
  positive?: boolean;
  rows: AnalysisRow[];
  empty: string;
  labels?: Record<string, string>;
}) {
  return (
    <Card>
      <p
        className={`text-[11px] font-black uppercase tracking-[.06em] ${positive ? "text-green-800" : "text-amber-800"}`}
      >
        {title}
      </p>
      {rows.length ? (
        <div className="mt-3 space-y-3">
          {rows.map((row) => (
            <div key={row.metric} className="flex items-baseline justify-between gap-3 text-sm">
              <b>
                {labels[row.metric]}: {formatMetric(row.metric, row.value)}
              </b>
              <span className="shrink-0 text-muted">
                usual {formatMetric(row.metric, row.usual_min)}–{formatMetric(row.metric, row.usual_max)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{empty}</p>
      )}
    </Card>
  );
}

/** Stands out and Weaker cards side by side on large screens. */
export function FindingsGrid({
  standsOut,
  weaker,
  labels = metricLabel,
}: {
  standsOut: AnalysisRow[];
  weaker: AnalysisRow[];
  labels?: Record<string, string>;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FindingCard
        title="Stands out"
        positive
        rows={standsOut}
        empty="Nothing is above the usual range."
        labels={labels}
      />
      <FindingCard title="Weaker" rows={weaker} empty="Nothing is weaker than usual." labels={labels} />
    </div>
  );
}

/** Usual range card listing each metric's band and current position. */
export function UsualRangeCard({
  rows,
  labels = metricLabel,
}: {
  rows: AnalysisRow[];
  labels?: Record<string, string>;
}) {
  return (
    <Card>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-black">Usual range</h2>
      </div>
      <div className="space-y-5">
        {rows.map((row) => (
          <RangeBar key={row.metric} row={row} labels={labels} />
        ))}
      </div>
    </Card>
  );
}

export function RangeBar({ row, labels = metricLabel }: { row: AnalysisRow; labels?: Record<string, string> }) {
  const [showValue, setShowValue] = useState(false);
  const label = labels[row.metric];
  const detail = `${formatMetric(row.metric, row.value)} · ${row.status === "inside" ? `#${row.rank}` : row.status}`;
  return (
    <div className="grid grid-cols-[72px_1fr] items-center gap-3 text-sm sm:grid-cols-[88px_1fr_108px]">
      <span className="font-semibold">
        <span className="sm:hidden">{row.metric === "engagement_rate" ? "Engage." : label}</span>
        <span className="hidden sm:inline">{label}</span>
      </span>
      <button
        type="button"
        aria-label={`${label}: ${detail}`}
        aria-expanded={showValue}
        onClick={() => setShowValue((current) => !current)}
        className="relative h-8 w-full rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-subtle" />
        <span
          className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-line-strong"
          style={{ left: `${row.band_start}%`, width: `${Math.max(2, row.band_end - row.band_start)}%` }}
        />
        <span
          className="absolute top-1/2 h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface"
          style={{ left: `${row.marker}%`, background: markerColors[row.status] }}
        />
        {showValue ? (
          <span
            role="tooltip"
            className="absolute bottom-7 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-bold text-white shadow-float"
            style={{ left: `${Math.min(92, Math.max(8, row.marker))}%` }}
          >
            {detail}
          </span>
        ) : null}
      </button>
      <span className="hidden text-right text-muted sm:block">{detail}</span>
    </div>
  );
}
