/**
 * Real live-API verification script (zero mocks).
 * Calls live public CoinGecko / GeckoTerminal Solana endpoints (trending, top, new,
 * hourly OHLCV, token holder info) + live Solana mainnet JSON-RPC getAccountInfo
 * to confirm HTTP 200 responses and valid parsed market-structure analytics.
 */

const BASE = 'https://api.geckoterminal.com/api/v2';
const SOLANA_RPC = process.env.VITE_SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkJson(label, url, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const started = Date.now();
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const ms = Date.now() - started;
    if (res.status === 429 && attempt < maxRetries) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) : 12) * 1000;
      await sleep(waitMs);
      continue;
    }
    if (!res.ok) {
      throw new Error(`${label} failed with HTTP ${res.status}`);
    }
    const json = await res.json();
    return { label, status: res.status, ms, json };
  }
  throw new Error(`${label} exhausted retries`);
}

async function main() {
  const report = {
    checkedAt: new Date().toISOString(),
    coingeckoEndpoints: [],
    solanaRpc: null,
  };

  const trending = await checkJson(
    'trending_pools',
    `${BASE}/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1`,
  );
  await sleep(350);
  const topPools = await checkJson(
    'top_pools',
    `${BASE}/networks/solana/pools?include=base_token,quote_token,dex&page=1`,
  );
  await sleep(350);
  const newPools = await checkJson(
    'new_pools',
    `${BASE}/networks/solana/new_pools?include=base_token,quote_token,dex&page=1`,
  );

  for (const res of [trending, topPools, newPools]) {
    const count = Array.isArray(res.json?.data) ? res.json.data.length : 0;
    if (count === 0) throw new Error(`${res.label} returned 0 pools`);
    report.coingeckoEndpoints.push({
      label: res.label,
      status: res.status,
      ms: res.ms,
      records: count,
      sample: res.json.data[0]?.attributes?.name ?? null,
    });
  }

  const samplePoolAddr = topPools.json.data[0]?.attributes?.address;
  if (!samplePoolAddr) throw new Error('No sample pool address from top_pools');

  await sleep(350);
  const ohlcv = await checkJson(
    'pool_ohlcv_hour',
    `${BASE}/networks/solana/pools/${samplePoolAddr}/ohlcv/hour?aggregate=1&limit=24`,
  );
  const candles = ohlcv.json?.data?.attributes?.ohlcv_list ?? [];
  if (candles.length < 3) throw new Error('pool_ohlcv_hour returned fewer than 3 candles');
  report.coingeckoEndpoints.push({
    label: ohlcv.label,
    status: ohlcv.status,
    ms: ohlcv.ms,
    records: candles.length,
    poolAddress: samplePoolAddr,
  });

  await sleep(350);
  const tokenInfo = await checkJson(
    'token_info_holders',
    `${BASE}/networks/solana/tokens/${BONK_MINT}/info`,
  );
  const holders = tokenInfo.json?.data?.attributes?.holders ?? null;
  if (!holders?.distribution_percentage?.top_10) {
    throw new Error('token_info_holders missing holders.distribution_percentage.top_10');
  }
  report.coingeckoEndpoints.push({
    label: tokenInfo.label,
    status: tokenInfo.status,
    ms: tokenInfo.ms,
    holdersCount: holders.count,
    top10Pct: holders.distribution_percentage.top_10,
  });

  const rpcStart = Date.now();
  const rpcRes = await fetch(SOLANA_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [BONK_MINT, { encoding: 'jsonParsed' }],
    }),
  });
  const rpcMs = Date.now() - rpcStart;
  if (!rpcRes.ok) {
    throw new Error(`Solana RPC getAccountInfo failed with HTTP ${rpcRes.status}`);
  }
  const rpcJson = await rpcRes.json();
  const info = rpcJson?.result?.value?.data?.parsed?.info ?? null;
  if (!info || !info.supply) {
    throw new Error('Solana RPC getAccountInfo did not return parsed SPL mint info');
  }

  report.solanaRpc = {
    endpoint: SOLANA_RPC,
    method: 'getAccountInfo',
    status: rpcRes.status,
    ms: rpcMs,
    mint: BONK_MINT,
    supply: info.supply,
    decimals: info.decimals,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
