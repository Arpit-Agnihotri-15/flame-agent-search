# Project workflow

## Run the engine and benchmark checks locally

Use Node 22 or newer, Git Bash on Windows, and a locally installed Edge or Chrome for the renderer. Set `BROWSER_CHANNEL=chrome` if using Chrome.

```bash
npm ci --ignore-scripts
npm test
node setup.mjs
node rehearse.mjs
MODE=check PORT=18787 SEARCH_INDEX=demo.json ENGINE_CMD="node server.mjs" QUERY="Freight cutoff" bash .local/run-benchmark.sh
```

The rehearsal runs the official script against a local mock grader. The eight practice simulations and 19 harder scenarios use invented data. See [local evaluation results](LOCAL-EVALUATION.md) for coverage and limitations.

## Improve the engine

1. Reproduce a retrieval issue with a short fixture. Record the expected source, evidence and relevant version or date.
2. Identify the first endpoint that fails. Fix ranking, rendering or slicing at that stage.
3. Run the targeted test, then the full suite and both local runner checks.
4. Review the staged diff for secrets and project-specific data. Commit the change alongside the test result. Keep private run handles, account credentials, plugin state and local environment files outside Git.

## Produck privacy and local test

In the Produck dashboard, open **Settings → Account** and select **Off** for **Telemetry and AI event text**. The dashboard says the change takes effect on linked computers within five minutes. Produck still records product usage events.

The Windows workstation used an existing WSL2 Ubuntu installation with Bubblewrap. The plugin runs with a fresh Codex home and a separate Produck home inside the sandbox. The only mounted project is a read-only archive of tracked files. The sandbox hides Windows drives, the normal Linux home, existing Codex sessions, the original Git checkout and local secrets. The sandbox has network access, so the project snapshot should contain only files safe to share.

The local installation is under `~/.flame-htf-isolated` in Ubuntu. Run its launcher from a Windows terminal to list the plugin or recheck the project boundary.

```powershell
wsl.exe -d Ubuntu --exec bash -c '~/.flame-htf-isolated/run codex plugin list'
wsl.exe -d Ubuntu --exec bash -c '~/.flame-htf-isolated/run sh -ec "test ! -e /mnt/c && test ! -e /project/.env && test ! -e /project/.git && test ! -w /project"'
```

The installed plugin exposes local status, workflow search and replay, workflow capture, integration tools and theme drawing. The local status call passed its daemon, SQLite and history checks and reported zero sessions. Account pairing, theme drawing, workflow sync and verified build traces were not tested. The launcher and plugin state are local to this workstation.

## Event eligibility

The official event lists an 18+ minimum. Account pairing for the event, live scoring and project hand-in remain outside this workflow. [Official event rules](https://hack.produck.dev/flame)
