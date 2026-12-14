"use client";

import React from "react";
import { Cpu, ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import type { XGBSignal } from "@/lib/api";

interface SignalCardProps {
  xgb: XGBSignal | null;
  rsi14: number | null;
  loading: boolean;
}

export default function SignalCard({ xgb, rsi14, loading }: SignalCardProps) {
  const signal = xgb?.signal ?? "HOLD";
  const badgeClasses =
    signal === "BUY"
      ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40"
      : signal === "SELL"
      ? "bg-rose-500/15 text-rose-400 border-rose-500/40"
      : "bg-amber-500/15 text-amber-400 border-amber-500/40";

  const barColor =
    signal === "BUY"
      ? "bg-emerald-500"
      : signal === "SELL"
      ? "bg-rose-500"
      : "bg-amber-500";

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 shadow-xl flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              XGBoost Quant Signal
            </h2>
          </div>
          {rsi14 !== null && (
            <span className="text-xs text-slate-400 tabular-nums">
              RSI(14): <strong className="text-slate-200">{rsi14.toFixed(1)}</strong>
            </span>
          )}
        </div>

        {loading && !xgb ? (
          <div className="space-y-3">
            <div className="h-14 bg-slate-800/60 animate-pulse rounded-lg" />
            <div className="h-24 bg-slate-800/60 animate-pulse rounded-lg" />
          </div>
        ) : xgb ? (
          <>
            {/* Signal Badge & Confidence */}
            <div className="flex items-center justify-between bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 mb-4">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                  Next-Day Regime
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-base font-bold border ${badgeClasses}`}
                >
                  {signal === "BUY" && <ArrowUpRight className="h-4 w-4" />}
                  {signal === "SELL" && <ArrowDownRight className="h-4 w-4" />}
                  {signal === "HOLD" && <Minus className="h-4 w-4" />}
                  {signal}
                </span>
              </div>
              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  P(Bullish)
                </div>
                <div className="text-2xl font-bold text-slate-100 tabular-nums">
                  {(xgb.prob_bullish * 100).toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  Confidence: {xgb.confidence_pct.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Probability Gauge */}
            <div className="mb-5">
              <div className="flex justify-between text-[11px] text-slate-400 mb-1.5 tabular-nums">
                <span>Short (&le;{Math.round(xgb.short_threshold * 100)}%)</span>
                <span>Neutral</span>
                <span>Long (&ge;{Math.round(xgb.long_threshold * 100)}%)</span>
              </div>
              <div className="h-2.5 w-full bg-slate-800 rounded-full overflow-hidden relative">
                <div
                  className={`h-full ${barColor} transition-all duration-500`}
                  style={{ width: `${Math.min(100, Math.max(0, xgb.prob_bullish * 100))}%` }}
                />
              </div>
            </div>

            {/* Top 3 Feature Drivers */}
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">
                Top Model Feature Drivers
              </div>
              <div className="space-y-2">
                {xgb.top_drivers.map((drv) => (
                  <div
                    key={drv.feature}
                    className="flex items-center justify-between text-xs bg-slate-950/50 border border-slate-800/70 rounded-md px-3 py-2"
                  >
                    <span className="font-mono text-slate-300">{drv.feature}</span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-slate-400">val: {drv.value.toFixed(4)}</span>
                      <span className="text-amber-400 font-semibold">
                        {drv.importance.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
