"use client";

import React from "react";
import { Activity } from "lucide-react";
import type { ConsensusIndicator, TechnicalSummary } from "@/lib/api";

interface TechnicalSummaryCardProps {
  summary: TechnicalSummary | null;
  timeframe: string;
  loading: boolean;
}

function signalStyle(signal: ConsensusIndicator["signal"]): string {
  if (signal === "BUY") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
  if (signal === "SELL") return "border-rose-500/30 bg-rose-500/10 text-rose-400";
  if (signal === "N/A") return "border-slate-700 bg-slate-800/50 text-slate-500";
  return "border-amber-500/20 bg-amber-500/10 text-amber-300";
}

function ratingStyle(rating: TechnicalSummary["rating"]): string {
  if (rating.includes("BUY")) return "text-emerald-400";
  if (rating.includes("SELL")) return "text-rose-400";
  return "text-amber-300";
}

function IndicatorTable({
  title,
  indicators,
}: {
  title: string;
  indicators: ConsensusIndicator[];
}) {
  return (
    <div>
      <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        {title}
      </h3>
      <div className="overflow-hidden rounded-lg border border-slate-800">
        <table className="w-full text-xs">
          <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Indicator</th>
              <th className="px-3 py-2 text-right font-medium">Value</th>
              <th className="px-3 py-2 text-right font-medium">Signal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-950/30">
            {indicators.map((indicator) => (
              <tr key={indicator.name}>
                <td className="px-3 py-2 text-slate-300">{indicator.name}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                  {indicator.value === null
                    ? "N/A"
                    : indicator.value.toLocaleString(undefined, {
                        maximumFractionDigits: 6,
                        minimumFractionDigits: 2,
                      })}
                </td>
                <td className="px-3 py-2 text-right">
                  <span
                    className={`inline-flex min-w-[4.75rem] justify-center rounded border px-2 py-0.5 text-[9px] font-bold ${signalStyle(
                      indicator.signal
                    )}`}
                  >
                    {indicator.signal}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function TechnicalSummaryCard({
  summary,
  timeframe,
  loading,
}: TechnicalSummaryCardProps) {
  const total = summary
    ? summary.counts.buy + summary.counts.neutral + summary.counts.sell
    : 0;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-xl sm:p-5">
      <div className="mb-4 flex items-center gap-2">
        <Activity className="h-4 w-4 text-sky-400" />
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
          Technical Summary
        </h2>
      </div>

      {loading && !summary ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-lg bg-slate-800/60" />
          <div className="h-72 animate-pulse rounded-lg bg-slate-800/60" />
        </div>
      ) : summary ? (
        <>
          <div className="mb-4 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Overall technical rating
                </div>
                <div className={`mt-0.5 text-xl font-black tracking-wide ${ratingStyle(summary.rating)}`}>
                  {summary.rating}
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-400">
                {total} available signals
              </div>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-slate-800" aria-label="Buy, neutral and sell signal distribution">
              {total > 0 && (
                <>
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${(summary.counts.buy / total) * 100}%` }}
                  />
                  <div
                    className="bg-amber-400"
                    style={{ width: `${(summary.counts.neutral / total) * 100}%` }}
                  />
                  <div
                    className="bg-rose-500"
                    style={{ width: `${(summary.counts.sell / total) * 100}%` }}
                  />
                </>
              )}
            </div>
            <div className="mt-2 flex justify-between text-[10px] font-medium tabular-nums">
              <span className="text-emerald-400">Buy {summary.counts.buy}</span>
              <span className="text-amber-300">Neutral {summary.counts.neutral}</span>
              <span className="text-rose-400">Sell {summary.counts.sell}</span>
            </div>
          </div>

          <div className="space-y-4">
            <IndicatorTable title={`Moving Averages · ${timeframe}`} indicators={summary.moving_averages} />
            <IndicatorTable title={`Oscillators · ${timeframe}`} indicators={summary.oscillators} />
          </div>
          <p className="mt-3 text-[10px] text-slate-500">
            Ratings use the selected timeframe&apos;s candles; unavailable long-lookback values are excluded.
          </p>
        </>
      ) : null}
    </section>
  );
}
