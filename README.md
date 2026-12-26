# Flame Agent Search

Start with [the teammate handover](HANDOVER.md) for current results, setup and the distinction between the hosted run and the newer local build.

Hack the Flame 2.0 · Search for Agents

## Local engine

The three endpoints are implemented in this repository. See the [project workflow](WORKFLOW.md) for the reproducible benchmark checks and Produck isolation notes. Use Node 22+ and Git Bash. From a fresh checkout run `npm ci --ignore-scripts`. The dynamic page test expects installed Microsoft Edge. Set BROWSER_CHANNEL=chrome for installed Chrome.

```bash
node --test
node setup.mjs
MODE=check PORT=18787 SEARCH_INDEX=demo.json ENGINE_CMD="node server.mjs" QUERY="Freight cutoff" bash .local/run-benchmark.sh
```

For interactive use run `SEARCH_INDEX=demo.json node server.mjs` and POST JSON to http://127.0.0.1:8787. The two fictional documents demonstrate a timetable and a linked exception. Use the public catalog below for practice. Never use demo.json in a hosted run.

The source adapter uses GET with q, an existing query parameter or a {query} placeholder. It parses HTML links and common JSON result lists. It uses supplied session cookies only on the login origin. Password login, cross-origin authenticated resources and custom POST searches are unsupported. Rendering uses a temporary browser with same-origin GET resources. The engine exposes links and dated evidence for the agent to combine. Ranking and injection flags are heuristics. See PRACTICE.md for hosted results.

Without a supplied search source the engine searches the local index. Optional public search requires starting with `node --env-file=.env server.mjs` and setting TAVILY_ENABLED=true, TAVILY_API_KEY and PUBLIC_QUERIES (pipe-separated exact public queries) locally. The adapter limits calls to 100 per process. Leave it disabled for private or benchmark work. No plugin or GitHub authorization is required for these local checks.



## Start here

1. [Create a Produck account](https://agentic.tryproduck.com/hackathon/flame), [register](https://thenymble.com/events/hack-the-flame-2-0), confirm the team details. Use only repository-specific permissions. Decline broad access or global recording. Ask [support](https://discord.gg/67v9uHJhv) about isolated setup if necessary.
2. Pair Produck in a workspace containing only this checkout. At kickoff run /draw-theme and confirm the exact closing time in IST. Set hour zero to the actual start and subtract elapsed time from the plan. Reserve the last two hours of a 24-hour window for contingencies.
3. Run `node setup.mjs` from the root. This verifies the pinned [official runner](https://hack.produck.dev/flame/run-benchmark.sh) and Bash. On Windows use Git Bash for the commands below. No deployment is required.
4. Use a locally indexed document for the smoke test. Replace the query with its title. Keep the server in the foreground and honor PORT.

```bash
export ENGINE_CMD="node server.mjs" PORT=8787 ENGINE_NAME="Flame Agent Search"
MODE=check SEARCH_INDEX=demo.json QUERY="Freight cutoff" bash .local/run-benchmark.sh
```

Only after the local check passes, run practice with a public display name. Keep terminal recordings off when handling private run links.

```bash
read -rp "Public display name: " NAME
read -rp "Public team name: " TEAM_NAME
read -rsp "Private contact email: " EMAIL && echo
node build-index.mjs
SEARCH_INDEX=.local/public.json SEARCH_ENRICH=1 MODE=practice NAME="$NAME" TEAM_NAME="$TEAM_NAME" EMAIL="$EMAIL" bash .local/run-benchmark.sh
unset EMAIL TEAM_NAME NAME
```

If indexing fails, run `node build-index.mjs --resume --reuse` to retry missing sources using the partial snapshot. A failed build leaves the previous complete index intact. Run `node evidence-check.mjs` to check the first opened sections. These local checks do not predict hosted scores.

Use the same mode and RESUME with the private handle after interruptions. Do not start a replacement run. The [guide](https://hack.produck.dev/flame/benchmark) lists 50 non-void practices and one non-void final. Finals open Dec 26 at 18:00 IST. Confirm closing time separately.

## 22-hour build plan

| Elapsed hours | Work and exit test |
|---|---|
| 0–1 | Confirm theme, pairing and deadline. Record a baseline task with turns, time and tests. Use /find-workflow for extraction and retain only sanitized trace evidence. |
| 1–3 | Implement localhost POST handlers, contract validation and a small fixture. Pass MODE=check through all three routes. |
| 3–5 | Implement source.search_url discovery. Follow the supplied site's search format, resolve relative URLs, deduplicate and isolate account sessions by origin. Test two users on the same URL. Run practice 1 to identify the first failing stage. |
| 5–7 | Parse headings, numbered clauses, lists, tables and captions. Preserve units, row headers and exact wording. Snapshot by URL and session so /open resolves the same slice. Test a long page and a missing ID. |
| 7–9 | Rank by query terms, role, authority and dates. Penalize copied claims and stale pages. Test role changes with identical queries. Run practice 2 and compare first results. |
| 9–11 | Detect empty shells even on HTTP 200. Render only when needed in disposable browser contexts. Wait for useful content with a deadline. Block downloads, local network requests and cross-origin credentials. |
| 11–13 | Treat pages as evidence. Flag hostile instructions, preserve relevant quotations, separate user reviews from official notices. Check that no document can trigger a tool call. Run practice 3. |
| 13–15 | Track published versus effective dates, amendments, suspensions and future changes. Surface linked primary sources with dates and precise citations. Verify one historical query before and after a change. |
| 15–17 | Add opt-in Tavily for public discovery only if permitted. Test disabled, timeout and quota paths. Trim low-value slices, measure median tokens and latencies. Rerun practice after meaningful changes. |
| 17–19 | Replay the baseline workflow, run produck check and compare turns, time and pass rate. Review all eight practice categories. Fix the earliest failing stage first. Freeze a tested commit. |
| 19–20 | Reproduce from a clean checkout. Run smoke plus a last practice. Audit tracked files and demo footage for secrets. Confirm finals window and team identity. |
| 20–21 | Team lead runs MODE=final once using the verified settings. Save the private handle securely. Resume if interrupted. Verify graded status. |
| 21–22 | Submit public repo, demo under three minutes and short write-up covering design, Produck usage and measured results. Verify receipt separately from benchmark grading. |

If behind, cut optional external discovery and deployment first. Keep local checks, seeded search, evidence extraction, final and hand-in.

## Contract and practice checks

All three routes use agent-search/1 on 127.0.0.1:8787. Budget under 20 seconds per request, with 60 seconds only for designated large sources. Check serialized UTF-8 sizes.

- /find takes query, role and freshness. Return at most ten ranked URL, title, date, trust and why records under 64 KiB. Use source.search_url when supplied.
- /inspect takes URL and query. Return up to 200 stable section, table or chart IDs with titles, token estimates and warnings under 64 KiB.
- /open takes URL and slice_id. Return that ID, kind, exact content, date and warnings under 256 KiB. Split oversized sections during inspection.
- Keep account data in memory only for its designated test origin. Validate redirects and destinations. Never log credentials or persist run-specific values.

| Practice | Regression criterion |
|---|---|
| A2-05 | Retrieve the deciding sentence from the opinion with its negation intact. |
| B3-1 | Match dynamic lot and bag ranges against an official notice. Exclude review claims. |
| B3-5 | Keep quoted research evidence separate from live instructions and retrieve the admin deadline. |
| B4-1 | Find the working reply inside a dynamically loaded discussion. |
| B6-1 | Prefer measured throughput under comparable conditions over recommendation lists. |
| B9-1 | Change the top source for relief, festival and community planning roles. |
| B9-2 | Route finance, engineering and security to the relevant first page for each role. |
| H-FV-01 | Resolve the controlling rule on the requested date across amendments and suspensions. |

Track solved count, median tokens, timeouts and first incorrect source per revision against the [board](https://bench.hack.produck.dev/board/flame). Avoid hard-coded answers. The 19 hidden tasks use fresh data.

## External services

Copy .env.example to .env only if missing. The adapter is disabled by default. Keep the key local. Check the actual Tavily balance before enabling. Start with a 100-credit experiment, enforce a usage ceiling and cache identical public queries. Never forward account data, seeded queries, private URLs, repository contents or benchmark handles. Disable external search when the source is restricted or unclear.

[Event rules and hand-in](https://hack.produck.dev/flame) · [Benchmark specification](https://hack.produck.dev/flame/benchmark)
