// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures:
//
//   sizeMult   = clamp((REF_TVL / tvl_usd)^SIZE_POWER, SIZE_MULT_MIN, SIZE_MULT_MAX)
//   growthMult = 1 + (clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100) x GROWTH_WEIGHT
//   ageMult    = the airdrop-window curve: 0.50 under 30d, 0.75 under 90d, 1.20 in the
//                90d..540d farming window, 0.95 up to 3 years, 0.70 past it, AGE_UNKNOWN when unlisted
//   floorBonus = FLOOR_BONUS (1.1) at or above the watchlist floor, else 1
//   implied    = max(1, round(tvl_usd x sizeMult x growthMult x ageMult x floorBonus))
//
// The constants are the house model's, stated in the dashboard and changeable in the model sandbox. No
// protocol name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  ref_tvl: number;
  size_power: number;
  size_mult_min: number;
  size_mult_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  floor_bonus: number;
  age_unknown: number;
}

export const MODEL: ModelConstants = {
  ref_tvl: 50_000_000,
  size_power: 0.35,
  size_mult_min: 0.1,
  size_mult_max: 1.35,
  growth_weight: 0.45,
  growth_floor: -60,
  growth_cap: 150,
  floor_bonus: 1.1,
  age_unknown: 0.85,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2-size';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    size_mult: number;
    growth_pct: number;
    growth_multiplier: number;
    age_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  size_mult: number;
  age_multiplier: number;
  on_watchlist: boolean;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The multipliers and the implied value one protocol gets: size, growth, airdrop window, floor. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants, floorUsd?: number): { implied: number; growthPct: number; growthMult: number; sizeMult: number; ageMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  // Smaller protocols carry more airdrop upside per dollar of TVL, so the multiple decays with size.
  const sizeMult = Math.min(model.size_mult_max, Math.max(model.size_mult_min, Math.pow(model.ref_tvl / Math.max(protocol.tvl_usd, 1), model.size_power)));
  // Points programs usually snapshot between 3 and 18 months of live farming: that window scores highest.
  let ageMult: number;
  if (age === null) ageMult = model.age_unknown;
  else if (age < 30) ageMult = 0.5;
  else if (age < 90) ageMult = 0.75;
  else if (age <= 540) ageMult = 1.2;
  else if (age <= 1095) ageMult = 0.95;
  else ageMult = 0.7;
  // A protocol at or above the watchlist floor has the liquidity to survive until a token, and its
  // watchlist place is itself a signal; below-floor rows keep the raw model.
  const floorBonus = floorUsd !== undefined && protocol.tvl_usd >= floorUsd ? model.floor_bonus : 1;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * sizeMult * growthMult * ageMult * floorBonus));
  return { implied, growthPct, growthMult, sizeMult, ageMult: ageMult * floorBonus, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { implied, growthPct, growthMult, sizeMult, ageMult, age } = impliedValue(p, snapshot.as_of, model, snapshot.floor_usd);
    return { p, implied, growthPct, growthMult, sizeMult, ageMult, age };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      size_mult: round4(s.sizeMult),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      age_multiplier: round4(s.ageMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) {
    // cut at the last whole word under the cap, so no step ends mid-word
    s = `${s.slice(0, 596).replace(/\s+\S*$/, '')}...`;
  }
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The chain a farm plan names: the protocol's first major chain, else its first, else a neutral phrase. */
const MAJOR_CHAINS = ['Ethereum', 'Base', 'Arbitrum', 'Solana', 'Optimism', 'Polygon'];
function chainOf(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  const major = p.chains.find((c) => MAJOR_CHAINS.includes(c));
  return major ?? p.chains[0]!;
}

/** Gas on a chain, in the range a farmer should budget. */
function gasFor(chains: string[]): string {
  const has = (re: RegExp) => chains.some((c) => re.test(c.toLowerCase()));
  if (has(/ethereum|mainnet/)) return '$8-$30 of gas';
  if (has(/arbitrum|optimism|base|polygon|blast|scroll|zksync|linea|manta|mode|unichain/)) return '$0.10-$1.50 of gas';
  if (has(/solana/)) return '$0.01-$0.20 of fees';
  if (has(/tron|ton|near|aptos|sui/)) return '$0.50-$3 of fees';
  return '$1-$6 of gas';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): string {
  if (p.tvl_usd >= 5_000_000_000) return '$250-$500';
  if (p.tvl_usd >= 1_000_000_000) return '$150-$400';
  if (p.tvl_usd >= 100_000_000) return '$100-$300';
  return '$50-$200';
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 90) return 90;
  if (age < 180) return 75;
  if (age < 540) return 60;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: string, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply ${capital} of USDC as collateral in ${name}'s largest market on ${chain}, leave it unborrowed for the first week, then borrow under 20 percent of it so the wallet reads as a real user.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide ${capital} of liquidity to ${name}'s deepest pool on ${chain} (pick the pool with the most TVL, not the highest APR), and compound or rebalance once a week.`;
  if (c.includes('bridge')) return `Route ${capital} of USDC through ${name} onto ${chain}, then move a smaller second hop to another chain so the volume reads as real usage.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake ${capital} of the chain's native asset through ${name}, keep the liquid-receipt token in the same wallet, and let rewards restake.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit ${capital} of USDC as margin on ${name}, open one small long and one small hedge on a liquid market, and hold both for at least a week.`;
  if (c.includes('prediction')) return `Fund ${capital}, take one side of ${name}'s most liquid market and one side of a second market, and settle both before the event.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit ${capital} into ${name}'s flagship vault on ${chain}, leave it for the full window, and rebalance only if the vault's strategy changes.`;
  if (c.includes('stable')) return `Mint and redeem ${capital} of the stable asset through ${name} on ${chain} once, then hold the minted position for the window.`;
  if (c.includes('rwa')) return `Mint ${capital} of ${name}'s yield-bearing asset on ${chain}, hold it across at least two payout periods, and keep the receipts.`;
  if (c.includes('insurance')) return `Buy cover worth ${capital} from ${name} on ${chain}, hold the policy for a full coverage period, then renew once.`;
  if (c.includes('launchpad') || c.includes(' ido')) return `Participate in ${capital} of ${name}'s sales or pools on ${chain} at least twice, sized inside each round's cap.`;
  return `Deposit ${capital} of USDC into ${name}'s main product on ${chain}, interact once more a few days later, and keep the position open.`;
}

/**
 * A protocol's farm plan: five to seven steps, each an action with a cost and a time, derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(p.chains);
  const secondChain = p.chains.find((c) => c !== chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm here, and keep its seed phrase offline.`,
      cost: `${gas} for the first transaction`,
      time: '10 minutes to set up',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `${capital} of capital plus ${gas}`,
      time: '20 minutes to set up',
    },
    {
      text: `Come back once a week and make one more qualifying action on ${chain}: a top-up, a small swap inside ${p.name}, a vote, or a re-deposit after a withdrawal. Weekly touches are what separate a user from a one-off depositor.`,
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
  ];
  if (secondChain !== undefined) {
    steps.push({
      text: `${p.name} also runs on ${secondChain}: if you hold funds there, repeat one action through its ${secondChain} deployment, so your activity is visible on more than one of its markets.`,
      cost: `${capital === '$50-$200' ? '$50-$120' : '$100-$250'} on the second chain`,
      time: '15 minutes',
    });
  }
  steps.push({
    text: `Hold the position for at least ${hold} days: points programs typically snapshot more than once, and a position that only lived for one snapshot rarely qualifies. ${p.chains.length > 1 ? 'Keep at least one position on every chain you touched.' : 'Do not move the position between wallets in the window.'}`,
    cost: `the capital stays in the position${age === null ? '' : age < 90 ? ', and the window is long because the protocol is young' : ''}`,
    time: `${hold} days`,
  });
  steps.push({
    text: `Keep a farm log (wallet, dates, sizes, transaction links) while the position is live, and unwind no earlier than a week after any claim window opens. Claim only from ${p.name}'s own site or X account, never from a link that asks for your seed phrase or an upfront payment.`,
    cost: 'nothing to log; claims are free, and anyone asking you to pay to claim is not the protocol',
    time: '10 minutes, then 20 minutes to unwind',
  });
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow, watchlist: string[] = []): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    size_mult: row.model.size_mult,
    age_multiplier: row.model.age_multiplier,
    on_watchlist: watchlist.includes(row.slug),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, snapshot.watchlist)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const seen = new Set<string>();
  for (const r of board) {
    if (typeof r.slug !== 'string' || r.slug.length < 1 || r.slug.length > 128 || /\s/.test(r.slug)) return `${r.slug || '(empty)'} is not a slug the gate accepts (1 to 128 characters, no whitespace)`;
    if (seen.has(r.slug)) return `${r.slug} appears more than once on the board`;
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.trim().length === 0) return `${r.slug} has an empty name`;
  }
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
