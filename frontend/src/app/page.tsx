"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import TickerHeader from "@/components/TickerHeader";
import PriceChart from "@/components/PriceChart";
import SignalCard from "@/components/SignalCard";
import SentimentCard from "@/components/SentimentCard";
import BacktestCard from "@/components/BacktestCard";
import BriefingPanel from "@/components/BriefingPanel";
import TechnicalSummaryCard from "@/components/TechnicalSummaryCard";
import MarketNewsCard from "@/components/MarketNewsCard";
import {
  fetchAnalyze,
  fetchBacktest,
  type AnalyzeResponse,
  type BacktestResponse,
} from "@/lib/api";

export default function DashboardPage() {
  const [symbol, setSymbol] = useState("XAU/USD");
  const [timeframe, setTimeframe] = useState("1D");
  const [analyze, setAnalyze] = useState<AnalyzeResponse | null>(null);
  const [backtest, setBacktest] = useState<BacktestResponse | null>(null);
  const [loadingAnalyze, setLoadingAnalyze] = useState<boolean>(true);
  const [loadingBacktest, setLoadingBacktest] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const analysisRequest = useRef(0);

  const loadAnalysis = useCallback(async (
    selectedSymbol: string,
    selectedTimeframe: string,
    forceRefresh = false
  ) => {
    const requestId = ++analysisRequest.current;
    setLoadingAnalyze(true);
    setError(null);
    try {
      const data = await fetchAnalyze(selectedSymbol, selectedTimeframe, forceRefresh);
      if (requestId !== analysisRequest.current) return;
      setAnalyze(data);
    } catch (err) {
      if (requestId === analysisRequest.current) {
        setError(err instanceof Error ? err.message : "Failed to load live analysis.");
      }
    } finally {
      if (requestId === analysisRequest.current) setLoadingAnalyze(false);
    }
  }, []);

  const loadBacktest = useCallback(async () => {
    setLoadingBacktest(true);
    try {
      const data = await fetchBacktest();
      setBacktest(data);
    } catch (err) {
      setError((prev) =>
        prev ?? (err instanceof Error ? err.message : "Failed to load backtest metrics.")
      );
    } finally {
      setLoadingBacktest(false);
    }
  }, []);

  useEffect(() => {
    setAnalyze(null);
    void loadAnalysis(symbol, timeframe);
  }, [loadAnalysis, symbol, timeframe]);

  useEffect(() => {
    if (symbol === "XAU/USD") {
      void loadBacktest();
    } else {
      setBacktest(null);
      setLoadingBacktest(false);
    }
  }, [loadBacktest, symbol]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <TickerHeader
        symbol={symbol}
        quote={analyze?.quote ?? null}
        prices={analyze?.prices ?? null}
        updatedAt={analyze?.updated_at ?? null}
        loading={loadingAnalyze}
        onRefresh={() => void loadAnalysis(symbol, timeframe, true)}
        onSymbolChange={(nextSymbol) => setSymbol(nextSymbol)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-300 flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="break-all">{error}</span>
          </div>
        )}

        <PriceChart
          symbol={symbol}
          timeframe={timeframe}
          onTimeframeChange={setTimeframe}
          candles={analyze?.chart_data.candles ?? []}
          markers={analyze?.chart_data.signal_markers ?? []}
          loading={loadingAnalyze}
        />

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <section className="space-y-5">
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-300">
                Our Quantitative Model Desk
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                {symbol === "XAU/USD"
                  ? "Trained Gold XGBoost, model drivers, ATR risk plan, and out-of-sample validation."
                  : "Rules-based technical-momentum composite, ATR risk plan, and AI risk briefing; no pair-specific trained model is applied."}
              </p>
            </div>
            <SignalCard
              signalData={analyze?.quant_signal ?? null}
              indicators={analyze?.indicators ?? null}
              loading={loadingAnalyze}
            />
            <BriefingPanel
              symbol={symbol}
              timeframe={timeframe}
              briefing={analyze?.briefing ?? null}
              tradePlan={analyze?.trade_plan ?? null}
              loading={loadingAnalyze}
            />
            {symbol === "XAU/USD" ? (
              <BacktestCard backtest={backtest} loading={loadingBacktest} />
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-xs text-slate-400">
                The walk-forward backtest is specific to the trained Gold XGBoost model.
              </div>
            )}
          </section>

          <section className="space-y-5">
            <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 px-4 py-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-300">
                External Market Consensus — Investing.com Style
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Candle-derived technical ratings and combined macro/pair headlines; independent of our model.
              </p>
            </div>
            <TechnicalSummaryCard
              summary={analyze?.technical_summary ?? null}
              timeframe={timeframe}
              loading={loadingAnalyze}
            />
            <SentimentCard
              symbol={symbol}
              sentiment={analyze?.sentiment ?? null}
              loading={loadingAnalyze}
              showHeadlines={false}
            />
            <MarketNewsCard items={analyze?.market_news ?? []} loading={loadingAnalyze} />
          </section>
        </div>
      </main>
    </div>
  );
}
