"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import TickerHeader from "@/components/TickerHeader";
import PriceChart from "@/components/PriceChart";
import SignalCard from "@/components/SignalCard";
import SentimentCard from "@/components/SentimentCard";
import BacktestCard from "@/components/BacktestCard";
import BriefingPanel from "@/components/BriefingPanel";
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

        {/* Row 1: Price Chart (2 cols) + XGBoost Signal Card (1 col) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <PriceChart
              symbol={symbol}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              candles={analyze?.chart_data.candles ?? []}
              markers={analyze?.chart_data.signal_markers ?? []}
              loading={loadingAnalyze}
            />
          </div>
          <div>
            <SignalCard
              signalData={analyze?.quant_signal ?? null}
              indicators={analyze?.indicators ?? null}
              loading={loadingAnalyze}
            />
          </div>
        </div>

        {/* Row 2: FinBERT Sentiment (1 col) + Walk-Forward Backtest (2 cols) */}
        <div className={`grid grid-cols-1 gap-5 ${symbol === "XAU/USD" ? "lg:grid-cols-3" : ""}`}>
          <div>
            <SentimentCard
              symbol={symbol}
              sentiment={analyze?.sentiment ?? null}
              loading={loadingAnalyze}
            />
          </div>
          {symbol === "XAU/USD" && (
            <div className="lg:col-span-2">
              <BacktestCard backtest={backtest} loading={loadingBacktest} />
            </div>
          )}
        </div>

        {/* Row 3: Groq AI Portfolio Manager Briefing & ATR Execution Plan */}
        <BriefingPanel
          symbol={symbol}
          timeframe={timeframe}
          briefing={analyze?.briefing ?? null}
          tradePlan={analyze?.trade_plan ?? null}
          loading={loadingAnalyze}
        />
      </main>
    </div>
  );
}
