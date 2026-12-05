---
description: Open your AI agents' year, Wrapped, on localhost
allowed-tools: Bash(npx -y github:Trappetarn/agent-wrapped:*)
---

Run `npx -y github:Trappetarn/agent-wrapped` with the Bash tool, in the background so it can keep serving.
It reads local Claude Code, Codex and Cursor history, prints a short summary and opens the report at
http://localhost:4747 (the next free port if that one is taken).

Then tell the user the URL it printed and that everything stays on their laptop. Do not read or
summarise their history yourself.
