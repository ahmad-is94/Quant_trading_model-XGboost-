"use client";

import React from "react";
import { Sparkles, ShieldAlert } from "lucide-react";
import type { AnalystBriefing, TradePlan } from "@/lib/api";

interface BriefingPanelProps {
  symbol: string;
  timeframe: string;
  briefing: AnalystBriefing | null;
  tradePlan: TradePlan | null;
  loading: boolean;
}

export default function BriefingPanel({
  symbol,
  timeframe,
  briefing,
  tradePlan,
  loading,
}: BriefingPanelProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            {symbol} AI Risk Desk Briefing &amp; ATR Execution Plan
          </h2>
        </div>
        {briefing && (
          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
            {briefing.provider}
          </span>
        )}
      </div>

      {loading && !briefing ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="h-36 bg-slate-800/60 animate-pulse rounded-lg lg:col-span-2" />
          <div className="h-36 bg-slate-800/60 animate-pulse rounded-lg" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* 3-Section Executive Briefing */}
          <div className="lg:col-span-2 grid grid-cols-1 gap-3">
            {briefing && (
              <>
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                    1. Macro &amp; Technical Alignment
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {briefing.macro_technical}
                  </p>
                </div>
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                    2. Sentiment &amp; Event Risk
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {briefing.sentiment_event_risk}
                  </p>
                </div>
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-lg p-3.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                    3. Execution &amp; Risk Plan
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {briefing.execution_risk_plan}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* ATR Risk Table */}
          {tradePlan && (
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-200">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    <span>ATR Trade Levels</span>
                  </div>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    R:R {tradePlan.risk_reward}
                  </span>
                </div>

                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-800/80">
                    <tr>
                      <td className="py-2.5 text-slate-400">Signal Bias</td>
                      <td className="py-2.5 text-right font-bold text-slate-100">
                        {tradePlan.signal}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 text-slate-400">Entry Reference</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-amber-400 tabular-nums">
                        ${tradePlan.entry_price.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 text-slate-400">
                        ATR (14 · {symbol === "XAU/USD" ? "1D model" : timeframe})
                      </td>
                      <td className="py-2.5 text-right font-mono text-slate-200 tabular-nums">
                        ${tradePlan.atr_14.toFixed(2)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 text-slate-400">Stop-Loss (1.5&times; ATR)</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-rose-400 tabular-nums">
                        ${tradePlan.stop_loss.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 text-slate-400">Take-Profit (3.0&times; ATR)</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                        ${tradePlan.take_profit.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <p className="text-[10px] text-slate-500 mt-3 pt-2 border-t border-slate-800/70">
                Quantitative research output only. Not investment advice.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
