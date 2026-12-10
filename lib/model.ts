// Token Launch Radar model.
//
// Implied value answers one narrow question: if this protocol issued a token
// today and the market priced it the way this same snapshot prices protocols
// whose tokens already trade, what market cap would that imply?
//
//   implied = TVL x baseMultiple(category) x growthFactor x ageFactor x chainFactor
//
// baseMultiple is calibrated from the snapshot itself: the median
// mcap_usd / tvl_usd among protocols with a recorded token, per category when
// at least 5 samples exist, otherwise the overall median. It is clamped to
// [0.2, 3.0] so a thin category cannot produce absurd values.
// growthFactor rewards recent TVL momentum but is damped and clamped, so one
// hot week cannot dominate years of TVL. ageFactor is a mild log curve over
// days tracked without a token: proven survival counts, with diminishing
// returns. chainFactor is a small breadth bonus, capped.
// No protocol name is hardcoded anywhere; every input is a snapshot field.

export interface Protocol {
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
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  early: boolean;
  confidence: string;
  multiple: number;
  components: { base: number; growth: number; age: number; chains: number };
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC',
  'CEX', 'CeDeFi', 'Chain', 'Stablecoin Wrapper', 'Staking Pool',
]);
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(v\d+|\d+\.0)$/i;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot missing protocols/watchlist');
  }
  return raw;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface Calibration {
  overall: number;
  sample: number;
  byCategory: Record<string, { multiple: number; sample: number }>;
  liveMedianTvl: number;
  liveMedianMcap: number;
}

/** Median mcap/TVL of protocols whose token already trades, overall + per category. */
export function calibrate(protocols: Protocol[]): Calibration {
  const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const overall = clamp(median(live.map((p) => p.mcap_usd! / p.tvl_usd)), 0.2, 3.0);
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    const list = groups.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, list);
  }
  const byCategory: Calibration['byCategory'] = {};
  for (const [category, ratios] of [...groups.entries()].sort()) {
    if (ratios.length >= 5) {
      byCategory[category] = { multiple: clamp(median(ratios), 0.2, 3.0), sample: ratios.length };
    }
  }
  return {
    overall,
    sample: live.length,
    byCategory,
    liveMedianTvl: Math.round(median(live.map((p) => p.tvl_usd))),
    liveMedianMcap: Math.round(median(live.map((p) => p.mcap_usd!))),
  };
}

function ageDays(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  const days = Math.floor((Date.parse(asOf) - Date.parse(listedAt)) / 86_400_000);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

/** Pre-token and not a wrapped/staked/bridged product of a token that trades. */
export function isCandidate(p: Protocol): boolean {
  if (p.gecko_id !== null || p.symbol !== null) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name) || VERSION_SUFFIX.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return p.tvl_usd > 0;
}

const money = (usd: number): string =>
  usd >= 1e9 ? `$${(usd / 1e9).toFixed(2)}B`
  : usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)}M`
  : usd >= 1e3 ? `$${(usd / 1e3).toFixed(0)}K`
  : `$${Math.round(usd)}`;

function tier(tvl: number): { size: string; weeks: string } {
  if (tvl >= 5e8) return { size: '$2,000-$10,000', weeks: '8-12 weeks' };
  if (tvl >= 1e8) return { size: '$1,000-$5,000', weeks: '6-10 weeks' };
  if (tvl >= 2.5e7) return { size: '$500-$2,000', weeks: '4-8 weeks' };
  return { size: '$100-$500', weeks: '3-6 weeks' };
}

/** Concrete, category-specific farm plan with costs and time. */
export function farmSteps(p: Protocol): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const chains = p.chains.slice(0, 3).join(', ') || chain;
  const { size, weeks } = tier(p.tvl_usd);
  const cat = p.category ?? 'Other';
  const open = `Open the official ${p.name} app and connect a fresh wallet on ${chain}; bookmark the docs and check the contracts page before depositing anything.`;
  const track = `Track ${p.name} weekly for ${weeks}: screenshot balances, note points or XP if shown, and keep total gas under $20 by batching actions on ${chain}.`;
  const exit = `If ${p.name} announces a token, re-check eligibility from the same wallet, claim early, and decide sell-vs-hold against the implied value on this board rather than hype.`;
  const body: Record<string, string[]> = {
    Dexs: [
      `Provide ${size} of liquidity to a blue-chip pair on ${p.name} (${chains}); pick the deepest pool so slippage and impermanent loss stay small.`,
      `Swap $50-$200 through ${p.name} twice a week for ${weeks}; varied pairs and sizes look like real usage, wash volume does not.`,
      `Leave the LP position untouched for at least 30 days, then add or remove 10% once to register as an active, not one-off, provider.`,
    ],
    Lending: [
      `Supply ${size} of a major stablecoin or ETH to ${p.name} on ${chain} and leave it earning for ${weeks}.`,
      `Borrow 30-40% against the supply, swap half into the supplied asset and re-supply once; keep health factor above 1.8 at all times.`,
      `Repay in full after 3-4 weeks, wait a few days, then repeat the loop once so the wallet shows a full borrow-repay cycle.`,
    ],
    Derivatives: [
      `Deposit ${size} margin on ${p.name} (${chains}) and open small hedged positions; aim for steady volume, not directional bets.`,
      `Trade $500-$2,000 notional per week for ${weeks}, mixing maker limit orders with occasional market orders.`,
      `Keep liquidation buffer above 50% and withdraw profits weekly; a blown account farms nothing.`,
    ],
    Yield: [
      `Deposit ${size} into a flagship ${p.name} vault on ${chain}; choose the vault with the longest track record, not the highest APY.`,
      `Hold through at least two reward epochs (${weeks}), compounding or claiming rewards each epoch to register activity.`,
      `Split a second, smaller deposit into a different ${p.name} strategy so the wallet is not a single-vault tourist.`,
    ],
    RWA: [
      `Complete any KYC ${p.name} requires, then allocate ${size} to its flagship RWA product on ${chains}.`,
      `Hold for ${weeks} and reinvest the first yield payout instead of withdrawing it, showing sticky capital.`,
      `Add a second product line if available (different asset class) with $100-$500 to broaden the footprint.`,
    ],
    CDP: [
      `Mint ${size} of ${p.name} stablecoin against ETH or BTC collateral on ${chain}, keeping collateral ratio above 200%.`,
      `Park the minted stablecoin in a ${p.name} savings or stability module for ${weeks} instead of selling it immediately.`,
      `Repay half, wait a week, then re-mint; a wallet that only mints once and dumps rarely qualifies for anything.`,
    ],
  };
  const fallback = [
    `Deposit or stake ${size} with ${p.name} on ${chains}, using its flagship product rather than a side pool.`,
    `Use the core feature weekly for ${weeks}: small, varied, real transactions beat one large deposit left idle.`,
    `Join the ${p.name} Discord or forum, link the same wallet where asked, and complete any official quests or testnet tasks.`,
  ];
  const picked = body[cat] ?? (cat.includes('Yield') || cat.includes('Allocator') || cat.includes('Curator') ? body.Yield! : fallback);
  return [open, ...picked, track, exit];
}

export interface Radar {
  meta: { as_of: string; floor_usd: number; protocols: number; watchlist: number; rows: number };
  calibration: Calibration;
  rows: Row[];
}

const BOARD_SIZE = 200;

export function buildRadar(snapshot: Snapshot): { board: Row[]; radar: Radar } {
  const calibration = calibrate(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter((p) => watch.has(p.slug) || isCandidate(p))
    .map((p) => {
      const category = p.category ?? 'Other';
      const base = calibration.byCategory[category]?.multiple ?? calibration.overall;
      const growth = 1 + (clamp(p.change_7d ?? 0, -30, 60) / 100) * 0.5;
      const days = ageDays(p.listed_at, snapshot.as_of);
      const age = days === null ? 1 : clamp(0.85 + 0.18 * Math.log10(1 + days / 30), 0.85, 1.25);
      const chains = 1 + Math.min(p.chains.length - 1, 10) * 0.01;
      const multiple = base * growth * age * chains;
      return { p, category, days, multiple, components: { base, growth, age, chains } };
    })
    .sort((a, b) => b.p.tvl_usd * b.multiple - a.p.tvl_usd * a.multiple || a.p.slug.localeCompare(b.p.slug));

  const must = scored.filter((s) => watch.has(s.p.slug));
  const rest = scored.filter((s) => !watch.has(s.p.slug));
  const picked = [...must, ...rest.slice(0, Math.max(0, BOARD_SIZE - must.length))];
  picked.sort((a, b) => b.p.tvl_usd * b.multiple - a.p.tvl_usd * a.multiple || a.p.slug.localeCompare(b.p.slug));

  const rows: Row[] = picked.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    rank: i + 1,
    implied_value_usd: Math.max(1, Math.round(s.p.tvl_usd * s.multiple)),
    farm_steps: farmSteps(s.p),
    category: s.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.days,
    watchlist: watch.has(s.p.slug),
    early: !watch.has(s.p.slug),
    confidence: s.p.tvl_usd >= 1e8 ? 'High' : s.p.tvl_usd >= 2.5e7 ? 'Medium' : 'Speculative',
    multiple: Number(s.multiple.toFixed(4)),
    components: {
      base: Number(s.components.base.toFixed(4)),
      growth: Number(s.components.growth.toFixed(4)),
      age: Number(s.components.age.toFixed(4)),
      chains: Number(s.components.chains.toFixed(4)),
    },
  }));
  // Rounding must never break the non-increasing rule.
  for (let i = 1; i < rows.length; i++) {
    if (rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) {
      rows[i]!.implied_value_usd = rows[i - 1]!.implied_value_usd;
    }
  }

  const radar: Radar = {
    meta: {
      as_of: snapshot.as_of,
      floor_usd: snapshot.floor_usd,
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      rows: rows.length,
    },
    calibration,
    rows,
  };
  return { board: rows, radar };
}

/** Local mirror of the gate's board rules; returns the first issue or null. */
export function boardIssue(rows: Row[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `rows ${rows.length} outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, row] of rows.entries()) {
    if (!slugs.has(row.slug)) return `unknown slug ${row.slug}`;
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `rank ${row.rank} at position ${i + 1}`;
    if (!(row.implied_value_usd > 0)) return `bad value ${row.slug}`;
    if (i > 0 && row.implied_value_usd > rows[i - 1]!.implied_value_usd) return `value rises at ${row.slug}`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `farm steps count ${row.slug}`;
    for (const step of row.farm_steps) {
      if (step.trim().length < 20 || step.trim().length > 600) return `farm step length ${row.slug}`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug missing ${slug}`;
  }
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

export { money };
