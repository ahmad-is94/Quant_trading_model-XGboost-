"use client";

import React from "react";
import { Newspaper, ExternalLink } from "lucide-react";
import type { SentimentData } from "@/lib/api";

interface SentimentCardProps {
  symbol: string;
  sentiment: SentimentData | null;
  loading: boolean;
  showHeadlines?: boolean;
}

export default function SentimentCard({
  symbol,
  sentiment,
  loading,
  showHeadlines = true,
}: SentimentCardProps) {
  const score = sentiment?.aggregate_score ?? 0;
  // Map [-1, 1] -> [0, 100]%
  const meterPct = Math.min(100, Math.max(0, ((score + 1) / 2) * 100));

  const badgeClass =
    sentiment?.label === "Bullish"
      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
      : sentiment?.label === "Bearish"
      ? "bg-rose-500/15 text-rose-400 border-rose-500/40"
      : "bg-slate-700/40 text-slate-300 border-slate-600";

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 shadow-xl flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Newspaper className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            {symbol === "XAU/USD" ? "FinBERT Macro Sentiment" : `${symbol} AI Sentiment`}
          </h2>
        </div>
        {sentiment && (
          <span className="text-[11px] text-slate-400">
            {sentiment.scorer} · {sentiment.news_source}
          </span>
        )}
      </div>

      {loading && !sentiment ? (
        <div className="space-y-3">
          <div className="h-16 bg-slate-800/60 animate-pulse rounded-lg" />
          <div className="h-40 bg-slate-800/60 animate-pulse rounded-lg" />
        </div>
      ) : sentiment ? (
        <>
          {/* Aggregate Gauge */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 mb-4">
            <div className="flex items-center justify-between mb-2">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  18h Time-Decayed Score
                </div>
                <div className="text-2xl font-bold text-slate-100 tabular-nums">
                  {score >= 0 ? "+" : ""}
                  {score.toFixed(3)}
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${badgeClass}`}
              >
                {sentiment.label}
              </span>
            </div>
            <div className="flex justify-between text-[10px] text-slate-500 mb-1 tabular-nums">
              <span>-1.0 Bearish</span>
              <span>0.0 Neutral</span>
              <span>+1.0 Bullish</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-rose-500/40 via-slate-700 to-emerald-500/40 relative">
              <div
                className="absolute top-1/2 -translate-y-1/2 h-4 w-2 rounded-sm bg-amber-400 shadow shadow-amber-400/50 transition-all duration-500"
                style={{ left: `calc(${meterPct}% - 4px)` }}
              />
            </div>
          </div>

          {showHeadlines && (
            <div className="space-y-2 max-h-[230px] overflow-y-auto pr-1">
              {sentiment.headlines.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No recent {symbol}-relevant headlines returned.
                </p>
              ) : (
                sentiment.headlines.map((item, idx) => {
                const pill =
                  item.label === "Bullish"
                    ? "text-emerald-400 bg-emerald-500/10"
                    : item.label === "Bearish"
                    ? "text-rose-400 bg-rose-500/10"
                    : "text-slate-400 bg-slate-800";
                return (
                  <div
                    key={`${idx}-${item.title.slice(0, 20)}`}
                    className="bg-slate-950/50 border border-slate-800/70 rounded-md p-2.5 text-xs flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-200 hover:text-amber-400 font-medium line-clamp-2 inline-flex items-start gap-1 transition"
                        >
                          <span>{item.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 mt-0.5 opacity-60" />
                        </a>
                      ) : (
                        <p className="text-slate-200 font-medium line-clamp-2">{item.title}</p>
                      )}
                      <div className="text-[10px] text-slate-500 mt-1">
                        {item.source} · {item.hours_ago}h ago · w={item.weight.toFixed(2)}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded font-mono text-[11px] font-semibold tabular-nums ${pill}`}
                    >
                      {item.score >= 0 ? "+" : ""}
                      {item.score.toFixed(2)}
                    </span>
                  </div>
                );
                })
              )}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
