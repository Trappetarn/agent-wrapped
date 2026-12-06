# Agent Wrapped

Your AI agents' year, Wrapped. This plugin adds the `/wrapped` command to Claude Code.

```
/plugin install agent-wrapped --marketplace Trappetarn/agent-wrapped
/wrapped
```

`/wrapped` runs Agent Wrapped on your laptop. It reads your local Claude Code, Codex and Cursor history, works out your year so far and opens a one-screen report on `http://localhost:4747` (the next free port if that one is taken). Nothing is uploaded: the report holds only counts and stays on `localhost`. It needs Node 18 or newer.

The command runs a fixed release of the tool, pinned to one commit of [Trappetarn/agent-wrapped](https://github.com/Trappetarn/agent-wrapped), so what runs does not change until the plugin is updated.

See the [main README](https://github.com/Trappetarn/agent-wrapped#readme) for what the tool reads, what it writes and its options.

MIT license, see [LICENSE](https://github.com/Trappetarn/agent-wrapped/blob/main/LICENSE). Made by Runa. Not affiliated with Anthropic, OpenAI or Cursor.
