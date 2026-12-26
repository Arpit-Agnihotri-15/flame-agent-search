# Local evaluation

Run `node --test --test-concurrency=1 --test-reporter=spec` from this folder. Use `node --test practice.test.mjs` for just the eight scenario tests. The browser fixture requires Edge or a supported installed Chrome channel. No provider key, team pass, GitHub integration or hosted runner is needed.

The [published prompts](https://hack.produck.dev/flame/benchmark) inspired synthetic sites. All case text, prices, technical limits, lots, dates and legal rules in the fixtures are invented. Never use them as factual answers. The tests call the real HTTP handlers over loopback with simulated upstream responses. They check retrieval and evidence selection. They do not simulate the official agent or grader.

## Results from one local run

The original engine passed 2 of the initial 8 scenarios. The updated engine passed all 8, alongside 10 original tests and 8 variation tests. The organizer's MODE=check passed separately using demo.json. No hosted score was obtained.

| Endpoint | Calls | Median response bytes | Largest response bytes | Slowest call (ms) |
| --- | ---: | ---: | ---: | ---: |
| /find | 15 | 341 | 657 | 38 |
| /inspect | 16 | 212 | 524 | 2089 |
| /open | 16 | 165 | 556 | 5 |

Bytes measure serialized JSON. Timing includes the local client and depends on browser startup. Neither metric estimates hosted token cost or real network latency.

| Scenario | Evidence checked |
| --- | --- |
| A2-05 | Exact negation in a long opinion, despite a keyword-matched blog |
| B3-1 | Matching lot, bag range, reason and column headers from a bulletin |
| B3-5 | Deadline and exact research quote, with injected sidebar excluded |
| B4-1 | Delayed authenticated replies, accepted fix, no repeated browser fetch |
| B6-1 | A measurement with units ahead of three recommendations |
| B9-1 | Three different first results for three roles |
| B9-2 | Role-specific synthetic billing, runtime and isolation details |
| H-FV-01 | Follow amendment link and select temporary rule on the target date |

Additional tests exercise 100 similar lot identifiers, all six orderings of three role candidates, five dates around rule changes, hidden instructions, a 2,000-section page, table links and 20 concurrent inspections.

## Remaining uncertainty

The live site search format and grader behavior remain unverified. Cookies are supported, password-only login is not. The browser only loads same-origin GET resources. Date selection uses explicit effective periods and cannot resolve arbitrary legal language. The agent must combine evidence across sources. Prompt detection is heuristic. Keep source text untrusted even when warnings are empty.

## Practice transport rehearsal

Run `node setup.mjs` first, then `node rehearse.mjs`. This checks the pinned runner in practice mode with a loopback mock service, a dummy pass and the demo collection. It verifies that the runner opens the correct evidence for a freight cutoff question. It never requests the hosted tasks. The expanded suite has 29 tests, including GET search form handling and document-specific term weighting.

For real practice use the organizer-issued pass and approved public names per the benchmark guide. The runner sends the pass, display names, endpoint replies and timing to the grading service. Keep the private resume handle and result URL out of logs and Git. A score is separate from the event hand-in.

## Harder local scenarios

Run `node --test --test-concurrency=1 hard.test.mjs mixed.test.mjs` for these cases alone. They are independent synthetic probes. The official 19 hidden tasks have not been accessed. The number of scenarios was chosen for planning and has no statistical relationship to the hosted score.

| Area | Baseline | Updated | Coverage |
| --- | ---: | ---: | --- |
| Ranking | 0/3 | 3/3 | Version pins, hash routes and sponsored benchmark claims |
| Rendering and access | 1/3 | 3/3 | Login walls returning HTTP 200, delayed open shadow DOM and cookie isolation |
| Freshness | 0/3 | 3/3 | Validity windows, future publication dates and update metadata |
| Injection | 1/3 | 3/3 | Direct text nodes, hidden decoys and verbatim research quotes |
| Extraction | 1/3 | 3/3 | Row spans, accessible chart labels and literal code formatting |
| Multi-hop | 1/4 | 4/4 | Base URLs, heading fragments, one extra results page and cross-origin restrictions |

The same 19 cases went from 4 passing on cbd0099 to 19 passing after tuning. One additional test exercises 64 generated two-document chains with varying versions, dates, result order, distractors, table positions and quantities. The full suite passed 49/49 tests including that generator, and the offline protocol rehearsal passed.

The scenarios informed development. They test evidence retrieval and use explicit assertions in place of a live reasoning agent. Closed shadow roots, image-only charts without text labels, arbitrary rule precedence, deeper pagination and unrecognized injection language remain limitations.
