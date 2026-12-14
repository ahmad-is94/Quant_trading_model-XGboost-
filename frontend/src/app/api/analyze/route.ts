import { NextRequest, NextResponse } from "next/server";
import {
  classifySignal,
  getTopDrivers,
  LONG_THRESHOLD,
  predictBullishProbability,
  SHORT_THRESHOLD,
} from "@/lib/xgb_inference";
import {
  computeAtrTradePlan,
  generateAnalystBriefing,
  getLiveMarketContext,
  getLiveSentiment,
} from "@/lib/server_services";
import type { SignalMarker, XGBSignal } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const refresh = request.nextUrl.searchParams.get("refresh") === "true";

    const [market, sentiment] = await Promise.all([
      getLiveMarketContext(refresh),
      getLiveSentiment(refresh),
    ]);

    const latestRow = market.validRows[market.validRows.length - 1];
    const latestFeatures = latestRow.features!;

    const probBullish = predictBullishProbability(latestFeatures);
    const signal = classifySignal(probBullish);
    const confidencePct = Math.round(Math.max(probBullish, 1 - probBullish) * 1000) / 10;

    const xgbSignal: XGBSignal = {
      signal,
      prob_bullish: Math.round(probBullish * 10000) / 10000,
      confidence_pct: confidencePct,
      long_threshold: LONG_THRESHOLD,
      short_threshold: SHORT_THRESHOLD,
      top_drivers: getTopDrivers(latestFeatures),
    };

    const signalMarkers: SignalMarker[] = [];
    for (const row of market.validRows.slice(-30)) {
      if (!row.features) continue;
      const p = predictBullishProbability(row.features);
      const sig = classifySignal(p);
      if (sig === "BUY" || sig === "SELL") {
        signalMarkers.push({
          date: row.date,
          signal: sig,
          price: Math.round(row.close * 100) / 100,
          prob_bullish: Math.round(p * 1000) / 1000,
        });
      }
    }

    const tradePlan = computeAtrTradePlan(signal, market.prices.xau_usd, market.atr_14);

    const briefing = await generateAnalystBriefing({
      prices: market.prices,
      rsi_14: market.rsi_14,
      xgb_signal: xgbSignal,
      sentiment,
      trade_plan: tradePlan,
    });

    return NextResponse.json({
      updated_at: market.updated_at,
      cache_hit: market.cache_hit,
      prices: market.prices,
      atr_14: market.atr_14,
      rsi_14: market.rsi_14,
      chart_data: {
        candles: market.candles,
        signal_markers: signalMarkers,
      },
      xgb_signal: xgbSignal,
      sentiment,
      trade_plan: tradePlan,
      briefing,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal analysis error";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}
