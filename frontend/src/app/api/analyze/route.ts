import { NextRequest, NextResponse } from "next/server";
import {
  classifySignal,
  getTopDrivers,
  LONG_THRESHOLD,
  predictBullishProbability,
  SHORT_THRESHOLD,
} from "@/lib/xgb_inference";
import {
  ASSET_SYMBOLS,
  CHART_TIMEFRAMES,
  getAssetMarketContext,
  type AssetSymbol,
  type ChartTimeframe,
} from "@/lib/asset_services";
import {
  computeAtrTradePlan,
  generateAnalystBriefing,
  generateAssetAnalystBriefing,
  getLiveMarketContext,
  getLiveSentiment,
} from "@/lib/server_services";
import type { QuantSignal, SignalMarker, XGBSignal } from "@/lib/api";

export const dynamic = "force-dynamic";

function isAssetSymbol(value: string): value is AssetSymbol {
  return (ASSET_SYMBOLS as readonly string[]).includes(value);
}

function isTimeframe(value: string): value is ChartTimeframe {
  return (CHART_TIMEFRAMES as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  const requestedSymbol = (request.nextUrl.searchParams.get("symbol") || "XAU/USD").toUpperCase();
  const symbol = requestedSymbol === "NDX" ? "QQQ" : requestedSymbol;
  const rawTimeframe = (request.nextUrl.searchParams.get("timeframe") || "1D").toUpperCase();
  const timeframeAliases: Record<string, string> = {
    "1DAY": "1D",
    "1WEEK": "1W",
    "1YEAR": "1Y",
  };
  const requestedTimeframe = timeframeAliases[rawTimeframe] ?? rawTimeframe;
  if (!isAssetSymbol(symbol)) {
    return NextResponse.json({ detail: `Unsupported asset: ${requestedSymbol}` }, { status: 400 });
  }
  if (!isTimeframe(requestedTimeframe)) {
    return NextResponse.json(
      { detail: `Unsupported timeframe: ${requestedTimeframe}` },
      { status: 400 }
    );
  }

  try {
    const refresh = request.nextUrl.searchParams.get("refresh") === "true";
    const [chart, sentiment, market] = await Promise.all([
      symbol === "XAU/USD" && requestedTimeframe === "1D"
        ? Promise.resolve(null)
        : getAssetMarketContext(symbol, requestedTimeframe, refresh),
      getLiveSentiment(refresh, symbol),
      symbol === "XAU/USD" ? getLiveMarketContext(refresh) : Promise.resolve(null),
    ]);

    if (symbol !== "XAU/USD") {
      if (!chart) throw new Error("Asset chart context is unavailable.");
      const { quote, indicators, momentum_score: momentumScore, signal } = chart;
      const tradePlan = computeAtrTradePlan(signal, quote.price, indicators.atr_14);
      const briefing = await generateAssetAnalystBriefing({
        quote,
        indicators,
        momentum_score: momentumScore,
        signal,
        sentiment,
        trade_plan: tradePlan,
      });
      const quantSignal: QuantSignal = {
        signal,
        model_label: "Technical Momentum Composite (not a trained ML model)",
        score: momentumScore,
        confidence_pct: 50 + Math.abs(momentumScore) * 50,
        top_drivers: [],
      };

      return NextResponse.json({
        symbol,
        timeframe: requestedTimeframe,
        updated_at: chart.updated_at,
        cache_hit: chart.cache_hit,
        quote,
        prices: null,
        atr_14: indicators.atr_14,
        rsi_14: indicators.rsi_14,
        indicators,
        chart_data: { candles: chart.candles, signal_markers: chart.signal_markers },
        xgb_signal: null,
        quant_signal: quantSignal,
        sentiment,
        trade_plan: tradePlan,
        briefing,
      });
    }

    if (!market) throw new Error("Gold market context is unavailable.");
    const latestRow = market.validRows[market.validRows.length - 1];
    if (!latestRow?.features) throw new Error("Gold model features are unavailable.");

    const probBullish = predictBullishProbability(latestRow.features);
    const signal = classifySignal(probBullish);
    const confidencePct = Math.round(Math.max(probBullish, 1 - probBullish) * 1000) / 10;
    const xgbSignal: XGBSignal = {
      signal,
      prob_bullish: Math.round(probBullish * 10000) / 10000,
      confidence_pct: confidencePct,
      long_threshold: LONG_THRESHOLD,
      short_threshold: SHORT_THRESHOLD,
      top_drivers: getTopDrivers(latestRow.features),
    };
    const quantSignal: QuantSignal = {
      signal,
      model_label: "Trained XGBoost (Gold)",
      score: Math.round((probBullish * 2 - 1) * 10000) / 10000,
      confidence_pct: confidencePct,
      top_drivers: xgbSignal.top_drivers,
      long_threshold: LONG_THRESHOLD,
      short_threshold: SHORT_THRESHOLD,
    };

    const modelMarkers: SignalMarker[] = [];
    for (const row of market.validRows.slice(-30)) {
      if (!row.features) continue;
      const probability = predictBullishProbability(row.features);
      const historicalSignal = classifySignal(probability);
      if (historicalSignal === "BUY" || historicalSignal === "SELL") {
        modelMarkers.push({
          date: row.date,
          signal: historicalSignal,
          price: Math.round(row.close * 100) / 100,
          prob_bullish: Math.round(probability * 1000) / 1000,
        });
      }
    }
    const markers = requestedTimeframe === "1D" ? modelMarkers : chart?.signal_markers ?? [];
    const indicators = chart?.indicators ?? {
      rsi_14: market.rsi_14,
      macd: latestRow.features.macd_hist_norm,
      atr_14: market.atr_14,
      sma_20: latestRow.sma_20,
      sma_50: latestRow.sma_50,
    };
    const quote = chart?.quote ?? {
      symbol,
      price: market.prices.xau_usd,
      change: market.prices.change_usd,
      change_pct: market.prices.change_pct,
      source: market.prices.xau_source,
    };
    const tradePlan = computeAtrTradePlan(signal, market.prices.xau_usd, market.atr_14);
    const briefing = await generateAnalystBriefing({
      prices: market.prices,
      rsi_14: market.rsi_14,
      xgb_signal: xgbSignal,
      sentiment,
      trade_plan: tradePlan,
    });

    return NextResponse.json({
      symbol,
      timeframe: requestedTimeframe,
      updated_at: chart?.updated_at ?? market.updated_at,
      cache_hit: market.cache_hit && (chart?.cache_hit ?? true),
      quote,
      prices: market.prices,
      atr_14: market.atr_14,
      rsi_14: market.rsi_14,
      indicators,
      chart_data: { candles: chart?.candles ?? market.candles, signal_markers: markers },
      xgb_signal: xgbSignal,
      quant_signal: quantSignal,
      sentiment,
      trade_plan: tradePlan,
      briefing,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal analysis error";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}
