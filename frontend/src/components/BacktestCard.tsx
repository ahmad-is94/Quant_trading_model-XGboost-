"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { BarChart3 } from "lucide-react";
import type { BacktestResponse } from "@/lib/api";

interface BacktestCardProps {
  backtest: BacktestResponse | null;
  loading: boolean;
}

export default function BacktestCard({ backtest, loading }: BacktestCardProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Walk-Forward Out-of-Sample Backtest
          </h2>
        </div>
        {backtest && (
          <span className="text-[11px] text-slate-400 tabular-nums">
            {backtest.oos_start_date} &rarr; {backtest.oos_end_date} ({backtest.oos_days} days)
          </span>
        )}
      </div>

      {loading && !backtest ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 bg-slate-800/60 animate-pulse rounded-lg" />
            ))}
          </div>
          <div className="h-56 bg-slate-800/60 animate-pulse rounded-lg" />
        </div>
      ) : backtest ? (
        <>
          {/* KPI Scorecard */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Sharpe Ratio</div>
              <div className="text-lg font-bold text-amber-400 tabular-nums">
                {backtest.sharpe_ratio.toFixed(2)}
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Win Rate</div>
              <div className="text-lg font-bold text-emerald-400 tabular-nums">
                {backtest.win_rate_pct.toFixed(1)}%
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Max Drawdown</div>
              <div className="text-lg font-bold text-rose-400 tabular-nums">
                -{backtest.max_drawdown_pct.toFixed(2)}%
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Profit Factor</div>
              <div className="text-lg font-bold text-slate-100 tabular-nums">
                {backtest.profit_factor.toFixed(2)}
              </div>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3 col-span-2 sm:col-span-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Total Trades</div>
              <div className="text-lg font-bold text-slate-100 tabular-nums">
                {backtest.total_trades}
              </div>
            </div>
          </div>

          {/* Equity Curve Chart */}
          <div className="h-[220px] w-full bg-slate-950/60 border border-slate-800/80 rounded-lg p-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={backtest.equity_curve} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="stratGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#eab308" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#eab308" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: "#64748b", fontSize: 10 }}
                  tickFormatter={(v: string) => v.slice(0, 7)}
                  minTickGap={28}
                />
                <YAxis
                  tick={{ fill: "#64748b", fontSize: 10 }}
                  domain={["auto", "auto"]}
                  tickFormatter={(v: number) => `${v.toFixed(2)}x`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="strategy"
                  name="XGB Strategy"
                  stroke="#eab308"
                  strokeWidth={2}
                  fill="url(#stratGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="benchmark"
                  name="Gold Buy & Hold"
                  stroke="#64748b"
                  strokeWidth={1.5}
                  fill="transparent"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : null}
    </section>
  );
}
