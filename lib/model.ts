// Token radar model: sealed snapshot in, ranked pre-token board out.
//
// Universe: every protocol that records no token (no CoinGecko id, no
// symbol, no market cap), minus the products that are not a future token
// launch at all: CEXs, bridges, liquid staking/restaking, wrapped or
// staked products, exchange-branded products and versioned pools.  The
// snapshot's watchlist is a subset of this screen by construction, and
// buildBoard still force-includes every watchlist slug, so coverage can
// never be lost to a screening disagreement.  Protocols whose token
// already trades are never ranked; they are used only as valuation
// peers and shown separately in the dashboard's live strip.
//
// Implied value, from the snapshot's own figures only:
//
//   peer_multiple  median mcap/TVL of live-token protocols in the same
//                  category (ratios winsorised to [0.01, 3] so one
//                  outlier peer cannot dominate), shrunk toward the
//                  global median by peer count (weight 10) and clamped
//                  to [0.03, 0.80]
//   growth_mult    1 + 0.5 x clamp(change_7d, -40, +80) / 100
//   maturity_mult  0.65 + 0.35 x min(age_days, 1095) / 1095
//                  (unknown listing date counts as 365 days)
//   implied        TVL x peer_multiple x growth_mult x maturity_mult
//
// A separate 0-100 radar score (size, momentum, maturity, watchlist,
// chain breadth) helps a reader triage; the board itself ranks by
// implied value, as the gate requires.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'pre-token';
  implied_value_usd: number;
  radar_score: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_multiplier: number;
    maturity_multiplier: number;
  };
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  mcap_tvl: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  protocol_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  global_peer_multiple: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export const MODEL_VERSION = 'peer-multiple-1';

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken',
  'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** A protocol that could still launch a token of its own. */
export function isPreTokenCandidate(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

const DAY_MS = 86_400_000;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

/** Category peer multiples from live-token protocols, shrunk to global. */
export function peerMultiples(snapshot: Snapshot): {
  global: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
} {
  const peers = snapshot.protocols.filter(
    (p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0
      && p.tvl_usd > 0
      && !(p.category !== null && EXCLUDED_CATEGORIES.has(p.category)),
  );
  const global = peers.length > 0
    ? median(peers.map((p) => p.mcap_usd! / p.tvl_usd))
    : 0.25;
  const grouped = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? 'Other';
    const list = grouped.get(key) ?? [];
    list.push(clamp(p.mcap_usd! / p.tvl_usd, 0.01, 3));
    grouped.set(key, list);
  }
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, ratios] of grouped) {
    const shrunk = (ratios.length * median(ratios) + 10 * global)
      / (ratios.length + 10);
    byCategory.set(category, {
      multiple: clamp(shrunk, 0.03, 0.8),
      peers: ratios.length,
    });
  }
  return { global: round4(clamp(global, 0.03, 0.8)), byCategory };
}

export function growthMultiplier(change7d: number | null): number {
  const growth = clamp(change7d ?? 0, -40, 80);
  return 1 + 0.5 * (growth / 100);
}

export function maturityMultiplier(age: number | null): number {
  const days = age ?? 365;
  return 0.65 + 0.35 * (Math.min(days, 1095) / 1095);
}

/** 0-100 triage score: size, momentum, maturity, watchlist, breadth. */
export function radarScore(
  p: SnapshotProtocol, age: number | null, onWatchlist: boolean,
): number {
  const size = clamp((Math.log10(Math.max(p.tvl_usd, 1)) - 6.7) / 2.8, 0, 1) * 40;
  const momentum = clamp(((p.change_7d ?? 0) + 15) / 45, 0, 1) * 25;
  const maturity = clamp((age ?? 365) / 1095, 0, 1) * 15;
  const breadth = clamp(p.chains.length / 6, 0, 1) * 10;
  const watch = onWatchlist ? 10 : 0;
  return Math.round(size + momentum + maturity + breadth + watch);
}

// --- farm plans -------------------------------------------------------

function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 200_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core qualifying action, with capital and chain. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp'))
    return `Supply $${capital} of USDC (or the chain's main stablecoin) to ${name} on ${chain}, then borrow a small amount against it so both sides of the market see activity`;
  if (c.includes('dex') || c.includes('liquidity'))
    return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and make one swap through it, keeping the LP position open`;
  if (c.includes('derivative') || c.includes('basis') || c.includes('perpetual'))
    return `Deposit $${capital} of USDC as margin on ${name} (${chain}) and open one small, hedged position rather than a directional bet`;
  if (c.includes('prediction'))
    return `Fund $${capital} on ${name} and take one small position in a liquid market, then leave the balance in the account`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares; do not chase the highest-APY vault if it is thin`;
  if (c.includes('rwa'))
    return `Mint or buy $${capital} of ${name}'s yield asset on ${chain} and hold it in the farming wallet`;
  if (c.includes('stable'))
    return `Mint $${capital} of ${name}'s stable asset on ${chain} and hold or lend it inside the protocol`;
  if (c.includes('chain'))
    return `Bridge $${capital} to ${name} and use two or three of its native apps, keeping a balance on the chain`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} through ${name} on ${chain} and keep the receipt token in the farming wallet`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover through ${name} on ${chain} and keep the policy active`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its main product and keep the position open`;
}

/**
 * Six concrete steps derived from the protocol's own record (category,
 * chains, TVL, age): setup, core action, weekly activity, holding
 * period, claim safety and record-keeping.  Each step states its cost
 * and time, and stays inside the gate's 20-600 characters.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? '$5-15' : '$0.50-3';
  const steps = [
    `Create a fresh farming wallet, fund it on ${chain}, and keep its seed phrase offline; never connect it to a site you reached from a DM or an ad. Cost: about ${gas} of gas to fund. Time: 10 minutes.`,
    `${coreAction(p, capital, chain)}. Cost: $${capital} of capital plus about ${gas} of gas. Time: 15 minutes to set up.`,
    `Repeat one qualifying action every week (a small deposit, swap, borrow, vote or rebalance) so the wallet looks like a user, not a one-day snapshot farmer. Cost: about ${gas} of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days${age !== null && age < 180 ? ' (this protocol is young, so a longer qualifying window is likelier to matter)' : ''} and top it up if TVL drops, rather than withdrawing and re-entering. Cost: the $${capital} stays deployed. Time: ${hold} days.`,
    `Check only ${p.name}'s official site and docs for a points, rewards or claim page, and verify the contract address there before signing anything; a real claim never asks you to pay to receive. Cost: nothing to check. Time: 10 minutes.`,
    `Log the wallet, dates, amounts and transaction hashes in a farm sheet so you can repeat, size up or unwind the position and prove activity later. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// --- board ------------------------------------------------------------

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const { global, byCategory } = peerMultiples(snapshot);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) {
    if (isPreTokenCandidate(p)) chosen.set(p.slug, p);
  }
  // Coverage is a gate row: never let the screen drop a watchlist slug.
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const peer = byCategory.get(p.category ?? 'Other');
    const multiple = peer?.multiple ?? global;
    const growth = growthMultiplier(p.change_7d);
    const maturity = maturityMultiplier(age);
    const implied = Math.max(
      1, Math.round(p.tvl_usd * multiple * growth * maturity));
    return { p, age, peer, multiple, growth, maturity, implied };
  });
  scored.sort((a, b) => b.implied - a.implied
    || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    watchlist: watchlist.has(s.p.slug),
    token_status: 'pre-token' as const,
    implied_value_usd: s.implied,
    radar_score: radarScore(s.p, s.age, watchlist.has(s.p.slug)),
    model: {
      peer_multiple: round4(s.multiple),
      peer_count: s.peer?.peers ?? 0,
      growth_multiplier: round4(s.growth),
      maturity_multiplier: round4(s.maturity),
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** Live-token protocols by market cap: the market's own values, apart. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0
      && !(p.category !== null && EXCLUDED_CATEGORIES.has(p.category)))
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      mcap_tvl: p.tvl_usd > 0 ? round4(p.mcap_usd! / p.tvl_usd) : 0,
    }));
}

export function buildRadar(snapshot: Snapshot): RadarData {
  const rows = buildBoard(snapshot);
  const { global } = peerMultiples(snapshot);
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    protocol_count: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => !r.watchlist).length,
    global_peer_multiple: global,
    rows,
    live: liveRows(snapshot),
  };
}

/** The gate's board rules, checked locally so a bad board fails loudly. */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000)
    return `board has ${rows.length} rows, gate wants 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [i, row] of rows.entries()) {
    if (row.rank !== i + 1) return `row ${i} has rank ${row.rank}`;
    if (!slugs.has(row.slug)) return `${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd)
      || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000)
      return `${row.slug} implied value out of range`;
    if (row.implied_value_usd > previous)
      return `implied value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12)
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `${row.slug} farm step is ${len} chars`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing`;
  }
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new Error('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.protocols) || !Array.isArray(o.watchlist))
    throw new Error('snapshot.json lacks protocols/watchlist arrays');
  return {
    as_of: typeof o.as_of === 'string' ? o.as_of : '',
    source: typeof o.source === 'string' ? o.source : '',
    floor_usd: typeof o.floor_usd === 'number' ? o.floor_usd : 0,
    protocols: o.protocols as SnapshotProtocol[],
    watchlist: o.watchlist as string[],
  };
}

/** data.js: the dashboard's payload, assigned to a global (no fetch). */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
