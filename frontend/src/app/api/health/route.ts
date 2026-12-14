import { NextResponse } from "next/server";
import { modelMeta } from "@/lib/xgb_inference";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    runtime: "nextjs-serverless",
    model_loaded: true,
    backtest_loaded: true,
    api_keys: {
      groq: Boolean((process.env.GROQ_API_KEY || "").trim()),
      huggingface: Boolean((process.env.HF_TOKEN || "").trim()),
      finnhub: Boolean((process.env.FINNHUB_API_KEY || "").trim()),
      twelvedata: Boolean((process.env.TWELVE_DATA_API_KEY || "").trim()),
    },
    trained_at_utc: modelMeta.trained_at_utc ?? null,
  });
}
