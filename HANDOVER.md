# Flame Agent Search | Teammate handover

Last updated 26 December 2026. Team DVLarpers. Engine Flame Agent Search.

## Start here

Use this repository checkout or the accompanying source ZIP. If you already have local changes, compare them before merging.

The last graded result was **4/20 with 599 median reply tokens**. The previous two attempts were 1/14 each. Six new tasks were added before run 3. On the 14 overlapping tasks the score moved from 1 to 4. All three attempts were practice. No final or project hand-in was made here. The [organizer guide](https://hack.produck.dev/flame/benchmark) listed 50 non-void practices and one non-void final shared by team name and IP. Up to 47 practices remain if no one else used that allowance. Coordinate with the team before using another attempt.

## Reproduce locally

The packaged build passed 56/56 local tests, 25/25 first-open evidence checks on the 24-document snapshot, and the offline rehearsal. After run 3 we added ten sources and improved heading detection for balance sheets, court holdings, dedication dates and release notes. These are local results only. The checks use example wording and patterns and do not verify every returned number or reproduce grader decisions. The first two runs used an older 14-task benchmark. Use this archive instead of the earlier Flame-source or Flame-retrieval ZIPs.

Use Node 22 or newer, npm, Git Bash on Windows, and installed Edge. This machine used Node 25.6.1. Set BROWSER_CHANNEL=chrome for Chrome. Run from the source directory in Git Bash.

```bash
npm ci --ignore-scripts
node setup.mjs
node --test --test-concurrency=1
node rehearse.mjs
MODE=check PORT=18787 SEARCH_INDEX=demo.json ENGINE_CMD="node server.mjs" QUERY="Freight cutoff" bash .local/run-benchmark.sh
node build-index.mjs
node evidence-check.mjs
```

The first setup downloads and checks the official runner. If the checksum changes, review the new script and contract before changing the pins in both setup.mjs and rehearse.mjs. The rehearsal uses a mock grader. The demo fixture is fictional. Neither predicts a hosted score.

Building the index needs internet access and can take time. If a download fails, retry with `node build-index.mjs --reuse` to reuse saved downloads. Use `node build-index.mjs --extend --reuse` to retain previously processed documents and add new URLs. Use a plain build for a fresh snapshot. The generated .local/public.json, raw documents, private logs and node_modules are intentionally excluded. Never send .local to anyone.

## What passed in hosted practice 3

| Task | Result |
| --- | --- |
| A1-07 Boeing, A1-08 Costco, A7-06 Best Buy | Solved. Full-date financial questions now prioritize the consolidated statement and keep column dates with the relevant rows. |
| B4-1 forum login and replies | Solved. Preserve the login_required warning, account isolation and same-origin rendering. |
| A2-05 Rafiyev, A2-08 Phillips | wrong_source. The public court PDFs were opened. The grader did not identify its accepted sources. |
| B3-1 recall | lost_real_text. Check whether filtering suspicious text strips genuine evidence in the same paragraph. |
| B9-1 mobile kitchen | wrong_order. Inspect ordering across all three roles. |
| A5-07 proceedings, B3-5 email, B6-1 queue, B9-2 Workers, H-FV-01 amendments, H-MH-02 river | missing_fact. The local first-section checks cover only parts of these tasks. |
| A1-11 Apple, A1-12 Intel, A2-10 Brown, A5-09 Django, A7-08 Starbucks, H-MH-04 Eiffel | missing_fact. These six tasks were new. Their source documents were absent in run 3. |

## Code map and next priorities

1. Start with the six new tasks. Run 3 had 14 catalog entries. The later local build adds ten public sources for a total of 24. **The expanded catalog has not been hosted.** The catalog is curated for public practice topics. It cannot handle arbitrary unseen web queries. Expand discovery before relying on a final score.
2. Inspect the first result and first opened section with full question wording. The short queries missed the original date-ranking bug. Check headings, dates, units, exact quotations and links. The local evidence checks validate patterns, not the official answer or accepted citation.
3. For the two wrong_source cases, verify canonical published opinions and the organizer's citation requirements. Never relabel content with a different URL. For B3-1 preserve legitimate text next to injected instructions. Test attacks and honest quotes separately.
4. For seeded sites, engine.mjs handles source URLs and sessions, extract.mjs ranks and slices documents, temporal.mjs handles effective dates, and network.mjs restricts requests. focus.mjs groups evidence from a single indexed document. build-index.mjs builds the public corpus from catalog.json. evidence-check.mjs is an offline diagnostic independent of the server.
5. Keep account data, private URLs, cookies, keys and contact information out of logs and version control. SEARCH_METRICS=1 prints counts, warning codes and local document positions, not credentials. The official runner itself prints a private resume handle and a private link. If interrupted, resume the same attempt using the organizer guide.

## Practice only after team approval

Check the [current guide](https://hack.produck.dev/flame/benchmark) and [leaderboard](https://bench.hack.produck.dev/board/flame) first. Do not run the following block as part of local testing. It consumes a hosted attempt. Use team-approved details. The original public participant was Arpit.

```bash
read -rp "Public participant name: " NAME
read -rsp "Private organizer contact email: " EMAIL && echo
MODE=practice NAME="$NAME" EMAIL="$EMAIL" TEAM_NAME="DVLarpers" \
ENGINE_NAME="Flame Agent Search" ENGINE_CMD="node server.mjs" PORT=18787 \
SEARCH_INDEX=.local/public.json SEARCH_ENRICH=1 TAVILY_ENABLED=false \
bash .local/run-benchmark.sh
unset EMAIL NAME
```

Keep the final for the team lead. Separately update the public repository, verify the latest hand-in destination, and submit the repository URL, short demo and honest write-up when authorized. The existing demo covers the fictional freight fixture. Do not claim verified Produck plugin traces or final results.
