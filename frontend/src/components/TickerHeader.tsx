"use client";

import React from "react";
import { RefreshCw, TrendingUp, TrendingDown, Globe, Activity } from "lucide-react";
import type { LivePrices } from "@/lib/api";

interface TickerHeaderProps {
  prices: LivePrices | null;
  updatedAt: string | null;
  loading: boolean;
  onRefresh: () => void;
}

export default function TickerHeader({
  prices,
  updatedAt,
  loading,
  onRefresh,
}: TickerHeaderProps) {
  const isPositive = (prices?.change_usd ?? 0) >= 0;

  return (
    <header className="border-b border-slate-800/80 bg-slate-900/90 backdrop-blur-md sticky top-0 z-30">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Brand */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <span className="text-slate-950 font-black text-sm tracking-tight">Au</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-100">
                  XAU/USD Quantitative Analyst
                </h1>
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  Terminal
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Walk-Forward XGBoost · FinBERT Sentiment · Groq AI Risk Desk
              </p>
            </div>
          </div>

          <button
            onClick={onRefresh}
            disabled={loading}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Syncing..." : "Refresh"}
          </button>
        </div>

        {/* Live Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex lg:items-center gap-3 sm:gap-5">
          {/* XAU/USD Spot */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <span>XAU/USD Spot</span>
              {prices && (
                <span className="text-[9px] text-slate-500">({prices.xau_source})</span>
              )}
            </div>
            {prices ? (
              <div className="flex items-baseline gap-2">
                <span className="text-base sm:text-lg font-bold text-amber-400 tabular-nums">
                  ${prices.xau_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${
                    isPositive ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {isPositive ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {isPositive ? "+" : ""}
                  {prices.change_pct.toFixed(2)}%
                </span>
              </div>
            ) : (
              <div className="h-6 w-28 bg-slate-800 animate-pulse rounded mt-0.5" />
            )}
          </div>

          {/* PKR / Tola & 10g */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Globe className="h-3 w-3 text-amber-400/80" />
              <span>PKR Gold (Tola / 10g)</span>
            </div>
            {prices ? (
              <div className="flex items-baseline gap-2 text-xs sm:text-sm font-semibold tabular-nums">
                <span className="text-slate-100">
                  ₨{prices.pkr_per_tola.toLocaleString()}
                </span>
                <span className="text-slate-500">/</span>
                <span className="text-slate-300">
                  ₨{prices.pkr_per_10g.toLocaleString()}
                </span>
              </div>
            ) : (
              <div className="h-6 w-32 bg-slate-800 animate-pulse rounded mt-0.5" />
            )}
          </div>

          {/* DXY */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">
              US Dollar Index (DXY)
            </div>
            {prices ? (
              <div className="text-sm sm:text-base font-bold text-slate-100 tabular-nums">
                {prices.dxy.toFixed(2)}
              </div>
            ) : (
              <div className="h-6 w-16 bg-slate-800 animate-pulse rounded mt-0.5" />
            )}
          </div>

          {/* US10Y */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-1.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Activity className="h-3 w-3 text-sky-400" />
              <span>US 10Y Yield</span>
            </div>
            {prices ? (
              <div className="text-sm sm:text-base font-bold text-sky-400 tabular-nums">
                {prices.us10y.toFixed(3)}%
              </div>
            ) : (
              <div className="h-6 w-16 bg-slate-800 animate-pulse rounded mt-0.5" />
            )}
          </div>

          {/* Desktop Refresh Button */}
          <div className="hidden lg:flex flex-col items-end gap-1">
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs shadow-lg shadow-amber-500/15 transition cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Refreshing..." : "Refresh Live Analysis"}
            </button>
            {updatedAt && (
              <span className="text-[10px] text-slate-500 tabular-nums">
                Updated {new Date(updatedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
