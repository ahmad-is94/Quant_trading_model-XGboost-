"use client";

import React from "react";
import { Activity, Globe, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import type { LivePrices, MarketQuote } from "@/lib/api";

interface TickerHeaderProps {
  symbol: string;
  quote: MarketQuote | null;
  prices: LivePrices | null;
  updatedAt: string | null;
  loading: boolean;
  onRefresh: () => void;
  onSymbolChange: (symbol: string) => void;
}

export default function TickerHeader({
  symbol,
  quote,
  prices,
  updatedAt,
  loading,
  onRefresh,
  onSymbolChange,
}: TickerHeaderProps) {
  const isPositive = (quote?.change_pct ?? prices?.change_pct ?? 0) >= 0;
  const assetTitle: Record<string, string> = {
    "XAU/USD": "Gold",
    "XAG/USD": "Silver",
    "BTC/USD": "Bitcoin",
    "EUR/USD": "Euro / US Dollar",
    QQQ: "Nasdaq 100",
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-900/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 shadow-lg shadow-amber-500/20">
              <span className="text-sm font-black tracking-tight text-slate-950">Au</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100 sm:text-lg">
                  {symbol} Quantitative Analyst
                </h1>
                <span className="hidden rounded border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-400 sm:inline-flex">
                  Terminal
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {symbol === "XAU/USD"
                  ? "Walk-Forward XGBoost · Finnhub Sentiment · Groq AI Risk Desk"
                  : `${assetTitle[symbol] ?? symbol} · Technical Momentum · AI Risk Desk`}
              </p>
            </div>
          </div>
          <button
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50 lg:hidden"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Syncing..." : "Refresh"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="asset-selector" className="text-[10px] uppercase tracking-wider text-slate-400">
              Asset
            </label>
            <select
              id="asset-selector"
              value={symbol}
              onChange={(event) => onSymbolChange(event.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-100 outline-none focus:border-amber-400"
            >
              <option value="XAU/USD">XAU/USD · Gold</option>
              <option value="XAG/USD">XAG/USD · Silver</option>
              <option value="BTC/USD">BTC/USD · Bitcoin</option>
              <option value="EUR/USD">EUR/USD · Euro</option>
              <option value="QQQ">NDX / QQQ · Nasdaq 100</option>
            </select>
          </div>

          {symbol === "XAU/USD" && prices ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <span>XAU/USD Spot</span>
                  <span className="text-[9px] text-slate-500">({prices.xau_source})</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-base font-bold tabular-nums text-amber-400 sm:text-lg">
                    ${prices.xau_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${isPositive ? "text-emerald-400" : "text-rose-400"}`}>
                    {isPositive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {isPositive ? "+" : ""}{prices.change_pct.toFixed(2)}%
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <Globe className="h-3 w-3 text-amber-400/80" />
                  <span>PKR Gold (Tola / 10g)</span>
                </div>
                <div className="flex items-baseline gap-2 text-xs font-semibold tabular-nums sm:text-sm">
                  <span className="text-slate-100">₨{prices.pkr_per_tola.toLocaleString()}</span>
                  <span className="text-slate-500">/</span>
                  <span className="text-slate-300">₨{prices.pkr_per_10g.toLocaleString()}</span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">US Dollar Index (DXY)</div>
                <div className="text-sm font-bold tabular-nums text-slate-100 sm:text-base">{prices.dxy.toFixed(2)}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <Activity className="h-3 w-3 text-sky-400" />
                  <span>US 10Y Yield</span>
                </div>
                <div className="text-sm font-bold tabular-nums text-sky-400 sm:text-base">{prices.us10y.toFixed(3)}%</div>
              </div>
            </div>
          ) : symbol !== "XAU/USD" && quote ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                <span>{quote.symbol} Spot</span>
                <span className="text-[9px] text-slate-500">({quote.source})</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold tabular-nums text-amber-400 sm:text-lg">
                  ${quote.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                </span>
                <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${isPositive ? "text-emerald-400" : "text-rose-400"}`}>
                  {isPositive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                  {isPositive ? "+" : ""}{quote.change_pct.toFixed(2)}%
                </span>
              </div>
            </div>
          ) : (
            <div className="h-12 w-40 animate-pulse rounded-lg bg-slate-800/60" />
          )}

          <div className="hidden flex-col items-end gap-1 lg:flex">
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-amber-500/15 transition hover:bg-amber-400 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Refreshing..." : "Refresh Live Analysis"}
            </button>
            {updatedAt && (
              <span className="text-[10px] tabular-nums text-slate-500">
                Updated {new Date(updatedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
