# LongTail Atlas — Solana Market Structure, DEX Concentration & Liquidity Efficiency

**Live App:** https://craftcamp1.github.io/coingecko-longtail-analytics/

Open-source Solana long-tail market-structure analytics and 1-click shareable research cards, **Powered by CoinGecko API** and live **Solana Mainnet JSON-RPC**. Built for the **Superteam Earn CoinGecko Long-Tail Hackathon — Track 3 (Analytics, Data & Media)**.

## Original Verifiable Analytics

LongTail Atlas merges live CoinGecko Solana trending, top, and newly launched pools into a unified research snapshot and computes verifiable market-structure metrics directly in the browser:

- **Cross-DEX Volume vs. Liquidity Structure:** Normalizes Solana venues (`Raydium`, `PumpSwap`, `Meteora`, `Orca`, `Other`) and computes both **Volume HHI** and **Liquidity HHI** (Herfindahl-Hirschman Index, `0–10,000`) to expose which DEXs punch above their reserve weight.
- **Capital Efficiency & Buy/Sell Order-Flow Imbalance:** Ranks pools by daily capital turnover (`24h Volume / Reserve USD`), flags high-churn outliers (`≥50x`), and charts signed 24h order-flow imbalance `(Buys - Sells) / (Buys + Sells)`.
- **Pool Age Survival Cohorts:** Buckets pools by on-chain creation timestamp (`<6h`, `6–24h`, `1–7d`, `7–30d`, `>30d`) to compare volume share, median reserve depth, median capital efficiency, and buy-flow survival across lifecycle stages.
- **Holder Concentration vs. 24h Realized Volatility Scatter:** Computes exact 24h realized volatility from live 24×1h OHLCV log returns (`stdev(ln(C_t/C_{t-1})) × √24`) plotted against **Top-10 Holder Share (%)** and **Lorenz / RPC Gini Coefficient**, with live Pearson correlation `r`.
- **1-Click Shareable Insight Card Export:** Generates a deterministic `1200×675` editorial research card exportable as **SVG** or **2× PNG (`2400×1350`)**, alongside **Markdown Research Brief**, full **CSV dataset**, and **URL state permalink**.

## Live Screenshots

| Market Structure, DEX HHI & Cohorts | Pool Deep-Dive, OHLCV & Solana RPC Audit | 1-Click Shareable Insight Card Export |
| --- | --- | --- |
| ![LongTail Atlas Market Structure Overview](docs/screenshots/01-market-structure-overview.png) | ![Pool OHLCV, Holder Gini & Solana RPC Audit](docs/screenshots/02-pool-inspector-rpc-audit.png) | ![Shareable Editorial Insight Card Export](docs/screenshots/03-shareable-insight-card.png) |

## How CoinGecko API is used

CoinGecko's Solana on-chain endpoints power the unified pool universe, hourly OHLCV volatility series, and holder concentration distributions (`src/lib/coingeckoApi.ts` and `src/lib/normalize.ts`), with **Powered by CoinGecko API** attribution in the header, footer, and exported insight cards:

- `GET /networks/solana/trending_pools?include=base_token,quote_token,dex&page=1` — trending long-tail pools
- `GET /networks/solana/pools?include=base_token,quote_token,dex&page=1` — top Solana liquidity and volume pools
- `GET /networks/solana/new_pools?include=base_token,quote_token,dex&page=1` — newly created pools for launchpad cohort analysis
- `GET /networks/solana/pools/{address}/ohlcv/hour?aggregate=1&limit=24` — 24h hourly close series for realized volatility (`stdev × √24`) and price-path sparklines
- `GET /networks/solana/tokens/{mint}/info` — holder count, 4-bucket supply distribution (`top_10`, `11_20`, `21_40`, `rest`) for Lorenz Gini computation, GeckoTerminal score, and developer holding share

Base URL routing (`src/lib/coingeckoApi.ts`):
- **Public tier (`$0`, default, no key):** `https://api.geckoterminal.com/api/v2`
- **Demo tier:** `https://api.coingecko.com/api/v3/onchain` (`x-cg-demo-api-key`)
- **Analyst / Pro tier:** `https://pro-api.coingecko.com/api/v3/onchain` (`x-cg-pro-api-key`)

Users can optionally supply a Demo or Analyst/Pro key in **Data Sources** (stored strictly in browser `localStorage`) or via `.env`.

## How Solana is used

- **Live On-Chain SPL Mint Audit (`getAccountInfo`, `src/lib/solanaRpc.ts`):** Queries Solana mainnet JSON-RPC (`VITE_SOLANA_RPC_URL`, defaulting to `$0` `https://solana-rpc.publicnode.com`) with `jsonParsed` encoding to verify live on-chain SPL **total supply**, **decimals**, **Mint Authority** (revoked vs active), and **Freeze Authority** (revoked vs active).
- **Direct Holder Account Concentration (`getTokenLargestAccounts`, `src/lib/solanaRpc.ts`):** When configured with an indexed Solana RPC (Helius, QuickNode, Alchemy, or private node), queries `getTokenLargestAccounts` to compute exact top-20 account-level **Gini coefficient** and **Top-10 supply share** directly against on-chain `supply`, falling back cleanly to CoinGecko's 4-bucket Lorenz Gini on unauthenticated public nodes.
- **Solana DEX Market Structure:** Aggregates live Solana AMM/CLMM liquidity and order-flow telemetry across Raydium, PumpSwap, Meteora, Orca, and emerging Solana venues with direct Solscan and GeckoTerminal links.

## Local Setup & Verification

Copy `.env.example` to `.env` if you want custom defaults (no API key is required for `$0` public mode; never commit real keys):

```bash
cp .env.example .env
npm install
npm test             # Vitest unit suite (analytics math, Gini, HHI, parsers, Solana RPC, exports)
npm run build        # Strict TypeScript check + Vite production bundle
npm run verify:live  # Live HTTP 200 verification against CoinGecko Solana API + Solana mainnet RPC
npm run dev          # Local development server
```

## Disclaimer

LongTail Atlas provides informational market-structure analytics computed from public CoinGecko API and Solana mainnet RPC data. It is not financial advice.
