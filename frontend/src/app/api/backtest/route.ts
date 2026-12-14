import { NextResponse } from "next/server";
import backtestMetrics from "@/data/backtest_metrics.json";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(backtestMetrics);
}
