# Flame Agent Search

Flame Agent Search is a local HTTP search engine for coding agents. It ranks candidate sources, previews page structure, and returns a targeted evidence slice. Ranking can account for role and freshness. The engine can render dynamic pages and preserve source structure such as table headers and links to related evidence.

## Demo script

1. Open the local demo with the fictional river freight index and ask, “How early do I need to book freight?”
2. Send `Freight cutoff` to `POST /find`. Show that the River freight operating guide ranks first.
3. Pass the returned source URL and query to `POST /inspect`. Show the Booking cutoff section and its slice ID.
4. Pass the URL and slice ID to `POST /open`. Read the returned evidence, “Book at least 45 minutes before departure.” Show the source URL from the preceding calls.
5. Close by identifying this as a local fixture demonstration. Keep the recording under three minutes.

## Evaluation and Produck usage

We used the Produck runner for local checks and hosted practice. Our third practice run solved 4 of 20 tasks, including three financial statements and an authenticated forum question. We then expanded the local document collection. The newer build passed 56 regression tests and 25 evidence retrieval checks locally and has not been graded. The demo uses fictional data. We claim no verified plugin build trace.

Repository: https://github.com/Arpit-Agnihotri-15/flame-agent-search
