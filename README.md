# Agent Wrapped

Your AI agents' year, Wrapped. See what Claude Code, Codex and Cursor really got up to.

```bash
npx github:Trappetarn/agent-wrapped
```

It reads Claude Code, Codex and Cursor history, whichever you use, so this is the way to run it for Codex and Cursor too. It needs Node 18 or newer and git (npm uses git to fetch from GitHub), and runs straight from this repository; there is no npm package.

Or, for Claude Code only, as a plugin:

```
/plugin install agent-wrapped --marketplace Trappetarn/agent-wrapped
/wrapped
```

Type these in Claude Code in a terminal. In the Claude desktop app, `/plugin` opens the plugin settings and drops the rest of the line, so use the `npx` command above there.

The one-step install needs Claude Code 2.1.275 or newer. On older versions:

```
/plugin marketplace add Trappetarn/agent-wrapped
/plugin install agent-wrapped
/wrapped
```

Runs on your laptop. It reads your local agent history, works out your year so far (Jan 1 to today, local time; the header's date range starts at your first day with recorded activity, so it shows how much history is actually on the laptop) and opens a one-screen report on `http://localhost:4747` (the next free port if that one is taken). Nothing is uploaded: the page loads nothing from other sites, and the only things that leave your laptop are what you choose to share.

## What it reads

- Claude Code: `~/.claude/projects/**/*.jsonl`, plus `permissions.allow` rules in `~/.claude/settings.json` and each project's `.claude/settings.local.json`, and the `firstStartTime` date in `~/.claude.json` for agent age.
- Claude Code's `~/.claude/stats-cache.json` (written by `/stats`): `dailyActivity` day counts and `firstSessionDate`. Claude Code deletes transcripts after `cleanupPeriodDays` (30 by default) but keeps this file, so it can fill in days before the cutoff. For each day the report uses the larger of the transcript count and the cache count, so a day is never counted twice. A missing or malformed file is ignored.
- `~/.agent-wrapped/daily.json`, the day totals this tool saved on earlier runs (see below).
- Codex CLI: `$CODEX_HOME` or `~/.codex`, `sessions/YYYY/MM/DD/rollout-*.jsonl`. `.jsonl.zst` rollouts are read on Node 22.15+ and skipped on older Node.
- Cursor: `~/.cursor/projects/*/agent-transcripts/` with times from `~/.cursor/chats/*/*/meta.json`. Cursor records no approvals, so its sessions count as ask-mode.

Prompts and replies are read in memory to count things (for example prompts that are just "fix it"). The report holds only counts, program names such as `git` and `bun`, the name of your top project and the base name of your most-read file. It stays on `localhost`.

## Options

```
--no-open   print the URL, do not open a browser
--json      print the computed report as JSON and exit
--no-save   do not write ~/.agent-wrapped/daily.json
```

## What it writes

After each run (not with `--no-save` or `--json`) it merges the day totals into `~/.agent-wrapped/daily.json`:

```json
{ "version": 1, "days": { "2026-03-10": { "toolCalls": 412, "sessions": 6 } } }
```

The file holds only dates and counts: no prompts, paths, project names or commands. The merge keeps the larger value for each date and every other date, so running twice gives the same file and days stay after Claude Code deletes the transcripts. Next year's report reads the file back. If the file cannot be written, the run prints one line and carries on. Delete the file to forget the history.

The one other file it can write is `~/.claude/settings.json`, and only when you click "Keep a year of history" on the page: it sets `cleanupPeriodDays` to 400 (a larger value is kept), leaves every other key as it was, and does nothing if the file is not valid JSON. The local server accepts that request only from its own page.

## What can leave your laptop

Only what you share yourself: the card image you pick and a short line of text, posted from your own account. The report page loads no script, font or frame from another site.

"Talk agent safety with us" is a plain link to the [Agent Wrapped website](https://agent-wrapped.trappetarn.workers.dev/#teams), where you can get in touch with us to talk about agent safety. We would love to learn what is top of mind for people building and managing agents (no sales pitch). Nothing from your report goes with it. The server for the report binds to `127.0.0.1` only.

## License

MIT, see `LICENSE`. The fonts in `dist/fonts` (DM Mono, Fraunces, Manrope) are under the SIL Open Font License 1.1, see `LICENSES/`.

Made by [Runa](https://runa-website.trappetarn.workers.dev). Not affiliated with Anthropic, OpenAI or Cursor.
