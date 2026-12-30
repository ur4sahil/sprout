# The photo marker (plan section 21, W6)

The home Mac reads photos of finished worksheets with a vision model in Ollama. It has no public address and nothing
at home is opened up: it opens one WebSocket **out** to Sprout's server and waits. When a grown-up sends photos of a
sheet, the server rings that socket (`job`), and the marker claims jobs over HTTPS until none are left. It never
polls. When it connects it claims once, for any job sent while the Mac was asleep. When a job was left half read (the
Mac slept or restarted), the server says when it can be claimed again, and the marker asks once at that time.

For each job it sends every photo to the model with a prompt built from the job (each question's number, its answer
form and the marks it can hold; never the answers), puts the pages together and posts what was read. The server then
deletes the photos at once; photos not read within a day are deleted anyway. The app compares the readings with its
own answer key and saves the marks. A question read as `unclear`, or not read, stays not marked: a
grown-up settles it.

## What it needs

- Node 22 or later (it uses Node's built-in `WebSocket`). No packages.
- Ollama at `http://localhost:11434` with the model: `ollama pull qwen2.5vl:3b`.
- The key: the same value as the Worker's secret `MARKER_KEY` (at least 32 characters). Make one with
  `openssl rand -hex 32`, set it on the Worker with `npx wrangler secret put MARKER_KEY` (and
  `npx wrangler secret put MARKER_KEY -c wrangler.staging.jsonc` for the test copy), and keep it only on the Mac.

## Run it by hand

```sh
MARKER_SERVER=https://<the app's address> MARKER_KEY=<the key> node scripts/marker/marker.mjs
```

Optional: `OLLAMA_URL` (default `http://localhost:11434`) and `MARKER_MODEL` (default `qwen2.5vl:3b`).
It logs to the terminal: connecting, each ring, each job and anything that failed. When the connection drops it tries
again after 1 s, then 2, 4 and so on up to a minute. It pings the server every 30 seconds to keep the socket open,
and opens a new one when pings go unanswered for over a minute. A photo the model cannot read is tried 3 times, then
the job is reported as failed, so the grown-up sees it and can mark by tapping. When Ollama itself is not answering (not
running, or without the model), nothing is failed: the photos wait on the server, and the marker tries again every
minute until Ollama is back. After a change to these files, copy the whole folder to the Mac and restart the marker.

## Keep it running (launchd)

1. Copy `com.sprout.marker.plist.example` to `~/Library/LaunchAgents/com.sprout.marker.plist`.
2. Replace each `PLACEHOLDER` (the path to `node` from `which node`, this folder, the app's address, the key, your
   home folder for the log).
3. `launchctl load ~/Library/LaunchAgents/com.sprout.marker.plist`
4. The log is `~/Library/Logs/sprout-marker.log`. To stop: `launchctl unload ~/Library/LaunchAgents/com.sprout.marker.plist`.

## The parts

- `marker.mjs`: the connection, claiming, Ollama and posting results.
- `drain.mjs`: claiming, reading and sending jobs, and what each failure means; tested in
  `tests/scripts/markerDrain.test.ts`.
- `read.mjs`: pure functions, tested in `tests/scripts/marker.test.ts`: `buildPrompt`, `extractJson` (the model's
  JSON, even with words or a code fence around it), `parseReadings` and `mergePages`.
