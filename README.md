# Token Radar — size-weighted airdrop radar

A pre-token protocol radar built on the sealed DefiLlama snapshot: it covers the full watchlist plus 160 early protocols below the floor, ranks 200 rows by an implied value model that combines a size-decaying TVL multiple, seven-day growth momentum, and an airdrop-window age curve, and gives every row a costed, timed farm plan. The dashboard is a dependency-free dark page with search, category/chain filters, a watchlist-only toggle, sortable columns and a per-protocol model breakdown.

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/JohnnyFan-cuhk/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/JohnnyFan-cuhk/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

## Model

```
sizeMult   = clamp((50M / tvl_usd)^0.35, 0.10, 1.35)
growthMult = 1 + (clamp(change_7d, -60, +150) / 100) * 0.45
ageMult    = 0.50 <30d, 0.75 <90d, 1.20 in 90-540d, 0.95 <=3y, 0.70 past, 0.85 unknown
floorBonus = 1.10 at or above the watchlist floor
implied    = max(1, round(tvl_usd * sizeMult * growthMult * ageMult * floorBonus))
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=AF-NSBV3-G780V-9Y51Z-SMNX1&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
