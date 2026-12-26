# Hosted practice

| Run | Solved | Median reply tokens | Solved task |
| --- | --- | --- | --- |
| Original | 1/14 | 703 | B3-5 |
| Local public index and login detection | 1/14 | 1023 | B4-1 |
| Focused excerpts, financial ranking and same-origin previews | 4/20 | 599 | A1-07, A1-08, A7-06, B4-1 |

The third run added six tasks. All four passes were among the original 14. See [HANDOVER.md](HANDOVER.md) for task-level failures, the expanded local catalog and how to reproduce the checks. The latest local build has not been graded.

In the first run, eight tasks used 4 to 12 reply tokens. In the original configuration, a request without a search URL, local index or enabled provider returned no results. In the second run those tasks returned substantially more text. Both court tasks received wrong_source. The mobile kitchen task received wrong_order. Ten other tasks received missing_fact. These are grader labels. They do not identify the required URLs, passages or exact ordering.

## Reproduce local retrieval

After npm ci --ignore-scripts and node setup.mjs, run node build-index.mjs from the repository root. The builder downloads the public documents listed in catalog.json, parses PDF pages and HTML, and writes .local/public.json. The catalog is curated around the published practice topics. It is not a general web search provider. Rebuild it to refresh the snapshots. Neither snapshots nor private runner logs belong in the source archive.

In Git Bash, launch with SEARCH_INDEX=.local/public.json SEARCH_ENRICH=1 node server.mjs. Requests containing source.search_url still use the supplied live search service. Optional enrichment previews up to ten same-origin links with three workers and a shared 5.5 second timeout. It skips authenticated requests. SEARCH_METRICS=1 prints endpoint, response size or count and warning codes only. The official runner separately prints private result links, so keep its output private.

Run node --test --test-concurrency=1 and node rehearse.mjs for local verification. Run node evidence-check.mjs after building the public index to check source and first-section patterns. The rehearsal uses synthetic documents and cannot predict a hosted grade.
