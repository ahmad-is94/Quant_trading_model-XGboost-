"use client";

import React, { useEffect, useRef } from "react";
import { createChart, ColorType, type SeriesMarker, type Time } from "lightweight-charts";
import { CandlestickChart } from "lucide-react";
import type { CandlePoint, SignalMarker } from "@/lib/api";

interface PriceChartProps {
  candles: CandlePoint[];
  markers: SignalMarker[];
  loading: boolean;
}

export default function PriceChart({ candles, markers, loading }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current || candles.length === 0) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#0b1120" },
        textColor: "#94a3b8",
      },
      grid: {
        vertLines: { color: "rgba(51, 65, 85, 0.3)" },
        horzLines: { color: "rgba(51, 65, 85, 0.3)" },
      },
      crosshair: {
        vertLine: { color: "#eab308", width: 1, style: 2 },
        horzLine: { color: "#eab308", width: 1, style: 2 },
      },
      rightPriceScale: {
        borderColor: "#1e293b",
      },
      timeScale: {
        borderColor: "#1e293b",
        timeVisible: true,
      },
      width: containerRef.current.clientWidth,
      height: 360,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#10b981",
      downColor: "#f43f5e",
      borderVisible: false,
      wickUpColor: "#10b981",
      wickDownColor: "#f43f5e",
    });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.date as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    const sma20Series = chart.addLineSeries({
      color: "#facc15",
      lineWidth: 2,
      title: "SMA 20",
    });
    sma20Series.setData(
      candles
        .filter((c) => c.sma_20 !== null)
        .map((c) => ({ time: c.date as Time, value: c.sma_20 as number }))
    );

    const sma50Series = chart.addLineSeries({
      color: "#38bdf8",
      lineWidth: 2,
      title: "SMA 50",
    });
    sma50Series.setData(
      candles
        .filter((c) => c.sma_50 !== null)
        .map((c) => ({ time: c.date as Time, value: c.sma_50 as number }))
    );

    if (markers.length > 0) {
      const chartMarkers: SeriesMarker<Time>[] = markers.map((m) => ({
        time: m.date as Time,
        position: m.signal === "BUY" ? "belowBar" : "aboveBar",
        color: m.signal === "BUY" ? "#10b981" : "#f43f5e",
        shape: m.signal === "BUY" ? "arrowUp" : "arrowDown",
        text: m.signal,
      }));
      candleSeries.setMarkers(chartMarkers);
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
    };
  }, [candles, markers]);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <CandlestickChart className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            XAU/USD 90-Day Price Action &amp; Signal Overlay
          </h2>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded bg-amber-400 inline-block" /> SMA 20
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-4 rounded bg-sky-400 inline-block" /> SMA 50
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 inline-block" /> BUY
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400 inline-block" /> SELL
          </span>
        </div>
      </div>

      {loading && candles.length === 0 ? (
        <div className="h-[360px] w-full rounded-lg bg-slate-800/50 animate-pulse" />
      ) : (
        <div ref={containerRef} className="w-full rounded-lg overflow-hidden border border-slate-800/80" />
      )}
    </section>
  );
}
