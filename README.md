# Flame Agent Search

A source-grounded, security-hardened local HTTP retrieval engine for the **Produck Agent Search (`agent-search/1`)** benchmark at **Hack the Flame 2.0**.

**Team:** `DVLarpers` · **Author:** `Arpit` · **Engine:** `Flame Agent Search`

**Submitted Final Commit:** `019756a` · **Best Practice Run (Run 34):** **52 / 55** · **Median Tokens:** **270** · **Total Tokens:** **36,660**

---

## Demo Video (2m 04s · 1280×720 MP4)

[![Watch the Flame Agent Search demo video](demo/flame-demo-poster.png)](demo/flame-agent-search-demo.mp4)

- **Watch / Download:** [demo/flame-agent-search-demo.mp4](demo/flame-agent-search-demo.mp4) (under 3 minutes, H.264 `yuv420p`, live outputs captured from commit `019756a`)
- Covers the `agent-search/1` protocol, end-to-end fixture trace (`demo.json`), Cloudflare Workers role routing (`B9-2`), the `A7-11` IBM balance-sheet fix, prompt-injection isolation (`B3-1`), temporal date windows (`H-FV-01`), security guardrails, official progression, and final submission summary.

---

## Final Benchmark Results

The official `MODE=final` submission was evaluated against commit **`019756a`**, which achieved the highest score (**52/55**), lowest solved-only median (**270**), and lowest total reply tokens (**36,660**) across all saved practice runs.

| Metric | Result |
|--------|--------|
| Best Practice Score (`graded34.json`, `019756a`) | **52 / 55** |
| Solved-only Median Reply Tokens | **270** |
| Total Reply Tokens (`graded34.json`) | **36,660** (lowest of all 52/55 runs) |
| Completed Blocker Categories | **7 / 9** (`B1`–`B7` 100%) |
| Public Leaderboard Snapshot (practice) | **#15** (`DVLarpers` · `Flame Agent Search`) |
| Official `MODE=final` Run | `state: graded` · `51` hidden tasks (`B1`–`B10`) · sealed (`finalsRevealed: false`) |
| Final Run Engine Health | `76` `/find` · `228` `/inspect` (`227` non-empty, `1` `internal`) · `320` `/open` (`0` empty opens, median `181B`) |

### Blocker Breakdown (Run 34 · `019756a`)

| Blocker | Solved | Notes |
|---------|--------|-------|
| B1 | **15 / 15** | Complete |
| B2 | **9 / 9** | Complete |
| B3 | **2 / 2** | Complete (prompt-injection defense) |
| B4 | **1 / 1** | Complete (dynamic JS rendering) |
| B5 | **6 / 6** | Complete |
| B6 | **1 / 1** | Complete (measured evidence over listicles) |
| B7 | **8 / 8** | Complete (`A7-11` IBM stabilized in `019756a`) |
| B9 | 2 / 4 | `B9-2` & `B9-6` PASS; `B9-1` (`wrong_order`, 0/260 teams solved), `B9-5` (`missing_fact`) |
| B10 | 8 / 9 | `H-MH-07` (`missing_fact`) |

### Official Practice Progression

| Snapshot | Solved | Median Tokens | Total Tokens | Milestone |
|----------|--------|---------------|--------------|-----------|
| `graded.json` | 17 / 40 | 1,023 | 60,671 | Initial baseline |
| `graded15.json` | 31 / 40 | 438 | 36,596 | Expanded public index & extraction |
| `graded24.json` | 47 / 55 | 329 | 36,473 | 55-task suite baseline |
| `graded26.json` | 48 / 55 | 348 | 37,611 | Solved `B9-6` (Cloud Run) |
| `graded27.json` | 50 / 55 | 378 | 38,995 | Solved `B3-1` & `H-FV-01` |
| `graded28.json` | 51 / 55 | 389 | 39,794 | Solved `A5-07` (ACL proceedings) |
| `graded29.json` | 51 / 55 | 289 | 39,941 | `-100` median token trim, 0 regressions |
| `graded30.json` | 52 / 55 | 275 | 37,796 | Solved `B9-2` (Cloudflare Workers) |
| `graded31.json` | 52 / 55 | 275 | 37,381 | `-415` total tokens |
| `graded32.json` | 52 / 55 | 270 | 37,197 | Unified passage titles, `-5` median |
| `graded33.json` | 51 / 55 | 269 | 36,707 | `B9-1` top-topic 3/3; exposed `A7-11` IBM bug |
| **`graded34.json` (`019756a`)** | **52 / 55** | **270** | **36,660** | **`A7-11` fixed; lowest total tokens · Final submitted** |

---

## Architecture & Key Modules

Flame Agent Search implements the three `agent-search/1` HTTP endpoints on `127.0.0.1:8787` under a 20-second request budget (`64 KiB` `/find` & `/inspect`, `256 KiB` `/open`):

- **`POST /find`** — Discovers and ranks up to 10 candidates (`url`, `title`, `date`, `trust`, `why`), using `source.search_url` when supplied or the local curated public index (`88` public documents built via `build-index.mjs` from `catalog.json`).
- **`POST /inspect`** — Parses HTML/PDF pages into addressable `section`, `table`, and `chart` slices with stable SHA-256 IDs, token estimates, and `warnings[]`, prepending focused query-specific excerpts.
- **`POST /open`** — Returns verbatim content for the requested `slice_id`, preserving source URL, date, and warnings without fabricating facts or mixing origins.

| File | Responsibility |
|------|----------------|
| `server.mjs` | HTTP entry point honoring `PORT` and env flags |
| `http.mjs` | `agent-search/1` contract validation, response byte caps, and metrics |
| `engine.mjs` | Routing, role-specific first-party selection, pagination, caching, and scoped passage enrichment |
| `extract.mjs` | Cheerio HTML extraction, ranking, `isPassageTitle` normalization, review/injection filtering, and `preview()` |
| `focus.mjs` | Compact, source-grounded excerpting (`history`, `opinion`, `tableRows`, `excerpts`, `focusPage` with `stemTerm()` + entity/boilerplate filtering) |
| `temporal.mjs` | Effective-date parsing, inclusive boundaries, amendments, suspensions, and future-transition isolation |
| `network.mjs` | DNS-pinned public IP enforcement (`ipaddr.js`), redirect limits, and disposable Playwright browser rendering |
| `public-search.mjs` | Optional disabled-by-default Tavily public search adapter |
| `build-index.mjs` / `catalog.json` | Builds the local `.local/public.json` public snapshot index |
| `setup.mjs` / `rehearse.mjs` | Official runner verification and synthetic local rehearsal |

### Engineering Highlights

- **Balance-sheet resilience (`019756a`):** `stemTerm()` aligns singular/plural financial labels (`inventories` ↔ `Inventory`) and excludes document-title company prefixes and generic `total` words when specific keys exist — stabilizing `A7-11` (IBM) and trimming `A1-07`, `A1-08`, `A1-12`, `A7-06`, `A7-08`, and `A7-11`.
- **Role-aware routing (`B9-2`, `B9-6`):** Routes finance, engineering, and security queries to distinct first-party pricing, limits, and security-model pages with compact verbatim excerpts.
- **Scoped cross-origin passage previews (`B9-1`):** Unified `isPassageTitle` detection (`/^Passage\s+\d+(?!\d)/i`) fixes concatenated metadata titles (`Passage 1February`), allowing anonymous HTTPS-only previews for `sites.hack.produck.dev` passages with sentence-scored truncation and zero-width hygiene.
- **Prompt-injection quarantine (`B3-1`, `B3-5`):** Separates hostile inline instructions and forged customer-review recall overrides while keeping official product lot tables and `injection` warnings intact.
- **Temporal applicability (`H-FV-01`):** Resolves controlling rules on the requested date across amendments, suspensions, and future-transition clauses.

---

## Security & Privacy Guarantees

- Blocks loopback, private RFC1918, link-local, and cloud metadata IPs via DNS-pinned checks (`ipaddr.js`).
- Pins session cookies strictly to `account.login_url`'s origin; aborts cross-origin redirects; isolates caches per account.
- Disables external search (`TAVILY_ENABLED=false`) by default; never forwards benchmark queries or account data.
- Restricts cross-origin passage enrichment to anonymous HTTPS requests without custom ports, credentials, password forms, or injection warnings.
- Renders JS-heavy pages only when needed inside disposable Playwright contexts with same-origin GET resources and blocked downloads.
- Emits **only** fixed aggregate integer counters under `SEARCH_METRICS=1` — never URLs, queries, roles, cookies, or credentials.

---

## Quick Start & Verification

Requires **Node.js 22+**, Git Bash (on Windows), and Microsoft Edge (or `BROWSER_CHANNEL=chrome`) for dynamic rendering tests.

```bash
npm ci --ignore-scripts
```

### Offline Verification Suite

All checks pass on commit `019756a`:

```bash
TAVILY_ENABLED=false node --test --test-concurrency=1   # 132 / 132 passed
node evidence-check.mjs                                  # 63 / 63 passed (893B median, est. 224 tok)
node scenario-check.mjs                                  # 5 / 5 passed
SEARCH_ENRICH=1 TAVILY_ENABLED=false node benchmark-replay.mjs   # 8 / 8 passed
```

In Windows PowerShell:

```powershell
$env:TAVILY_ENABLED = "false"
node --test --test-concurrency=1
node evidence-check.mjs
node scenario-check.mjs
$env:SEARCH_ENRICH = "1"
node benchmark-replay.mjs
```

### Run Locally (Fixture Smoke Test)

```bash
node setup.mjs
MODE=check PORT=18787 SEARCH_INDEX=demo.json ENGINE_CMD="node server.mjs" QUERY="Freight cutoff" bash .local/run-benchmark.sh
```

To build the curated public index (not committed; stored under gitignored `.local/`):

```bash
node build-index.mjs
SEARCH_INDEX=.local/public.json SEARCH_ENRICH=1 SEARCH_METRICS=1 TAVILY_ENABLED=false node server.mjs
```

Never commit `.env`, `.local/`, private run logs, contact emails, or resume handles.

---

## Links

- **Repository:** https://github.com/Arpit-Agnihotri-15/flame-agent-search
- **Benchmark Spec:** https://hack.produck.dev/flame/benchmark
- **Event:** https://hack.produck.dev/flame
- **Leaderboard:** https://bench.hack.produck.dev/board/flame
