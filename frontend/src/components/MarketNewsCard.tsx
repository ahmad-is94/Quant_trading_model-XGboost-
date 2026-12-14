"use client";

import React from "react";
import { ExternalLink, Newspaper } from "lucide-react";
import type { MarketNewsItem } from "@/lib/api";

interface MarketNewsCardProps {
  items: MarketNewsItem[];
  loading: boolean;
}

function ageLabel(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m ago`;
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function MarketNewsCard({ items, loading }: MarketNewsCardProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 shadow-xl sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Newspaper className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Major Macro &amp; Market News
          </h2>
        </div>
        <span className="text-[10px] text-slate-500">Finnhub + Yahoo Finance</span>
      </div>

      {loading && items.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((item) => (
            <div key={item} className="h-20 animate-pulse rounded-lg bg-slate-800/60" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-slate-800 bg-slate-950/50 py-8 text-center text-xs text-slate-400">
          No recent market headlines are available.
        </p>
      ) : (
        <div className="max-h-[720px] space-y-2 overflow-y-auto pr-1">
          {items.map((item, index) => {
            const sentimentClass =
              item.sentiment === "Bullish"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                : item.sentiment === "Bearish"
                ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                : "border-slate-700 bg-slate-800/60 text-slate-300";
            return (
              <article
                key={`${item.published_at}-${index}`}
                className="rounded-lg border border-slate-800/90 bg-slate-950/50 p-3"
              >
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {item.sources.map((source) => (
                    <span
                      key={source}
                      className="rounded border border-sky-500/20 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300"
                    >
                      {source}
                    </span>
                  ))}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      item.impact === "HIGH IMPACT"
                        ? "bg-amber-500/15 text-amber-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {item.impact}
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${sentimentClass}`}>
                    {item.sentiment}
                  </span>
                  <span className="ml-auto text-[10px] tabular-nums text-slate-500">
                    {ageLabel(item.hours_ago)}
                  </span>
                </div>
                {item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-start gap-1.5 text-xs font-medium leading-relaxed text-slate-200 transition hover:text-amber-300"
                  >
                    <span>{item.title}</span>
                    <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-60" />
                  </a>
                ) : (
                  <p className="text-xs font-medium leading-relaxed text-slate-200">{item.title}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
