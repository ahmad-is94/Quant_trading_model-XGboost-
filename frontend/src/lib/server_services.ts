import {
  computeStationaryFeatures,
  type ComputedFeatureRow,
  type RawMarketRow,
} from "@/lib/xgb_inference";
import type {
  AnalystBriefing,
  CandlePoint,
  LivePrices,
  MarketNewsItem,
  ScoredHeadline,
  SentimentData,
  TradePlan,
  XGBSignal,
} from "@/lib/api";
import type { AssetQuote, TechnicalIndicators } from "@/lib/asset_services";

const TROY_OZ_TO_GRAMS = 31.1035;
const TOLA_TO_GRAMS = 11.6638;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DECAY_TAU_HOURS = 18.0;

const KEYWORDS = [
  "gold",
  "xau",
  "bullion",
  "fed",
  "federal reserve",
  "fomc",
  "powell",
  "inflation",
  "cpi",
  "pce",
  "dollar",
  "usd",
  "dxy",
  "treasury",
  "yield",
  "rate",
  "rates",
];

const BULLISH_WORDS = [
  "surge",
  "surges",
  "rally",
  "rallies",
  "cut",
  "cuts",
  "dovish",
  "safe-haven",
  "record",
  "gains",
  "climb",
  "bullish",
  "soar",
  "weak dollar",
];
const BEARISH_WORDS = [
  "fall",
  "falls",
  "drop",
  "drops",
  "hike",
  "hikes",
  "hawkish",
  "plunge",
  "tumble",
  "sell-off",
  "selloff",
  "bearish",
  "retreat",
  "slump",
  "strong dollar",
];

interface YahooChartBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface MarketCacheEntry {
  timestamp: number;
  data: LiveMarketContext | null;
}

interface SentimentCacheEntry {
  timestamp: number;
  data: SentimentData | null;
}

export interface LiveMarketContext {
  cache_hit: boolean;
  updated_at: string;
  prices: LivePrices;
  atr_14: number;
  rsi_14: number;
  candles: CandlePoint[];
  validRows: ComputedFeatureRow[];
}

const marketCache: MarketCacheEntry = { timestamp: 0, data: null };
const sentimentCache = new Map<string, SentimentCacheEntry>();
const newsDeskCache = new Map<string, { timestamp: number; data: MarketNewsItem[] }>();

async function fetchYahooChart(
  symbol: string,
  range = "6mo"
): Promise<{ bars: YahooChartBar[]; regularMarketPrice: number | null }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=${range}&interval=1d`;
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`Yahoo chart ${symbol} failed (${resp.status})`);
  }
  const json = await resp.json();
  const result = json?.chart?.result?.[0];
  if (!result) {
    throw new Error(`No Yahoo chart result for ${symbol}`);
  }
  const timestamps: number[] = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens: (number | null)[] = quote.open || [];
  const highs: (number | null)[] = quote.high || [];
  const lows: (number | null)[] = quote.low || [];
  const closes: (number | null)[] = quote.close || [];
  const volumes: (number | null)[] = quote.volume || [];

  const byDate = new Map<string, YahooChartBar>();
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (o == null || h == null || l == null || c == null) continue;
    if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) {
      continue;
    }
    const date = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
    byDate.set(date, {
      date,
      open: Number(o),
      high: Number(h),
      low: Number(l),
      close: Number(c),
      volume: Number(volumes[i] ?? 0),
    });
  }

  const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const rmp = result.meta?.regularMarketPrice;
  return {
    bars,
    regularMarketPrice: typeof rmp === "number" && Number.isFinite(rmp) ? rmp : null,
  };
}

async function fetchTwelveDataPrice(symbol: string, apiKey: string): Promise<number | null> {
  if (!apiKey) return null;
  try {
    const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(
      symbol
    )}&apikey=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data?.price != null) {
      const val = Number.parseFloat(String(data.price));
      return Number.isFinite(val) ? val : null;
    }
  } catch {
    // fallback
  }
  return null;
}

export async function getLiveMarketContext(forceRefresh = false): Promise<LiveMarketContext> {
  const now = Date.now();
  if (!forceRefresh && marketCache.data && now - marketCache.timestamp < CACHE_TTL_MS) {
    return { ...marketCache.data, cache_hit: true };
  }

  const tdKey = (process.env.TWELVE_DATA_API_KEY || "").trim();

  const [goldRes, dxyRes, tnxRes, tdXau, tdPkr] = await Promise.all([
    fetchYahooChart("GC=F", "6mo"),
    fetchYahooChart("DX-Y.NYB", "6mo"),
    fetchYahooChart("^TNX", "6mo"),
    fetchTwelveDataPrice("XAU/USD", tdKey),
    fetchTwelveDataPrice("USD/PKR", tdKey),
  ]);

  const dxyMap = new Map(dxyRes.bars.map((b) => [b.date, b.close]));
  const tnxMap = new Map(tnxRes.bars.map((b) => [b.date, b.close]));

  // Align strictly on Gold trading dates with forward-fill (never bfill)
  let lastDxy: number | null = null;
  let lastTnx: number | null = null;
  const aligned: RawMarketRow[] = [];

  for (const g of goldRes.bars) {
    if (dxyMap.has(g.date)) lastDxy = dxyMap.get(g.date)!;
    if (tnxMap.has(g.date)) lastTnx = tnxMap.get(g.date)!;
    if (lastDxy === null || lastTnx === null) continue;
    aligned.push({
      date: g.date,
      open: g.open,
      high: g.high,
      low: g.low,
      close: g.close,
      volume: g.volume,
      dxyClose: lastDxy,
      us10yClose: lastTnx,
    });
  }

  const featRows = computeStationaryFeatures(aligned);
  const validRows = featRows.filter((r) => r.features !== null && r.atr_14 !== null);
  if (validRows.length === 0) {
    throw new Error("Insufficient historical candles to compute live features.");
  }

  const latest = validRows[validRows.length - 1];
  const prevClose = validRows.length > 1 ? validRows[validRows.length - 2].close : latest.close;

  let xauSource = "twelvedata";
  let xauUsd = tdXau;
  if (xauUsd === null) {
    xauSource = "yfinance (GC=F)";
    xauUsd = goldRes.regularMarketPrice ?? latest.close;
  }

  let pkrSource = "twelvedata";
  let usdPkr = tdPkr;
  if (usdPkr === null) {
    pkrSource = "yfinance (PKR=X)";
    try {
      const pkrChart = await fetchYahooChart("PKR=X", "5d");
      usdPkr =
        pkrChart.regularMarketPrice ??
        (pkrChart.bars.length > 0 ? pkrChart.bars[pkrChart.bars.length - 1].close : 278.5);
    } catch {
      usdPkr = 278.5;
    }
  }

  const pkrPerOz = xauUsd * usdPkr;
  const pkrPerGram = pkrPerOz / TROY_OZ_TO_GRAMS;
  const pkrPer10g = pkrPerGram * 10.0;
  const pkrPerTola = pkrPerGram * TOLA_TO_GRAMS;

  const changeUsd = xauUsd - prevClose;
  const changePct = prevClose > 0 ? (changeUsd / prevClose) * 100.0 : 0.0;

  const candles: CandlePoint[] = featRows.slice(-90).map((r) => ({
    date: r.date,
    open: Math.round(r.open * 100) / 100,
    high: Math.round(r.high * 100) / 100,
    low: Math.round(r.low * 100) / 100,
    close: Math.round(r.close * 100) / 100,
    volume: r.volume,
    sma_20: r.sma_20 !== null ? Math.round(r.sma_20 * 100) / 100 : null,
    sma_50: r.sma_50 !== null ? Math.round(r.sma_50 * 100) / 100 : null,
  }));

  const result: LiveMarketContext = {
    cache_hit: false,
    updated_at: new Date().toISOString(),
    prices: {
      xau_usd: Math.round(xauUsd * 100) / 100,
      change_usd: Math.round(changeUsd * 100) / 100,
      change_pct: Math.round(changePct * 100) / 100,
      usd_pkr: Math.round(usdPkr * 100) / 100,
      pkr_per_oz: Math.round(pkrPerOz),
      pkr_per_tola: Math.round(pkrPerTola),
      pkr_per_10g: Math.round(pkrPer10g),
      dxy: Math.round(latest.dxyClose * 100) / 100,
      us10y: Math.round(latest.us10yClose * 1000) / 1000,
      xau_source: xauSource,
      pkr_source: pkrSource,
    },
    atr_14: Math.round((latest.atr_14 ?? 0) * 100) / 100,
    rsi_14: Math.round((latest.features?.rsi_14 ?? 50) * 100) / 100,
    candles,
    validRows,
  };

  marketCache.timestamp = now;
  marketCache.data = result;
  return result;
}

interface RawArticle {
  title: string;
  source: string;
  provider: "Finnhub" | "Yahoo Finance RSS";
  url: string;
  publishedAt: Date;
}

function matchesAssetKeywords(text: string, symbol: string): boolean {
  const low = text.toLowerCase();
  if (symbol === "XAU/USD") return KEYWORDS.some((kw) => low.includes(kw));
  const keywords: Record<string, string[]> = {
    "XAG/USD": ["silver", "xag", "precious metal", "metals market"],
    "BTC/USD": ["bitcoin", "btc", "crypto", "cryptocurrency", "digital asset"],
    "EUR/USD": ["euro", "eur/usd", "ecb", "european central bank", "eurozone", "dollar"],
    QQQ: ["nasdaq", "qqq", "technology stocks", "tech stocks", "nvidia", "apple", "microsoft"],
  };
  return (keywords[symbol] ?? []).some((keyword) => low.includes(keyword));
}

async function fetchFinnhubNews(apiKey: string, limit = 12, symbol = "XAU/USD"): Promise<RawArticle[]> {
  if (!apiKey) return [];
  try {
    const now = new Date();
    const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const to = now.toISOString().slice(0, 10);
    const newsUrl =
      symbol === "QQQ"
        ? `https://finnhub.io/api/v1/company-news?symbol=QQQ&from=${from}&to=${to}&token=${encodeURIComponent(apiKey)}`
        : `https://finnhub.io/api/v1/news?category=${
            symbol === "BTC/USD" ? "crypto" : symbol === "EUR/USD" ? "forex" : "general"
          }&token=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(
      newsUrl,
      { cache: "no-store", signal: AbortSignal.timeout(10000) }
    );
    if (!resp.ok) return [];
    const items = await resp.json();
    if (!Array.isArray(items)) return [];
    const out: RawArticle[] = [];
    for (const item of items) {
      const headline = String(item?.headline || "").trim();
      const summary = String(item?.summary || "").trim();
      if (!headline) continue;
      if (matchesAssetKeywords(`${headline} ${summary}`, symbol)) {
        const ts = typeof item.datetime === "number" ? item.datetime * 1000 : Date.now();
        out.push({
          title: headline,
          source: String(item?.source || "Finnhub"),
          provider: "Finnhub",
          url: String(item?.url || ""),
          publishedAt: new Date(ts),
        });
      }
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYahooRssNews(limit = 12, symbol = "XAU/USD"): Promise<RawArticle[]> {
  const yahooSymbol: Record<string, string> = {
    "XAU/USD": "GC=F",
    "XAG/USD": "SI=F",
    "BTC/USD": "BTC-USD",
    "EUR/USD": "EURUSD=X",
    QQQ: "QQQ",
  };
  const rssSymbols = Array.from(
    new Set([
      yahooSymbol[symbol] ?? "GC=F",
      "GC=F",
      "DX-Y.NYB",
      "EURUSD=X",
    ])
  );
  try {
    const resp = await fetch(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
        rssSymbols.join(",")
      )}&region=US&lang=en-US`,
      {
        headers: { "User-Agent": "Mozilla/5.0" },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!resp.ok) return [];
    const xml = await resp.text();
    const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
    const out: RawArticle[] = [];
    for (const block of itemMatches.slice(0, limit)) {
      const title = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "")
        .replace(/<!\[CDATA\[|\]\]>/g, "")
        .trim();
      const url = (block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || "").trim();
      const pubRaw = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || "").trim();
      const parsedDate = pubRaw ? new Date(pubRaw) : new Date();
      if (title) {
        out.push({
          title,
          source: "Yahoo Finance",
          provider: "Yahoo Finance RSS",
          url,
          publishedAt: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function scoreViaHF(
  headline: string,
  hfToken: string,
  modelId: string
): Promise<{ score: number | null; abort: boolean }> {
  if (!hfToken) return { score: null, abort: true };
  try {
    const resp = await fetch(`https://router.huggingface.co/hf-inference/models/${modelId}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${hfToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ inputs: headline, options: { wait_for_model: true } }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (resp.status === 401 || resp.status === 402 || resp.status === 403) {
      return { score: null, abort: true };
    }
    if (resp.ok) {
      const data = await resp.json();
      const list = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : data;
      if (Array.isArray(list)) {
        let pPos = 0;
        let pNeg = 0;
        for (const entry of list) {
          const lbl = String(entry?.label || "").toLowerCase();
          const val = Number(entry?.score || 0);
          if (lbl.includes("pos")) pPos = val;
          else if (lbl.includes("neg")) pNeg = val;
        }
        return { score: Math.max(-1, Math.min(1, pPos - pNeg)), abort: false };
      }
    }
  } catch {
    // ignore
  }
  return { score: null, abort: false };
}

async function scoreBatchViaGroq(
  headlines: string[],
  groqKey: string,
  symbol = "XAU/USD"
): Promise<{ scores: number[] | null; provider: string }> {
  if (!groqKey || headlines.length === 0) return { scores: null, provider: "" };
  const candidates = Array.from(
    new Set(
      [
        (process.env.GROQ_MODEL || "").trim(),
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
      ].filter(Boolean)
    )
  );

  const systemPrompt =
    `You are a quantitative financial sentiment engine specializing in ${symbol}. ` +
    "Given a JSON list of numbered news headlines, score each headline's directional impact " +
    `on ${symbol} from -1.0 (strongly bearish) to +1.0 (strongly bullish), with 0.0 for neutral. ` +
    'Return ONLY a valid JSON object: {"scores": [s0, s1, ...]} with exact same length as input.';

  const userPayload = JSON.stringify(headlines.map((headline, i) => ({ i, headline })));

  for (const modelId of candidates) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelId,
          temperature: 0.0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPayload },
          ],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
      if (!resp.ok) continue;
      const json = await resp.json();
      const content = json?.choices?.[0]?.message?.content;
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed?.scores) && parsed.scores.length === headlines.length) {
        const clamped = parsed.scores.map((s: unknown) =>
          Math.max(-1, Math.min(1, Number(s) || 0))
        );
        return { scores: clamped, provider: `Groq ${modelId}` };
      }
    } catch {
      continue;
    }
  }
  return { scores: null, provider: "" };
}

function lexiconScore(headline: string): number {
  const low = headline.toLowerCase();
  let score = 0;
  for (const w of BULLISH_WORDS) if (low.includes(w)) score += 0.35;
  for (const w of BEARISH_WORDS) if (low.includes(w)) score -= 0.35;
  return Math.max(-1, Math.min(1, score));
}

function sentimentLabel(score: number): "Bullish" | "Bearish" | "Neutral" {
  if (score >= 0.15) return "Bullish";
  if (score <= -0.15) return "Bearish";
  return "Neutral";
}

export async function getMarketNews(
  forceRefresh = false,
  symbol = "XAU/USD"
): Promise<MarketNewsItem[]> {
  const now = Date.now();
  const cached = newsDeskCache.get(symbol);
  if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const finnhubKey = (process.env.FINNHUB_API_KEY || "").trim();
  const [selectedFinnhub, macroFinnhub, yahooArticles] = await Promise.all([
    fetchFinnhubNews(finnhubKey, 18, symbol),
    symbol === "XAU/USD" ? Promise.resolve([]) : fetchFinnhubNews(finnhubKey, 12, "XAU/USD"),
    fetchYahooRssNews(24, symbol),
  ]);
  const deduplicated = new Map<
    string,
    { article: RawArticle; sources: Set<string> }
  >();

  for (const article of [...selectedFinnhub, ...macroFinnhub, ...yahooArticles]) {
    const key = article.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!key) continue;
    const previous = deduplicated.get(key);
    if (previous) {
      previous.sources.add(article.provider);
      if (article.publishedAt > previous.article.publishedAt) {
        previous.article = article;
      }
    } else {
      deduplicated.set(key, { article, sources: new Set([article.provider]) });
    }
  }

  const highImpactTerms = [
    "federal reserve",
    "fed ",
    "fomc",
    "powell",
    "interest rate",
    "rate decision",
    "rate hike",
    "rate cut",
    "inflation",
    "cpi",
    "pce",
    "payroll",
    "jobs report",
    "treasury",
    "treasury yield",
    "yield",
    "usd",
    "dollar",
    "dxy",
    "dollar index",
    "ecb",
    "european central bank",
    "geopolitical",
    "sanction",
    "tariff",
  ];
  const items = Array.from(deduplicated.values())
    .sort((a, b) => b.article.publishedAt.getTime() - a.article.publishedAt.getTime())
    .slice(0, 30)
    .map(({ article, sources }): MarketNewsItem => {
      const hoursAgo = Math.max(0, (now - article.publishedAt.getTime()) / 3600000);
      const lowTitle = article.title.toLowerCase();
      return {
        title: article.title,
        url: article.url,
        sources: Array.from(sources).sort(),
        published_at: article.publishedAt.toISOString(),
        hours_ago: Math.round(hoursAgo * 10) / 10,
        impact: highImpactTerms.some((term) => lowTitle.includes(term))
          ? "HIGH IMPACT"
          : "MARKET",
        sentiment: sentimentLabel(lexiconScore(article.title)),
      };
    });

  newsDeskCache.set(symbol, { timestamp: now, data: items });
  return items;
}

export async function getLiveSentiment(
  forceRefresh = false,
  symbol = "XAU/USD"
): Promise<SentimentData> {
  const nowMs = Date.now();
  const cached = sentimentCache.get(symbol);
  if (!forceRefresh && cached && nowMs - cached.timestamp < CACHE_TTL_MS) {
    return cached.data!;
  }

  const finnhubKey = (process.env.FINNHUB_API_KEY || "").trim();
  const hfToken = (process.env.HF_TOKEN || "").trim();
  const groqKey = (process.env.GROQ_API_KEY || "").trim();

  let newsSource = "Finnhub";
  let articles = await fetchFinnhubNews(finnhubKey, 12, symbol);
  if (articles.length === 0) {
    newsSource = "Yahoo Finance RSS";
    articles = await fetchYahooRssNews(12, symbol);
  }

  const titles = articles.map((a) => a.title);
  let scores: number[] | null = null;
  let scorerUsed = "Financial Lexicon";

  // Groq is the preferred sentiment scorer for non-gold assets.
  if (symbol !== "XAU/USD" && groqKey && titles.length > 0) {
    const groqRes = await scoreBatchViaGroq(titles, groqKey, symbol);
    if (groqRes.scores !== null) {
      scores = groqRes.scores;
      scorerUsed = groqRes.provider;
    }
  }

  // Tier 1: HF FinBERT
  if (scores === null && hfToken && titles.length > 0) {
    const hfScores: number[] = [];
    let ok = true;
    for (const title of titles) {
      const r1 = await scoreViaHF(title, hfToken, "ProsusAI/finbert");
      if (r1.score !== null) {
        hfScores.push(r1.score);
        scorerUsed = "ProsusAI/finbert";
        continue;
      }
      if (r1.abort) {
        ok = false;
        break;
      }
      const r2 = await scoreViaHF(
        title,
        hfToken,
        "mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis"
      );
      if (r2.score !== null) {
        hfScores.push(r2.score);
        scorerUsed = "distilroberta-financial";
        continue;
      }
      ok = false;
      break;
    }
    if (ok && hfScores.length === titles.length) {
      scores = hfScores;
    }
  }

  // Tier 2: Groq LLM batch financial sentiment fallback
  if (scores === null && groqKey && titles.length > 0) {
    const groqRes = await scoreBatchViaGroq(titles, groqKey, symbol);
    if (groqRes.scores !== null) {
      scores = groqRes.scores;
      scorerUsed = groqRes.provider;
    }
  }

  // Tier 3: Offline lexicon fallback
  if (scores === null) {
    scores = titles.map(lexiconScore);
    scorerUsed = "Financial Lexicon Fallback";
  }

  let weightedSum = 0;
  let weightTotal = 0;
  const headlines: ScoredHeadline[] = articles.map((art, i) => {
    const hoursAgo = Math.max(0, (nowMs - art.publishedAt.getTime()) / 3600000);
    const weight = Math.exp(-hoursAgo / DECAY_TAU_HOURS);
    const score = scores![i] ?? 0;
    weightedSum += weight * score;
    weightTotal += weight;
    return {
      title: art.title,
      source: art.source,
      url: art.url,
      published_at: art.publishedAt.toISOString(),
      hours_ago: Math.round(hoursAgo * 10) / 10,
      score: Math.round(score * 1000) / 1000,
      label: sentimentLabel(score),
      weight: Math.round(weight * 1000) / 1000,
    };
  });

  const aggregateScore = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const result: SentimentData = {
    aggregate_score: Math.round(aggregateScore * 1000) / 1000,
    label: sentimentLabel(aggregateScore),
    news_source: newsSource,
    scorer: scorerUsed,
    headline_count: headlines.length,
    headlines,
    updated_at: new Date().toISOString(),
  };

  sentimentCache.set(symbol, { timestamp: nowMs, data: result });
  return result;
}

export function computeAtrTradePlan(
  signal: "BUY" | "SELL" | "HOLD",
  livePrice: number,
  atr14: number
): TradePlan {
  const slDist = 1.5 * atr14;
  const tpDist = 3.0 * atr14;
  const stopLoss = signal === "SELL" ? livePrice + slDist : livePrice - slDist;
  const takeProfit = signal === "SELL" ? livePrice - tpDist : livePrice + tpDist;

  return {
    signal,
    entry_price: Math.round(livePrice * 100) / 100,
    atr_14: Math.round(atr14 * 100) / 100,
    stop_loss: Math.round(stopLoss * 100) / 100,
    take_profit: Math.round(takeProfit * 100) / 100,
    sl_distance: Math.round(slDist * 100) / 100,
    tp_distance: Math.round(tpDist * 100) / 100,
    risk_reward: "1:2.0",
  };
}

function fallbackBriefing(ctx: {
  prices: LivePrices;
  xgb_signal: XGBSignal;
  sentiment: SentimentData;
  trade_plan: TradePlan;
}): AnalystBriefing {
  const { prices, xgb_signal: xgb, sentiment: sent, trade_plan: plan } = ctx;
  const topDrv = xgb.top_drivers.map((d) => `${d.feature} (${d.value.toFixed(4)})`).join(", ");

  return {
    macro_technical: `XAU/USD is trading at $${prices.xau_usd.toLocaleString(undefined, {
      minimumFractionDigits: 2,
    })} (${prices.change_pct >= 0 ? "+" : ""}${prices.change_pct.toFixed(2)}%), with DXY at ${
      prices.dxy
    } and US 10Y yield at ${prices.us10y}%. The walk-forward XGBoost model outputs a ${
      xgb.signal
    } stance (P(Bullish)=${(xgb.prob_bullish * 100).toFixed(2)}%), driven primarily by ${topDrv}.`,
    sentiment_event_risk: `Time-decayed news sentiment (${sent.scorer} via ${
      sent.news_source
    }) stands at ${sent.aggregate_score >= 0 ? "+" : ""}${sent.aggregate_score.toFixed(3)} (${
      sent.label
    }) across ${
      sent.headline_count
    } macro headlines. Monitor Fed commentary, CPI/PCE releases, and USD liquidity shifts for event volatility.`,
    execution_risk_plan: `Based on 14-day ATR of $${plan.atr_14.toFixed(2)}, the ${
      plan.signal
    } framework sets Entry at $${plan.entry_price.toFixed(
      2
    )}, Stop-Loss at $${plan.stop_loss.toFixed(
      2
    )} (1.5x ATR14), and Take-Profit at $${plan.take_profit.toFixed(
      2
    )} (3.0x ATR14) for a disciplined ${plan.risk_reward} R:R profile.`,
    provider: "Rule-Based Fallback Engine",
    generated_at: new Date().toISOString(),
  };
}

export async function generateAnalystBriefing(ctx: {
  prices: LivePrices;
  rsi_14: number;
  xgb_signal: XGBSignal;
  sentiment: SentimentData;
  trade_plan: TradePlan;
}): Promise<AnalystBriefing> {
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (!groqKey) return fallbackBriefing(ctx);

  const systemPrompt =
    "You are an institutional Gold (XAU/USD) Quantitative Portfolio Manager. " +
    "Given structured JSON market, XGBoost, sentiment, and ATR risk data, " +
    "return ONLY a valid JSON object with exactly three string keys: " +
    '"macro_technical", "sentiment_event_risk", and "execution_risk_plan". ' +
    "Each section must be 2-3 crisp, data-backed institutional sentences citing exact numbers from the context. " +
    "The stop-loss is exactly 1.5x ATR14 and take-profit exactly 3.0x ATR14 from entry; quote these multiples " +
    "and the provided price levels verbatim. Do not invent position-sizing rules or facts not in the context.";

  const compactCtx = {
    prices: ctx.prices,
    rsi_14: ctx.rsi_14,
    xgb_signal: ctx.xgb_signal,
    sentiment: {
      aggregate_score: ctx.sentiment.aggregate_score,
      label: ctx.sentiment.label,
      scorer: ctx.sentiment.scorer,
      top_headlines: ctx.sentiment.headlines.slice(0, 5).map((h) => h.title),
    },
    trade_plan: ctx.trade_plan,
  };

  const candidates = Array.from(
    new Set(
      [
        "llama-3.3-70b-versatile",
        (process.env.GROQ_MODEL || "").trim(),
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
      ].filter(Boolean)
    )
  );

  for (const modelId of candidates) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelId,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(compactCtx) },
          ],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
      if (!resp.ok) continue;
      const json = await resp.json();
      const content = json?.choices?.[0]?.message?.content;
      const parsed = JSON.parse(content);
      if (
        typeof parsed?.macro_technical === "string" &&
        typeof parsed?.sentiment_event_risk === "string" &&
        typeof parsed?.execution_risk_plan === "string"
      ) {
        return {
          macro_technical: parsed.macro_technical,
          sentiment_event_risk: parsed.sentiment_event_risk,
          execution_risk_plan: parsed.execution_risk_plan,
          provider: `Groq ${modelId}`,
          generated_at: new Date().toISOString(),
        };
      }
    } catch {
      continue;
    }
  }

  return fallbackBriefing(ctx);
}

export async function generateAssetAnalystBriefing(ctx: {
  quote: AssetQuote;
  indicators: TechnicalIndicators;
  momentum_score: number;
  signal: "BUY" | "SELL" | "HOLD";
  sentiment: SentimentData;
  trade_plan: TradePlan;
}): Promise<AnalystBriefing> {
  const { quote, indicators, momentum_score, signal, sentiment, trade_plan: plan } = ctx;
  const fallback: AnalystBriefing = {
    macro_technical: `${quote.symbol} is ${quote.change_pct >= 0 ? "up" : "down"} ${Math.abs(
      quote.change_pct
    ).toFixed(2)}% at ${quote.price.toLocaleString(undefined, {
      maximumFractionDigits: 4,
    })}. RSI(14) is ${indicators.rsi_14.toFixed(1)}, MACD is ${indicators.macd.toFixed(
      4
    )}, and the technical-momentum composite is ${(momentum_score * 100).toFixed(
      1
    )}/100; this is a rules-based score, not a trained prediction model.`,
    sentiment_event_risk: `${sentiment.label} sentiment (${sentiment.scorer} via ${
      sentiment.news_source
    }) is ${sentiment.aggregate_score >= 0 ? "+" : ""}${sentiment.aggregate_score.toFixed(
      3
    )} across ${sentiment.headline_count} ${quote.symbol}-relevant headlines. Treat headline coverage as incomplete when relevant news is unavailable.`,
    execution_risk_plan: `The technical signal is ${signal}. For research reference only, ATR(14) is ${plan.atr_14.toFixed(
      4
    )}; the illustrative stop is ${plan.stop_loss.toFixed(
      4
    )} and target is ${plan.take_profit.toFixed(4)} (${plan.risk_reward} risk/reward).`,
    provider: "Rule-Based Technical Momentum Briefing",
    generated_at: new Date().toISOString(),
  };
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (!groqKey) return fallback;

  const systemPrompt =
    `You are a quantitative risk analyst covering ${quote.symbol}. ` +
    "Write a concise risk-desk briefing as JSON with exactly three string fields: " +
    '"macro_technical", "sentiment_event_risk", and "execution_risk_plan". ' +
    "Cite the supplied numbers, clearly describe the momentum score as a technical composite rather than an ML prediction, " +
    "and do not give investment advice or invent facts.";
  const models = Array.from(
    new Set(
      [
        "llama-3.3-70b-versatile",
        (process.env.GROQ_MODEL || "").trim(),
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
      ].filter(Boolean)
    )
  );
  const context = {
    quote,
    indicators,
    momentum_score,
    signal,
    sentiment: {
      label: sentiment.label,
      aggregate_score: sentiment.aggregate_score,
      headline_count: sentiment.headline_count,
      headlines: sentiment.headlines.slice(0, 5).map((headline) => headline.title),
    },
    trade_plan: plan,
  };

  for (const model of models) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(context) },
          ],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) continue;
      const json = await response.json();
      const parsed = JSON.parse(json?.choices?.[0]?.message?.content);
      if (
        typeof parsed?.macro_technical === "string" &&
        typeof parsed?.sentiment_event_risk === "string" &&
        typeof parsed?.execution_risk_plan === "string"
      ) {
        return {
          macro_technical: parsed.macro_technical,
          sentiment_event_risk: parsed.sentiment_event_risk,
          execution_risk_plan: parsed.execution_risk_plan,
          provider: `Groq ${model}`,
          generated_at: new Date().toISOString(),
        };
      }
    } catch {
      continue;
    }
  }
  return fallback;
}
