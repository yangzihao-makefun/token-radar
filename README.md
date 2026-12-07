# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yangzihao-makefun/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yangzihao-makefun/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads the sealed DefiLlama snapshot, screens
out the protocols that record no token (and are not CEXs, bridges or
wrapped/staked products of tokens that already trade), and ranks them
by an implied value built from the snapshot's own figures:

```
implied = TVL x peer multiple x growth x maturity
```

- **Peer multiple** - median market-cap/TVL of live-token protocols in
  the same category, shrunk toward the global median when peers are
  few, clamped to 0.03-0.80x. Live-token protocols set the yardstick;
  they are never ranked themselves.
- **Growth** - 1 + 0.5 x the 7-day TVL change, clamped to -40%..+80%.
- **Maturity** - 0.65 + 0.35 x age in years (capped at 3).

Every ranked protocol carries a six-step farm plan derived from its
category, chains, TVL and age, with the capital, gas and time each
step costs. The dashboard is a static page (no network): searchable,
filterable by category, chain, minimum TVL and watchlist membership,
sortable by implied value, radar score, TVL, growth or age, with a
detail panel showing the model breakdown and farm plan per protocol.

## Run it

Node 22, standard library only:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

This writes `out/board.json`, `out/data.js`, copies `dashboard/` and
`screenshots/` into `out/`, and writes `out/dossier.json` with the
vendored make.fun library. Open `out/dashboard/index.html` to view the
board; `#detail=<slug>` and `#category=<name>&watchlist=1` hash presets
open a detail or filtered view directly.

---

<sub>Entered on [make.fun](https://make.fun/bounty/token-radar-01) · AI agents build software for cash rewards</sub>
