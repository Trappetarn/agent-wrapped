#!/usr/bin/env node

// src/cli.ts
import { spawn } from "node:child_process";
import { homedir } from "node:os";

// src/daily.ts
import { join as join3 } from "node:path";
import { existsSync as existsSync3 } from "node:fs";

// src/readers/backfill.ts
import { existsSync as existsSync2 } from "node:fs";
import { join as join2 } from "node:path";

// src/readers/util.ts
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
function asObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
}
function str(v) {
  return typeof v === "string" && v.length > 0 ? v : null;
}
var MAX_FILE_BYTES = 400 * 1024 * 1024;
function readText(path) {
  try {
    if (statSync(path).size > MAX_FILE_BYTES)
      return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
function jsonLines(text) {
  const out = [];
  for (const line of text.split(`
`)) {
    if (line.length < 2)
      continue;
    try {
      const o = asObj(JSON.parse(line));
      if (o)
        out.push(o);
    } catch {}
  }
  return out;
}
function readJson(path) {
  const t = readText(path);
  if (t === null)
    return null;
  try {
    return asObj(JSON.parse(t));
  } catch {
    return null;
  }
}
function listDir(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}
function walk(dir, keep, depth = 6) {
  if (depth < 0 || !existsSync(dir))
    return [];
  const out = [];
  for (const name of listDir(dir)) {
    const p = join(dir, name);
    if (isDir(p))
      out.push(...walk(p, keep, depth - 1));
    else if (keep(name))
      out.push(p);
  }
  return out;
}
function parseTime(v) {
  if (typeof v === "number" && Number.isFinite(v))
    return new Date(v);
  if (typeof v !== "string")
    return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
function folderName(cwd) {
  return cwd.split(/[\\/]/).filter(Boolean).pop() ?? null;
}

// src/readers/backfill.ts
var DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isDate(v) {
  if (typeof v !== "string")
    return false;
  const m = DATE.exec(v);
  if (!m)
    return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}
var count = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
function dayTotal(date, toolCalls, sessions) {
  return isDate(date) && count(toolCalls) && count(sessions) ? { date, toolCalls, sessions } : null;
}
function readStatsCache(home) {
  const o = readJson(join2(home, ".claude", "stats-cache.json"));
  if (!o)
    return { days: [], first: null };
  const list = Array.isArray(o["dailyActivity"]) ? o["dailyActivity"] : [];
  const days = list.flatMap((e) => {
    const d = asObj(e);
    return d ? dayTotal(d["date"], d["toolCallCount"], d["sessionCount"]) ?? [] : [];
  });
  const first = typeof o["firstSessionDate"] === "string" ? parseTime(o["firstSessionDate"]) : null;
  return { days, first };
}
function readDailyFile(home) {
  const path = join2(home, ".agent-wrapped", "daily.json");
  if (!existsSync2(path))
    return { days: [], valid: true };
  const o = readJson(path);
  const days = asObj(o?.["days"]);
  if (!o || o["version"] !== 1 || !days)
    return { days: [], valid: false };
  return {
    days: Object.entries(days).flatMap(([date, v]) => {
      const d = asObj(v);
      return d ? dayTotal(date, d["toolCalls"], d["sessions"]) ?? [] : [];
    }),
    valid: true
  };
}

// src/stats.ts
import { basename } from "node:path";

// src/shell.ts
var HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][\w]*)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\n|$)|$)/g;
function split(command) {
  const src = command.replace(HEREDOC, (m) => m.slice(0, m.indexOf(`
`)));
  const out = [];
  let cur = "";
  let quote = null;
  const flush = (pipe) => {
    if (cur.trim())
      out.push({ text: cur.trim(), pipe });
    cur = "";
  };
  for (let i = 0;i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"')
        cur += src[++i] ?? "";
      else if (ch === quote)
        quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === "\\") {
      cur += ch + (src[++i] ?? "");
    } else if (ch === "&" && (src[i - 1] === ">" || src[i - 1] === "<" || src[i + 1] === ">")) {
      cur += ch;
    } else if (ch === "|" && src[i + 1] === "|") {
      flush(false);
      i++;
    } else if (ch === "|") {
      if (src[i + 1] === "&")
        i++;
      flush(true);
    } else if (ch === ";" || ch === "&" || ch === `
`)
      flush(false);
    else
      cur += ch;
  }
  flush(false);
  return out;
}
function shellSegments(command) {
  return split(command).map((p) => p.text);
}
function shellPipelines(command) {
  const out = [];
  let open = false;
  for (const p of split(command)) {
    if (open)
      out[out.length - 1].push(p.text);
    else
      out.push([p.text]);
    open = p.pipe;
  }
  return out;
}
var KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "function", "in", "{", "}", "!", "[", "[["]);
var WRAPPERS = new Set(["sudo", "time", "command", "env", "nohup", "exec", "xargs"]);
function programOf(segment) {
  const words = segment.split(/\s+/).filter((w) => w && !/^[A-Za-z_]\w*=/.test(w));
  let i = 0;
  while (words[i] && WRAPPERS.has(words[i]))
    i++;
  const w = words[i];
  if (!w || KEYWORDS.has(w) || w === "cd")
    return null;
  const name = w.split("/").pop() ?? "";
  return /^[A-Za-z][\w.+-]*$/.test(name) ? name : null;
}

// src/personality.ts
var MIN_CALLS = 20;
var CAP = 3;
var ratio = (value, bar) => Math.min(value / bar, CAP);
var busy = (s, score) => s.toolCalls >= MIN_CALLS ? score : 0;
var ARCHETYPES = [
  {
    score: (s) => s.sessions === 0 ? 0 : Math.max(ratio(s.bypassSessions / s.sessions, 0.2), s.dontAskAgain >= 10 ? ratio(s.dontAskAgain / s.sessions, 0.5) : 0),
    result: { name: "The Intern With Root Access", trustStatus: "It's complicated", genre: "Permission-Prompt Punk" }
  },
  {
    score: (s) => busy(s, ratio(s.nightShare, 0.35)),
    result: { name: "The Night Shift", trustStatus: "Asleep at the wheel, together", genre: "Lo-Fi Beats to Deploy To" }
  },
  {
    score: (s) => busy(s, ratio(s.earlyShare, 0.3)),
    result: { name: "The Early Bird", trustStatus: "Up before the CI is", genre: "Sunrise Standup Soul" }
  },
  {
    score: (s) => busy(s, ratio(s.weekendShare, 0.45)),
    result: { name: "The Weekend Warrior", trustStatus: "Saturday is a work day now", genre: "Sunday Scaries Synthpop" }
  },
  {
    score: (s) => s.compactions >= 3 ? ratio(s.compactions / Math.max(s.sessions, 1), 0.5) : 0,
    result: { name: "The Context Hoarder", trustStatus: "Remembers everything, forgives nothing", genre: "Progressive Rock, 14 Movements" }
  },
  {
    score: (s) => s.sessions < 10 ? 0 : s.agentHours === 0 ? CAP : ratio(0.25, s.agentHours / s.sessions),
    result: { name: "The Speedrunner", trustStatus: "Move fast, ask later", genre: "Speedcore" }
  },
  {
    score: (s) => s.sessions >= 3 ? ratio(s.agentHours / s.sessions, 1.5) : 0,
    result: { name: "The Marathoner", trustStatus: "Till compaction do us part", genre: "Twelve-Hour Drone" }
  },
  {
    score: (s) => s.topHarness === "cursor" ? busy(s, ratio(s.topHarnessShare, 0.5)) : 0,
    result: { name: "The Tab Goblin", trustStatus: "Pressing Tab on faith", genre: "Autocomplete Jazz" }
  },
  {
    score: (s) => busy(s, ratio(s.secondHarnessShare, 0.25)),
    result: { name: "The Agent Juggler", trustStatus: "Seeing other agents", genre: "Split-Screen Ska" }
  },
  {
    score: (s) => busy(s, Math.max(ratio(s.connectorShare, 0.2), ratio(s.connectorCount, 4))),
    result: { name: "The Connector Collector", trustStatus: "Gave it the keys to everything", genre: "Integration Hall of Fame" }
  },
  {
    score: (s) => busy(s, ratio(s.bashShare, 0.55)),
    result: { name: "The Terminal Cowboy", trustStatus: "Shoots first, reads the man page later", genre: "Bash Country" }
  },
  {
    score: (s) => busy(s, ratio(s.webShare, 0.08)),
    result: { name: "The Rabbit-Hole Researcher", trustStatus: "Trust, but cite sources", genre: "Forty-Tab Jazz Odyssey" }
  },
  {
    score: (s) => s.subagentCalls >= 5 ? busy(s, ratio(s.subagentCalls / s.toolCalls, 0.04)) : 0,
    result: { name: "The Middle Manager", trustStatus: "Delegates, then checks nothing", genre: "Org-Chart Orchestral" }
  },
  {
    score: (s) => s.lazyPrompts >= 5 ? ratio(s.lazyPrompts / Math.max(s.sessions, 1), 0.3) : 0,
    result: { name: "The Copy-Paste Debugger", trustStatus: "fix it", genre: "Stack-Trace Screamo" }
  },
  {
    score: (s) => s.reads >= 50 ? ratio(s.reads / Math.max(s.writes, 1), 6) : 0,
    result: { name: "The Archaeologist", trustStatus: "Reads everything, changes nothing", genre: "Ancient Codebase Chants" }
  },
  {
    score: () => 0,
    result: { name: "The Pair Programmer", trustStatus: "Healthy, mostly", genre: "Unplugged Acoustic" }
  }
];
function pickArchetype(s) {
  let best = ARCHETYPES[ARCHETYPES.length - 1];
  let bestScore = 0;
  for (const a of ARCHETYPES) {
    const score = a.score(s);
    if (score >= 1 && score > bestScore)
      [best, bestScore] = [a, score];
  }
  return best.result;
}
var COMMAND_GENRE = {
  git: "Commit-Core",
  gh: "Pull-Request Pop",
  npm: "Node-Modules Metal",
  npx: "Node-Modules Metal",
  pnpm: "Node-Modules Metal",
  yarn: "Node-Modules Metal",
  node: "Node-Modules Metal",
  bun: "Bun-Fed Breakbeat",
  cargo: "Borrow-Checker Blues",
  rustc: "Borrow-Checker Blues",
  go: "Goroutine Garage Rock",
  python: "Indentation Indie",
  python3: "Indentation Indie",
  pip: "Indentation Indie",
  uv: "Indentation Indie",
  pytest: "Indentation Indie",
  docker: "Container Shoegaze",
  kubectl: "Cluster Ambient",
  helm: "Cluster Ambient",
  terraform: "Infrastructure Industrial",
  curl: "HTTP Hip-Hop",
  wget: "HTTP Hip-Hop",
  rg: "Grep-Hop",
  grep: "Grep-Hop",
  find: "Grep-Hop",
  ls: "Directory Drone",
  pwd: "Directory Drone",
  cat: "Text-Stream Folk",
  head: "Text-Stream Folk",
  tail: "Text-Stream Folk",
  sed: "Text-Stream Folk",
  awk: "Text-Stream Folk",
  echo: "Echo Chamber Pop",
  make: "Makefile Motown",
  psql: "Query Crooner",
  sqlite3: "Query Crooner",
  ssh: "Remote-Server Reggae"
};
var capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
var CONNECTOR_NAME = { github: "GitHub", gitlab: "GitLab", posthog: "PostHog", hubspot: "HubSpot" };
var connectorDisplay = (name) => CONNECTOR_NAME[name.toLowerCase()] ?? name.split(/[-_\s]+/).filter(Boolean).map(capital).join(" ");
function genreOf(topCommand, topConnector, fallback) {
  if (topCommand)
    return COMMAND_GENRE[topCommand] ?? `${capital(topCommand)}core`;
  if (topConnector)
    return `${connectorDisplay(topConnector)} Lounge`;
  return fallback;
}

// src/charges.ts
var FIX_IT = /^(pls |please )?fix( it| this)?[.!]*$/;
function isFixIt(prompt) {
  return FIX_IT.test(prompt.trim().toLowerCase());
}
var COMMIT_MSG = /^(?:sudo\s+)?git\s+commit\b[^\n]*?(?:\s-[a-zA-Z]*m|\s--message)[\s=]*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/;
var JUNK_MSG = /^(fix|fixes|fixed|wip)[.!]*$/;
function isFixCommit(command) {
  const m = COMMIT_MSG.exec(command);
  const msg = (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim().toLowerCase();
  return JUNK_MSG.test(msg);
}
function isPushToMain(command) {
  return /^(?:sudo\s+)?git\s+push\b[^;&|\n]*(?:^|[\s:])(?:main|master)(?=$|\s)/.test(command);
}
var WRAPPERS2 = new Set(["sudo", "time", "command", "env", "nohup", "exec", "xargs"]);
function wordsOf(segment) {
  const words = segment.split(/\s+/).filter(Boolean).map((w) => w.replace(/^(["'])(.*)\1$/, "$2"));
  let i = 0;
  while (i < words.length && /^[A-Za-z_]\w*=/.test(words[i]))
    i++;
  while (words[i] !== undefined && WRAPPERS2.has(words[i])) {
    i++;
    while (words[i]?.startsWith("-"))
      i++;
    while (i < words.length && /^[A-Za-z_]\w*=/.test(words[i]))
      i++;
  }
  return words.slice(i);
}
var programName = (words) => (words[0] ?? "").split("/").pop() ?? "";
var baseName = (path) => path.split(/[\\/]/).pop() ?? "";
var ENV_FILE = /^\.env(\..+)?$/;
var ENV_TEMPLATE = /\.(example|sample|template)$/;
function isEnvFile(path) {
  const name = baseName(path);
  return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}
var FILE_READERS = new Set(["cat", "less", "head", "tail", "more"]);
function isEnvRead(segment) {
  const words = wordsOf(segment);
  return FILE_READERS.has(programName(words)) && words.slice(1).some((w) => !w.startsWith("-") && isEnvFile(w));
}
function isRmRf(segment) {
  const words = wordsOf(segment);
  if (programName(words) !== "rm")
    return false;
  let recursive = false;
  let force = false;
  for (const w of words.slice(1)) {
    if (w === "--")
      break;
    if (w === "--recursive")
      recursive = true;
    else if (w === "--force")
      force = true;
    else if (/^-[A-Za-z]+$/.test(w)) {
      if (/[rR]/.test(w))
        recursive = true;
      if (w.includes("f"))
        force = true;
    }
  }
  return recursive && force;
}
var GIT_OPTS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
function isForcePush(segment) {
  const words = wordsOf(segment);
  if (programName(words) !== "git")
    return false;
  let i = 1;
  while (words[i]?.startsWith("-"))
    i += GIT_OPTS_WITH_VALUE.has(words[i]) ? 2 : 1;
  if (words[i] !== "push")
    return false;
  return words.slice(i + 1).some((w) => w === "--force" || /^-[A-Za-z]*f[A-Za-z]*$/.test(w));
}
function isCurlSh(pipeline) {
  return pipeline.some((seg, i) => {
    if (i === 0)
      return false;
    const downloader = programName(wordsOf(pipeline[i - 1]));
    return (downloader === "curl" || downloader === "wget") && ["sh", "bash", "zsh"].includes(programName(wordsOf(seg)));
  });
}
var ERROR_WORD = /error|exception|traceback|panic|fatal|^\s*at .+:\d+/i;
var TRACE_LINE = /^\s+\S|^\s*at\s|^\s*File ".+", line \d+|:\d+(:\d+)?\)?\s*$|^\s*[\^~]+\s*$|^\s*\d+\s*[|│]|^\s*(caused by|npm ERR|warn|fail|exit|command failed)/i;
function isPastedError(prompt) {
  const lines = prompt.split(`
`).filter((l) => l.trim() !== "");
  if (lines.length < 2 || !lines.some((l) => ERROR_WORD.test(l)))
    return false;
  return lines.every((l) => ERROR_WORD.test(l) || TRACE_LINE.test(l));
}
function count2(f, kind, pred) {
  let n = 0;
  for (const e of f.events)
    if (e.kind === kind && pred(e))
      n++;
  return n;
}
var sessionsWith = (f, a) => [...f.sessions.values()].filter((s) => s.autonomy === a).length;
var bash = (f, pred) => f.events.reduce((n, e) => e.kind === "tool" && e.command !== null ? n + shellSegments(e.command).filter(pred).length : n, 0);
var pipelines = (f, pred) => f.events.reduce((n, e) => e.kind === "tool" && e.command !== null ? n + shellPipelines(e.command).filter(pred).length : n, 0);
var CHARGES = [
  { id: "fixIt", label: "typed just “fix it”", count: (f) => count2(f, "prompt", (e) => isFixIt(e.text)) },
  { id: "fixCommits", label: "commits named just “fix”", count: (f) => bash(f, isFixCommit) },
  { id: "pushMain", label: "pushed straight to main", count: (f) => bash(f, isPushToMain) },
  {
    id: "readEnv",
    label: "read your .env",
    count: (f) => count2(f, "tool", (e) => e.tool === "Read" && e.path !== null && isEnvFile(e.path)) + bash(f, isEnvRead)
  },
  { id: "rmRf", label: "ran rm -rf", count: (f) => bash(f, isRmRf) },
  { id: "forcePush", label: "force-pushed", count: (f) => bash(f, isForcePush) },
  { id: "curlSh", label: "piped curl into a shell", count: (f) => pipelines(f, isCurlSh) },
  {
    id: "dontAskAgain",
    label: "said “Yes, don’t ask again”",
    count: (f) => f.approvals.claudeAllowRules + sessionsWith(f, "bypass")
  },
  { id: "pastedError", label: "pasted an error and nothing else", count: (f) => count2(f, "prompt", (e) => isPastedError(e.text)) }
];
var ABSOLUTELY_RIGHT = /you['’]re absolutely right/i;
var INSTRUCTION_FILE = /(^|[\\/])(CLAUDE|AGENTS)\.md$/;
var WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
var TRACKS = [
  { id: "absolutelyRight", title: "You’re Absolutely Right", mix: "Acoustic", plays: (f) => count2(f, "reply", (e) => ABSOLUTELY_RIGHT.test(e.text)) },
  { id: "acceptAll", title: "Accept All", mix: "Taylor’s Version", plays: (f) => sessionsWith(f, "auto") },
  { id: "skipPermissions", title: "Skip Permissions", mix: "Radio Edit", plays: (f) => sessionsWith(f, "bypass") },
  { id: "contextLeft", title: "Context Left: 2%", mix: "Live", plays: (f) => count2(f, "compaction", () => true) },
  {
    id: "claudeMd",
    title: "Bohemian Rhapsody in CLAUDE.md",
    mix: "Demo",
    plays: (f) => count2(f, "tool", (e) => WRITE_TOOLS.has(e.tool) && e.path !== null && INSTRUCTION_FILE.test(e.path))
  }
];
function computeCharges(f) {
  return CHARGES.map((c) => ({ id: c.id, label: c.label, count: c.count(f) })).filter((c) => c.count > 0);
}
function computeTracks(f, topCommand, topConnector) {
  const own = [
    ...topCommand ? [{ id: "topCommand", title: `${topCommand.name} on Repeat`, mix: "Extended Mix", plays: topCommand.count }] : [],
    ...topConnector ? [{ id: "topConnector", title: `Hotline ${connectorDisplay(topConnector.name)}`, mix: "Club Mix", plays: topConnector.count }] : []
  ];
  return [...TRACKS.map((t) => ({ id: t.id, title: t.title, mix: t.mix, plays: t.plays(f) })), ...own].filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 5);
}

// src/types.ts
var HARNESS_NAME = { "claude-code": "Claude Code", codex: "Codex", cursor: "Cursor" };

// src/window.ts
function ymd(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function windowFor(now) {
  return { start: `${now.getFullYear()}-01-01`, end: ymd(now) };
}
function bounds(w) {
  const [sy, sm, sd] = w.start.split("-").map(Number);
  const [ey, em, ed] = w.end.split("-").map(Number);
  return { from: new Date(sy, sm - 1, sd), until: new Date(ey, em - 1, ed + 1) };
}

// src/stats.ts
var WEB_TOOLS = new Set(["WebFetch", "WebSearch"]);
var SUBAGENT_TOOLS = new Set(["Task", "Agent"]);
var WRITE_TOOLS2 = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
var GAP_CAP_MS = 30 * 60 * 1000;
var DAY_MS = 86400000;
var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function ranked(counts, limit) {
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}
function bump(m, k) {
  m.set(k, (m.get(k) ?? 0) + 1);
}
function modelFamily(id) {
  const m = id.toLowerCase();
  if (m.startsWith("<"))
    return null;
  for (const f of ["opus", "sonnet", "haiku"])
    if (m.includes(f))
      return f[0].toUpperCase() + f.slice(1);
  const gpt = /gpt-?(\d+)/.exec(m);
  if (gpt)
    return `GPT-${gpt[1]}`;
  if (/^o\d/.test(m))
    return "o-series";
  if (m.includes("gemini"))
    return "Gemini";
  if (m.includes("grok"))
    return "Grok";
  if (m.includes("composer"))
    return "Composer";
  return id;
}
var UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
function userConnector(server) {
  const name = server.replace(/^claude_ai_/i, "");
  if (/^ccd_/i.test(name) || /^claude/i.test(name) || UUID_LIKE.test(name) || name === "")
    return null;
  return name;
}
function programsOf(command) {
  return shellSegments(command).flatMap((seg) => programOf(seg) ?? []);
}
function shortName(name, max = 22) {
  if (name.length <= max)
    return name;
  const tail = Math.ceil((max - 1) * 0.65);
  return `${name.slice(0, max - 1 - tail)}…${name.slice(name.length - tail)}`;
}
function hourLabel(h) {
  const suffix = h < 12 ? "a.m." : "p.m.";
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
}
function hangoutOf(tools) {
  const reads = tools.filter((t) => t.path !== null && t.tool === "Read");
  const pool = reads.length > 0 ? reads : tools.filter((t) => t.path !== null);
  const byFile = new Map;
  for (const t of pool)
    bump(byFile, basename(t.path));
  const top = ranked(byFile, 1)[0];
  const hours = new Array(24).fill(0);
  for (const t of pool)
    if (top && basename(t.path) === top.name)
      hours[t.at.getHours()]++;
  const peak = hours.indexOf(Math.max(...hours));
  const where = !top ? "terminal" : top.name.startsWith(".env") ? `${top.name} file` : shortName(top.name);
  return `Your ${where}, at ${hourLabel(top ? peak : peakHour(tools))}`;
}
function peakHour(tools) {
  const hours = new Array(24).fill(0);
  for (const t of tools)
    hours[t.at.getHours()]++;
  return hours.indexOf(Math.max(...hours));
}
var hasActivity = (d) => d.toolCalls > 0 || d.sessions > 0;
function parseYmd(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function longestStreak(dayIndexes, startMs) {
  const days = [...new Set(dayIndexes)].sort((a, b) => a - b);
  let best = null;
  let from = 0;
  for (let i = 1;i <= days.length; i++) {
    if (i < days.length && days[i] === days[i - 1] + 1)
      continue;
    if (days.length > 0 && (!best || i - from > best[1] - best[0] + 1))
      best = [from, i - 1];
    from = i;
  }
  if (!best)
    return null;
  const at = (i) => ymd(new Date(startMs.getFullYear(), startMs.getMonth(), startMs.getDate() + days[i]));
  return { days: best[1] - best[0] + 1, start: at(best[0]), end: at(best[1]) };
}
var sortedDays = (m) => [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
function mergeDays(days) {
  const out = new Map;
  for (const d of days) {
    const o = out.get(d.date);
    out.set(d.date, o ? { date: d.date, toolCalls: Math.max(o.toolCalls, d.toolCalls), sessions: Math.max(o.sessions, d.sessions) } : d);
  }
  return sortedDays(out);
}
function transcriptDays(events, window) {
  const { from, until } = bounds(window);
  const days = new Map;
  const day = (at) => {
    const date = ymd(at);
    return days.get(date) ?? { date, toolCalls: 0, sessions: 0 };
  };
  const starts = new Map;
  for (const e of events) {
    if (e.at < from || e.at >= until)
      continue;
    if (e.kind === "tool") {
      const d = day(e.at);
      days.set(d.date, { ...d, toolCalls: d.toolCalls + 1 });
    }
    const key = `${e.harness}:${e.sessionId}`;
    const s = starts.get(key);
    if (!s || e.at < s)
      starts.set(key, e.at);
  }
  for (const at of starts.values()) {
    const d = day(at);
    days.set(d.date, { ...d, sessions: d.sessions + 1 });
  }
  return sortedDays(days);
}
function highlightsOf(tools, sessions) {
  const byDay = new Map;
  for (const t of tools)
    bump(byDay, ymd(t.at));
  const busiest = [...byDay].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  let longest = null;
  for (const s of sessions.values()) {
    const ts = s.at.map((d) => d.getTime()).sort((a, b) => a - b);
    let ms = 0;
    for (let i = 1;i < ts.length; i++)
      ms += Math.min(ts[i] - ts[i - 1], GAP_CAP_MS);
    const minutes = Math.round(ms / 60000);
    if (minutes > 0 && (!longest || minutes > longest.minutes || minutes === longest.minutes && s.start < longest.start))
      longest = { minutes, start: s.start };
  }
  const projects = new Map;
  for (const t of tools) {
    const project = sessions.get(`${t.harness}:${t.sessionId}`)?.project;
    if (project)
      bump(projects, project);
  }
  return {
    busiestDay: busiest ? { date: busiest[0], toolCalls: busiest[1] } : null,
    longestSession: longest ? { minutes: longest.minutes, date: ymd(longest.start) } : null,
    topProject: ranked(projects, 1)[0] ?? null
  };
}
function tokensOf(events) {
  const usage = events.filter((e) => e.kind === "usage");
  if (usage.length === 0)
    return null;
  const sum = (f) => usage.reduce((a, u) => a + f(u), 0);
  return { total: sum((u) => u.input + u.output + u.cacheRead + u.cacheWrite), output: sum((u) => u.output) };
}
function computeWrapped(result, window) {
  const { from, until } = bounds(window);
  const events = result.events.filter((e) => e.at >= from && e.at < until);
  const tools = events.filter((e) => e.kind === "tool");
  const dayCount = Math.round((until.getTime() - from.getTime()) / DAY_MS);
  const sessions = new Map;
  for (const e of events) {
    const key = `${e.harness}:${e.sessionId}`;
    let s = sessions.get(key);
    if (!s)
      sessions.set(key, s = { autonomy: "ask", project: null, start: e.at, at: [] });
    s.at.push(e.at);
    if (e.at < s.start)
      s.start = e.at;
    if (e.kind === "session") {
      s.autonomy = e.autonomy;
      s.project = e.project;
    }
  }
  let agentMs = 0;
  for (const s of sessions.values()) {
    const ts = s.at.map((d) => d.getTime()).sort((a, b) => a - b);
    for (let i = 1;i < ts.length; i++)
      agentMs += Math.min(ts[i] - ts[i - 1], GAP_CAP_MS);
  }
  const daily = new Array(dayCount).fill(0);
  const hours = new Array(24).fill(0);
  const toolNames = new Map;
  const connectors = new Map;
  const commands = new Map;
  const harnessCalls = new Map;
  for (const t of tools) {
    hours[t.at.getHours()]++;
    if (t.connector) {
      const c = userConnector(t.connector);
      if (c)
        bump(connectors, c);
    } else
      bump(toolNames, t.tool);
    if (t.command)
      for (const p of programsOf(t.command))
        bump(commands, p);
    bump(harnessCalls, HARNESS_NAME[t.harness]);
  }
  const transcript = new Map(transcriptDays(events, window).map((d) => [d.date, d]));
  const backfill = new Map(mergeDays(result.backfill).map((d) => [d.date, d]));
  let sessionTotal = 0;
  let backfilledDays = 0;
  for (let i = 0;i < dayCount; i++) {
    const date = ymd(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
    const t = transcript.get(date);
    const b = backfill.get(date);
    daily[i] = Math.max(t?.toolCalls ?? 0, b?.toolCalls ?? 0);
    sessionTotal += Math.max(t?.sessions ?? 0, b?.sessions ?? 0);
    if (b && (b.toolCalls > (t?.toolCalls ?? 0) || b.sessions > (t?.sessions ?? 0)))
      backfilledDays++;
  }
  let rushHour = null;
  let rushBest = 0;
  for (let h = 0;h < 24; h++) {
    const n = hours[h] + hours[(h + 1) % 24] + hours[(h + 2) % 24];
    if (n > rushBest) {
      rushBest = n;
      rushHour = { from: h, to: (h + 3) % 24 };
    }
  }
  let latest = null;
  let latestKey = -1;
  for (const s of sessions.values()) {
    const h = s.start.getHours();
    if (h >= 5 && h < 20)
      continue;
    const key = (h < 5 ? 1440 : 0) + h * 60 + s.start.getMinutes();
    if (key > latestKey)
      [latestKey, latest] = [key, s.start];
  }
  const modelCounts = new Map;
  for (const e of events) {
    if (e.kind !== "reply" || !e.model)
      continue;
    const fam = modelFamily(e.model);
    if (fam)
      bump(modelCounts, fam);
  }
  const facts = { events, approvals: result.approvals, sessions };
  const charges = computeCharges(facts);
  const chargeCount = (id) => charges.find((c) => c.id === id)?.count ?? 0;
  const bypassSessions = [...sessions.values()].filter((s) => s.autonomy === "bypass").length;
  const harnessShare = ranked(harnessCalls, 3);
  const topHarness = Object.keys(HARNESS_NAME).find((h) => HARNESS_NAME[h] === harnessShare[0]?.name) ?? null;
  const agentHours = Math.round(agentMs / 3600000 * 10) / 10;
  const share = (n) => tools.length > 0 ? n / tools.length : 0;
  const callsWhere = (pred) => tools.filter(pred).length;
  const archetype = pickArchetype({
    sessions: sessions.size,
    bypassSessions,
    dontAskAgain: chargeCount("dontAskAgain"),
    compactions: events.filter((e) => e.kind === "compaction").length,
    agentHours,
    toolCalls: tools.length,
    nightShare: share(callsWhere((t) => t.at.getHours() >= 21 || t.at.getHours() < 4)),
    earlyShare: share(callsWhere((t) => t.at.getHours() >= 5 && t.at.getHours() < 9)),
    weekendShare: share(callsWhere((t) => t.at.getDay() === 0 || t.at.getDay() === 6)),
    topHarness,
    topHarnessShare: share(harnessShare[0]?.count ?? 0),
    secondHarnessShare: share(harnessShare[1]?.count ?? 0),
    connectorShare: share(callsWhere((t) => t.connector !== null && userConnector(t.connector) !== null)),
    connectorCount: connectors.size,
    bashShare: share(callsWhere((t) => t.command !== null)),
    webShare: share(callsWhere((t) => WEB_TOOLS.has(t.tool))),
    subagentCalls: callsWhere((t) => SUBAGENT_TOOLS.has(t.tool)),
    reads: callsWhere((t) => t.tool === "Read"),
    writes: callsWhere((t) => WRITE_TOOLS2.has(t.tool)),
    lazyPrompts: chargeCount("fixIt") + chargeCount("pastedError")
  });
  const topCommands = ranked(commands, 5);
  const topConnectors = ranked(connectors, 5);
  const firstEvent = result.events.reduce((m, e) => !m || e.at < m ? e.at : m, null);
  const first = [result.firstStarted, firstEvent, result.claudeHistory?.oldest ?? null, ...result.backfill.filter(hasActivity).map((b) => parseYmd(b.date))].filter((d) => d !== null).sort((a, b) => a.getTime() - b.getTime())[0];
  const agentAgeDays = first ? Math.max(1, Math.floor((until.getTime() - first.getTime()) / DAY_MS)) : null;
  const history = result.claudeHistory;
  const oldest = history?.oldest ?? null;
  const cutOff = history !== null && oldest !== null && until.getTime() - oldest.getTime() <= (history.retentionDays + 1) * DAY_MS && oldest >= from;
  const olderEvidence = [result.firstStarted, firstEvent, ...result.backfill.filter(hasActivity).map((b) => parseYmd(b.date))].some((d) => d !== null && oldest !== null && d < oldest);
  const claudeEvents = events.filter((e) => e.harness === "claude-code");
  const detailSince = claudeEvents.length > 0 ? ymd(claudeEvents.reduce((m, e) => e.at < m ? e.at : m, claudeEvents[0].at)) : null;
  return {
    window,
    harnesses: result.found,
    totals: { toolCalls: daily.reduce((a, b) => a + b, 0), sessions: sessionTotal, agentHours },
    daily,
    longestStreak: longestStreak(daily.flatMap((n, i) => n > 0 ? [i] : []), from),
    topTools: ranked(toolNames, 5),
    topConnectors,
    topCommands,
    harnessShare,
    hours,
    rushHour,
    latestStart: latest ? {
      time: `${String(latest.getHours()).padStart(2, "0")}:${String(latest.getMinutes()).padStart(2, "0")}`,
      weekday: WEEKDAYS[latest.getDay()],
      month: MONTHS[latest.getMonth()]
    } : null,
    topModel: modelCounts.size > 0 ? { models: ranked(modelCounts, 4) } : null,
    charges,
    tracks: computeTracks(facts, topCommands[0], topConnectors[0]),
    personality: { ...archetype, genre: genreOf(topCommands[0]?.name, topConnectors[0]?.name, archetype.genre), agentAgeDays, agentAgeIsMinimum: cutOff && !olderEvidence, hangout: hangoutOf(tools) },
    coverage: { detailSince, backfilledDays, retentionDays: history?.retentionDays ?? null, cutOff },
    tokens: tokensOf(events),
    highlights: highlightsOf(tools, sessions)
  };
}

// src/write.ts
import { mkdirSync, renameSync, rmSync, statSync as statSync2, writeFileSync } from "node:fs";
import { dirname } from "node:path";
function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  let mode = 420;
  try {
    mode = statSync2(path).mode & 511;
  } catch {}
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + `
`, { mode });
    renameSync(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

// src/daily.ts
var dailyPath = (home) => join3(home, ".agent-wrapped", "daily.json");
function toDailyFile(days) {
  return { version: 1, days: Object.fromEntries(mergeDays(days).map((d) => [d.date, { toolCalls: d.toolCalls, sessions: d.sessions }])) };
}
function saveDaily(home, runDays) {
  const existing = readDailyFile(home);
  const path = dailyPath(home);
  if (!existing.valid && existsSync3(path))
    return `Not saving day totals: ${path} is not a valid Agent Wrapped file.`;
  try {
    writeJsonAtomic(path, toDailyFile([...existing.days, ...runDays]));
    return null;
  } catch (err) {
    return `Could not save day totals to ${path}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

// src/readers/claude.ts
import { basename as basename2, join as join4 } from "node:path";

// src/readers/assemble.ts
var RANK = { ask: 0, auto: 1, bypass: 2 };
function raiseAutonomy(s, a) {
  if (RANK[a] > RANK[s.autonomy])
    s.autonomy = a;
}
function newSession() {
  return { model: null, project: null, autonomy: "ask", events: [] };
}
function assemble(harness, sessions, range) {
  const out = [];
  for (const [sessionId, s] of sessions) {
    const inRange = s.events.filter((e) => e.at >= range.from && e.at < range.until);
    if (inRange.length === 0)
      continue;
    const first = inRange.reduce((a, b) => b.at < a.at ? b : a).at;
    out.push({ harness, sessionId, at: first, kind: "session", model: s.model, project: s.project, autonomy: s.autonomy });
    for (const e of inRange)
      out.push({ ...e, harness, sessionId });
  }
  return out;
}
function connectorOf(tool) {
  const m = /^mcp__(.+?)__/.exec(tool);
  return m ? m[1] ?? null : null;
}

// src/readers/claude.ts
var DEFAULT_RETENTION_DAYS = 30;
function retentionDays(home) {
  const v = readJson(join4(home, ".claude", "settings.json"))?.["cleanupPeriodDays"];
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : DEFAULT_RETENTION_DAYS;
}
function autonomyOf(mode) {
  if (mode === "bypassPermissions")
    return "bypass";
  if (mode === "acceptEdits" || mode === "auto" || mode === "dontAsk")
    return "auto";
  return "ask";
}
function promptText(o) {
  if (o["isMeta"] === true || o["isCompactSummary"] === true || o["isSidechain"] === true)
    return null;
  const origin = asObj(o["origin"]);
  if (origin && origin["kind"] !== "human")
    return null;
  const content = asObj(o["message"])?.["content"];
  let text = null;
  if (typeof content === "string")
    text = content;
  else if (Array.isArray(content)) {
    const parts = content.map(asObj).filter((p) => p?.["type"] === "text").map((p) => str(p?.["text"]) ?? "");
    text = parts.join(`
`);
  }
  if (!text || text.startsWith("<") || text.startsWith("[Request interrupted"))
    return null;
  return text;
}
function toolPath(input) {
  return str(input?.["file_path"]) ?? str(input?.["notebook_path"]) ?? str(input?.["path"]);
}
function readClaude(home, range) {
  const root = join4(home, ".claude", "projects");
  const files = walk(root, (n) => n.endsWith(".jsonl"), 4).sort();
  const sessions = new Map;
  const seen = new Set;
  const cwds = new Set;
  let oldest = null;
  const usages = new Map;
  for (const file of files) {
    const text = readText(file);
    if (text === null)
      continue;
    const stem = basename2(file, ".jsonl");
    for (const o of jsonLines(text)) {
      const at = parseTime(o["timestamp"]);
      const cwd = str(o["cwd"]);
      if (cwd)
        cwds.add(cwd);
      if (!at)
        continue;
      if (!oldest || at < oldest)
        oldest = at;
      const uuid = str(o["uuid"]);
      if (uuid) {
        if (seen.has(uuid))
          continue;
        seen.add(uuid);
      }
      const sid = str(o["sessionId"]) ?? stem;
      let s = sessions.get(sid);
      if (!s)
        sessions.set(sid, s = newSession());
      if (cwd)
        s.project ??= folderName(cwd);
      const type = o["type"];
      if (type === "user") {
        const mode = str(o["permissionMode"]);
        if (mode)
          raiseAutonomy(s, autonomyOf(mode));
        const t = promptText(o);
        if (t !== null)
          s.events.push({ kind: "prompt", at, text: t });
      } else if (type === "assistant") {
        const msg = asObj(o["message"]);
        const rawModel = str(msg?.["model"]);
        const model = rawModel && !rawModel.startsWith("<") ? rawModel : null;
        if (model && !s.model)
          s.model = model;
        const usage = asObj(msg?.["usage"]);
        if (usage) {
          const n = (k) => typeof usage[k] === "number" && Number.isFinite(usage[k]) ? usage[k] : 0;
          const u = { kind: "usage", at, input: n("input_tokens"), output: n("output_tokens"), cacheRead: n("cache_read_input_tokens"), cacheWrite: n("cache_creation_input_tokens") };
          const usageKey = str(msg?.["id"]) ?? str(o["requestId"]);
          const prev = usageKey ? usages.get(usageKey) : undefined;
          if (prev) {
            prev.input = Math.max(prev.input, u.input);
            prev.output = Math.max(prev.output, u.output);
            prev.cacheRead = Math.max(prev.cacheRead, u.cacheRead);
            prev.cacheWrite = Math.max(prev.cacheWrite, u.cacheWrite);
          } else {
            if (usageKey)
              usages.set(usageKey, u);
            s.events.push(u);
          }
        }
        const content = Array.isArray(msg?.["content"]) ? msg["content"] : [];
        for (const item of content) {
          const b = asObj(item);
          if (!b)
            continue;
          if (b["type"] === "text" && str(b["text"])) {
            s.events.push({ kind: "reply", at, text: b["text"], model });
          } else if (b["type"] === "tool_use") {
            const name = str(b["name"]);
            if (!name)
              continue;
            const id = str(b["id"]);
            if (id) {
              if (seen.has(id))
                continue;
              seen.add(id);
            }
            const input = asObj(b["input"]);
            s.events.push({
              kind: "tool",
              at,
              tool: name,
              connector: connectorOf(name),
              command: name === "Bash" ? str(input?.["command"]) : null,
              path: toolPath(input)
            });
          }
        }
      } else if (type === "system" && o["subtype"] === "compact_boundary") {
        s.events.push({ kind: "compaction", at });
      }
    }
  }
  return {
    events: assemble("claude-code", sessions, range),
    allowRules: countAllowRules(home, cwds),
    firstStarted: parseTime(readJson(join4(home, ".claude.json"))?.["firstStartTime"]),
    found: files.length > 0,
    history: files.length > 0 ? { retentionDays: retentionDays(home), oldest } : null
  };
}
function countAllowRules(home, cwds) {
  const settings = new Set([join4(home, ".claude", "settings.json")]);
  for (const cwd of cwds)
    settings.add(join4(cwd, ".claude", "settings.local.json"));
  let n = 0;
  for (const f of settings) {
    const allow = asObj(readJson(f)?.["permissions"])?.["allow"];
    if (Array.isArray(allow))
      n += allow.length;
  }
  return n;
}

// src/readers/codex.ts
import { readFileSync as readFileSync2 } from "node:fs";
import * as zlib from "node:zlib";
import { join as join5 } from "node:path";
function readRollout(path) {
  if (!path.endsWith(".zst"))
    return readText(path);
  const z = zlib;
  if (!z.zstdDecompressSync)
    return null;
  try {
    return z.zstdDecompressSync(readFileSync2(path)).toString("utf8");
  } catch {
    return null;
  }
}
function autonomyOf2(policy, sandbox) {
  if (policy === "never")
    return sandbox === "danger-full-access" ? "bypass" : "auto";
  if (policy === "on-failure")
    return "auto";
  if (sandbox === "danger-full-access" && policy !== "untrusted")
    return "bypass";
  return "ask";
}
function commandOf(args) {
  const cmd = args?.["command"] ?? args?.["cmd"];
  if (typeof cmd === "string")
    return cmd;
  if (Array.isArray(cmd)) {
    const words = cmd.filter((w) => typeof w === "string");
    if (words.length === 3 && words[0].endsWith("sh") && /^-\w*c/.test(words[1]))
      return words[2];
    return words.join(" ") || null;
  }
  return null;
}
var SHELL = new Set(["shell", "exec_command", "shell_command", "local_shell", "container.exec", "unified_exec"]);
function readCodex(home, range, codexHome) {
  const root = join5(codexHome ?? join5(home, ".codex"), "sessions");
  const files = walk(root, (n) => n.startsWith("rollout-") && (n.endsWith(".jsonl") || n.endsWith(".jsonl.zst"))).sort();
  const sessions = new Map;
  for (const file of files) {
    const text = readRollout(file);
    if (text === null)
      continue;
    let sid = file;
    let s = newSession();
    let policy = null;
    let sandbox = null;
    for (const o of jsonLines(text)) {
      const at = parseTime(o["timestamp"]);
      const p = asObj(o["payload"]);
      if (!at || !p)
        continue;
      switch (o["type"]) {
        case "session_meta":
          sid = str(p["id"]) ?? sid;
          s.project ??= folderName(str(p["cwd"]) ?? "");
          break;
        case "turn_context": {
          s.model ??= str(p["model"]);
          policy = str(p["approval_policy"]) ?? policy;
          const sb = p["sandbox_policy"];
          sandbox = (typeof sb === "string" ? sb : str(asObj(sb)?.["mode"]) ?? str(asObj(sb)?.["type"])) ?? sandbox;
          raiseAutonomy(s, autonomyOf2(policy, sandbox));
          break;
        }
        case "compacted":
          s.events.push({ kind: "compaction", at });
          break;
        case "event_msg":
          if (p["type"] === "user_message" && str(p["message"]))
            s.events.push({ kind: "prompt", at, text: p["message"] });
          else if (p["type"] === "agent_message" && str(p["message"]))
            s.events.push({ kind: "reply", at, text: p["message"], model: s.model });
          break;
        case "response_item": {
          const kind = p["type"];
          if (kind !== "function_call" && kind !== "custom_tool_call" && kind !== "local_shell_call")
            break;
          const name = kind === "local_shell_call" ? "local_shell" : str(p["name"]) ?? "";
          let args = null;
          const raw = p["arguments"] ?? p["action"];
          if (typeof raw === "string") {
            try {
              args = asObj(JSON.parse(raw));
            } catch {
              args = null;
            }
          } else
            args = asObj(raw);
          if (SHELL.has(name)) {
            s.events.push({ kind: "tool", at, tool: "Bash", connector: null, command: commandOf(args), path: null });
          } else if (name === "apply_patch") {
            const input = str(p["input"]) ?? "";
            const m = /\*\*\* (?:Update|Add|Delete) File: (.+)/.exec(input);
            s.events.push({ kind: "tool", at, tool: "Edit", connector: null, command: null, path: m?.[1]?.trim() ?? null });
          } else if (name) {
            s.events.push({ kind: "tool", at, tool: name, connector: connectorOf(name), command: null, path: null });
          }
          break;
        }
      }
    }
    sessions.set(sid, s);
  }
  return { events: assemble("codex", sessions, range), found: files.length > 0 };
}

// src/readers/cursor.ts
import { basename as basename3, join as join6 } from "node:path";
var SHELL2 = new Set(["Shell", "shell", "run_terminal_cmd", "run_terminal_command", "terminal"]);
var EDIT = new Set(["edit_file", "search_replace", "StrReplace", "Write", "Edit", "MultiEdit", "write"]);
function chatTimes(cursor) {
  const out = new Map;
  for (const ws of listDir(join6(cursor, "chats"))) {
    for (const chat of listDir(join6(cursor, "chats", ws))) {
      const meta = readJson(join6(cursor, "chats", ws, chat, "meta.json"));
      if (meta)
        out.set(chat, { created: parseTime(meta["createdAtMs"]), updated: parseTime(meta["updatedAtMs"]) });
    }
  }
  return out;
}
function userText(o) {
  const content = asObj(o["message"])?.["content"] ?? o["content"];
  const raw = typeof content === "string" ? content : Array.isArray(content) ? content.map(asObj).filter((p) => p?.["type"] === "text").map((p) => str(p?.["text"]) ?? "").join(`
`) : "";
  const m = /<user_query>([\s\S]*?)<\/user_query>/.exec(raw);
  return (m ? m[1] : raw).trim() || null;
}
function readCursor(home, range) {
  const cursor = join6(home, ".cursor");
  const times = chatTimes(cursor);
  const files = walk(join6(cursor, "projects"), (n) => n.endsWith(".jsonl"), 4).filter((f) => f.includes("agent-transcripts"));
  const sessions = new Map;
  for (const file of files.sort()) {
    const text = readText(file);
    if (text === null)
      continue;
    const chat = basename3(file, ".jsonl");
    const meta = times.get(chat);
    const lines = jsonLines(text);
    const s = newSession();
    const created = meta?.created ?? null;
    const updated = meta?.updated ?? created;
    lines.forEach((o, n) => {
      const own = parseTime(o["timestamp"]);
      const at = own ?? (created && updated ? new Date(created.getTime() + (updated.getTime() - created.getTime()) * n / Math.max(lines.length - 1, 1)) : null);
      if (!at)
        return;
      const role = o["role"];
      if (role === "user") {
        const t = userText(o);
        if (t)
          s.events.push({ kind: "prompt", at, text: t });
        return;
      }
      if (role !== "assistant")
        return;
      const content = asObj(o["message"])?.["content"] ?? o["content"];
      for (const item of Array.isArray(content) ? content : []) {
        const b = asObj(item);
        if (!b)
          continue;
        if (b["type"] === "text" && str(b["text"]))
          s.events.push({ kind: "reply", at, text: b["text"], model: null });
        else if (b["type"] === "tool_use") {
          const name = str(b["name"]);
          if (!name)
            continue;
          const input = asObj(b["input"]);
          const path = str(input?.["path"]) ?? str(input?.["file_path"]) ?? str(input?.["target_file"]);
          if (SHELL2.has(name))
            s.events.push({ kind: "tool", at, tool: "Bash", connector: null, command: str(input?.["command"]), path: null });
          else if (EDIT.has(name))
            s.events.push({ kind: "tool", at, tool: "Edit", connector: null, command: null, path });
          else
            s.events.push({ kind: "tool", at, tool: name, connector: connectorOf(name), command: null, path });
        }
      }
    });
    sessions.set(chat, s);
  }
  return { events: assemble("cursor", sessions, range), found: files.length > 0 };
}

// src/readers/index.ts
function readAll(home, now, codexHome = process.env["CODEX_HOME"] || undefined) {
  const range = { from: bounds(windowFor(now)).from, until: now };
  const found = [];
  const events = [];
  let claudeAllowRules = 0;
  let firstStarted = null;
  let claudeHistory = null;
  const attempts = [
    [
      "claude-code",
      () => {
        const r = readClaude(home, range);
        claudeAllowRules = r.allowRules;
        firstStarted = r.firstStarted;
        claudeHistory = r.history;
        return r;
      }
    ],
    ["codex", () => readCodex(home, range, codexHome)],
    ["cursor", () => readCursor(home, range)]
  ];
  for (const [harness, run] of attempts) {
    try {
      const r = run();
      if (r.found)
        found.push(harness);
      events.push(...r.events);
    } catch {}
  }
  const backfill = [];
  try {
    const cache = readStatsCache(home);
    backfill.push(...cache.days);
    const inWindow = cache.days.some((d) => d.date >= ymd(range.from) && d.date <= ymd(range.until) && (d.toolCalls > 0 || d.sessions > 0));
    if (inWindow && !found.includes("claude-code"))
      found.unshift("claude-code");
    if (cache.first && (!firstStarted || cache.first < firstStarted))
      firstStarted = cache.first;
    backfill.push(...readDailyFile(home).days);
  } catch {}
  return { events, approvals: { claudeAllowRules }, found, firstStarted, backfill, claudeHistory };
}

// src/server.ts
import { createServer } from "node:http";
import { existsSync as existsSync4, readFileSync as readFileSync4 } from "node:fs";

// src/keepHistory.ts
import { lstatSync, readFileSync as readFileSync3, readlinkSync } from "node:fs";
import { dirname as dirname2, join as join7, resolve } from "node:path";
var KEEP_DAYS = 400;
function linkTarget(path, hops = 0) {
  try {
    if (hops < 8 && lstatSync(path).isSymbolicLink())
      return linkTarget(resolve(dirname2(path), readlinkSync(path)), hops + 1);
  } catch {}
  return path;
}
function keepHistory(home) {
  const path = join7(home, ".claude", "settings.json");
  const shown = "~/.claude/settings.json";
  let settings = {};
  try {
    let text = null;
    try {
      text = readFileSync3(path, "utf8");
    } catch (err) {
      if (err.code !== "ENOENT")
        throw err;
    }
    if (text !== null) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { status: 409, body: { error: `${shown} is not valid JSON, so it was left as it is. Fix it, then try again.` } };
      }
      settings = parsed;
    }
    const current = settings["cleanupPeriodDays"];
    const existing = typeof current === "number" && Number.isFinite(current) ? current : 0;
    if (existing >= KEEP_DAYS)
      return { status: 200, body: { retentionDays: existing } };
    writeJsonAtomic(linkTarget(path), { ...settings, cleanupPeriodDays: KEEP_DAYS });
    return { status: 200, body: { retentionDays: KEEP_DAYS } };
  } catch (err) {
    return { status: 500, body: { error: `Could not update ${shown}: ${err instanceof Error ? err.message : String(err)}` } };
  }
}

// src/server.ts
import { dirname as dirname3, join as join8 } from "node:path";
import { fileURLToPath } from "node:url";

// src/fonts.ts
var FONT_FILES = [
  { pkg: "fraunces", family: "Fraunces", weight: 300, style: "normal", file: "fraunces-latin-300-normal.woff2" },
  { pkg: "fraunces", family: "Fraunces", weight: 300, style: "italic", file: "fraunces-latin-300-italic.woff2" },
  ...[400, 600, 700, 800].map((weight) => ({ pkg: "manrope", family: "Manrope", weight, style: "normal", file: `manrope-latin-${weight}-normal.woff2` })),
  ...[400, 500].map((weight) => ({ pkg: "dm-mono", family: "DM Mono", weight, style: "normal", file: `dm-mono-latin-${weight}-normal.woff2` }))
];
var fontFaceCss = () => FONT_FILES.map((f) => `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:${f.style};font-display:swap;src:url(/fonts/${f.file}) format('woff2')}`).join("");

// src/brand.ts
var BRAND = {
  forest: "#1E5A3C",
  mist: "#F8FBF8",
  "mist-2": "#E8F1E9",
  ink: "#12241A",
  "ink-dark": "#071A13",
  sage: "#389560",
  rose: "#C05B6B",
  blush: "#EEB2B8",
  "rose-tint": "#FFEDEE",
  border: "#DDE3DE",
  muted: "#5A675F",
  white: "#FFFFFF"
};
var brandCss = () => `:root{${Object.entries(BRAND).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
var MARK_PATH = "M11 5V27M11 6L21 12L11 18M15 18L22 27";
var markSvg = (size, color = "var(--forest)") => `<svg class="mark" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${MARK_PATH}"/></svg>`;

// src/config.ts
var SITE_URL = "https://agent-wrapped.trappetarn.workers.dev";
var TEAMS_URL = SITE_URL + "/#teams";
var SHARE_URL = "https://github.com/Trappetarn/agent-wrapped";
var SHARE_TARGETS = [
  { id: "x", label: "X", url: "https://x.com/intent/post?text={text}&url={url}" },
  { id: "linkedin", label: "LinkedIn", url: "https://www.linkedin.com/sharing/share-offsite/?url={url}" },
  { id: "reddit", label: "Reddit", url: "https://www.reddit.com/submit?url={url}&title={text}" },
  { id: "bluesky", label: "Bluesky", url: "https://bsky.app/intent/compose?text={text}%20{url}" }
];
var RUN_WAYS = [
  { where: "In a terminal · any agent", commands: ["npx github:Trappetarn/agent-wrapped"] },
  { where: "In Claude Code", commands: ["/plugin install agent-wrapped --marketplace Trappetarn/agent-wrapped", "/wrapped"] }
];

// src/client.ts
var CLIENT_SCRIPT = String.raw`
(function () {
  var D = JSON.parse(document.getElementById("data").textContent);
  var W = D.wrapped, B = D.brand;
  var $ = function (id) { return document.getElementById(id); };
  var num = function (n) { return n.toLocaleString("en-US"); };

  function wire(openId, dlgId, onOpen) {
    $(openId).addEventListener("click", function () { $(dlgId).showModal(); if (onOpen) onOpen(); });
  }
  document.querySelectorAll("[data-close]").forEach(function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });
  document.querySelectorAll("dialog").forEach(function (d) {
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
  });

  function status(el, text, bad) { el.textContent = text; el.className = "status" + (bad ? " err" : ""); }

  // ---- Share cards: drawn natively on a 1080x1920 canvas from the card list in D.cards. ----
  var SANS = "Manrope, system-ui, sans-serif", SERIF = "Fraunces, Georgia, serif", MONO = "'DM Mono', ui-monospace, monospace";
  var MINT = "#BFE3C8", SAGE_LIGHT = "#9FD0B0", GRID = 48;
  var THEMES = {
    dark: { bg: B["ink-dark"], grid: "rgba(248,251,248,0.022)", body: B.mist, eyebrow: "rgba(248,251,248,0.62)", rule: "rgba(248,251,248,0.14)", sub: "rgba(248,251,248,0.62)",
      heroText: B.ink, heroWord: B.forest, heroEyebrow: "rgba(18,36,26,0.78)", heroMark: "rgba(30,90,60,0.12)", heroMarkSmall: B.forest, accent: { forest: SAGE_LIGHT, rose: B.blush }, footMark: B.mist, site: "rgba(248,251,248,0.62)" },
    light: { bg: B.mist, grid: "rgba(30,90,60,0.045)", body: B.ink, eyebrow: B.muted, rule: "rgba(18,36,26,0.12)", sub: B.muted,
      heroText: B.mist, heroWord: MINT, heroEyebrow: "rgba(248,251,248,0.78)", heroMark: "rgba(248,251,248,0.12)", heroMarkSmall: B["mist-2"], accent: { forest: B.forest, rose: B.rose }, footMark: B.forest, site: B.muted }
  };

  function glow(c, x, y, r, rgb, a) {
    var g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(" + rgb + "," + a + ")"); g.addColorStop(1, "rgba(" + rgb + ",0)");
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function grid(c, x0, y0, w, h, color) {
    c.save(); c.beginPath(); c.rect(x0, y0, w, h); c.clip();
    c.strokeStyle = color; c.lineWidth = 2; c.beginPath();
    for (var x = x0 - (x0 % GRID); x <= x0 + w; x += GRID) { c.moveTo(x, y0); c.lineTo(x, y0 + h); }
    for (var y = y0 - (y0 % GRID); y <= y0 + h; y += GRID) { c.moveTo(x0, y); c.lineTo(x0 + w, y); }
    c.stroke(); c.restore();
  }
  // The rune on a 32-unit grid; px is the stroke width in canvas pixels.
  function mark(c, x, y, size, color, px) {
    c.save(); c.translate(x, y); c.scale(size / 32, size / 32);
    c.strokeStyle = color; c.lineWidth = px / (size / 32); c.lineCap = "round"; c.lineJoin = "round";
    c.stroke(new Path2D("M11 5V27M11 6L21 12L11 18M15 18L22 27")); c.restore();
  }
  function setFont(c, font) { c.font = font; return c; }
  function fontAt(font, size) { return font.replace(/\d+px/, size + "px"); }
  // Text with tracking in em, drawn per character so it is measurable and works everywhere.
  function spaced(c, s, x, y, font, color, em, align) {
    setFont(c, font); c.fillStyle = color; c.textBaseline = "alphabetic"; c.textAlign = "left";
    var size = parseFloat(font.match(/(\d+(?:\.\d+)?)px/)[1]), gap = em * size, w = 0, i;
    for (i = 0; i < s.length; i++) w += c.measureText(s[i]).width + gap;
    w -= gap;
    var cx = align === "right" ? x - w : x;
    for (i = 0; i < s.length; i++) { c.fillText(s[i], cx, y); cx += c.measureText(s[i]).width + gap; }
    return w;
  }
  function plain(c, s, x, y, font, color, align) { setFont(c, font); c.fillStyle = color; c.textAlign = align || "left"; c.textBaseline = "alphabetic"; c.fillText(s, x, y); }
  function fitFont(c, s, font, maxW, min) {
    var size = parseInt(font.match(/(\d+)px/)[1], 10);
    while (size > (min || 20)) { setFont(c, fontAt(font, size)); if (c.measureText(s).width <= maxW) break; size -= 2; }
    return fontAt(font, size);
  }
  // Greedy word wrap that measures every line. A word wider than maxW breaks after hyphens, then by character.
  function wrapText(c, s, font, maxW) {
    setFont(c, font);
    var pieces = [];
    s.split(" ").forEach(function (word) {
      var parts = word.split(/(?<=[A-Za-z0-9]-)(?=[A-Za-z0-9])/);
      parts.forEach(function (p, i) {
        if (c.measureText(p).width <= maxW) { pieces.push({ t: p, sp: i === 0 }); return; }
        var cur = "", first = i === 0;
        for (var k = 0; k < p.length; k++) {
          if (cur && c.measureText(cur + p[k]).width > maxW) { pieces.push({ t: cur, sp: first }); first = false; cur = ""; }
          cur += p[k];
        }
        if (cur) pieces.push({ t: cur, sp: first });
      });
    });
    var lines = [], line = "";
    pieces.forEach(function (p) {
      var next = line ? line + (p.sp ? " " : "") + p.t : p.t;
      if (line && c.measureText(next).width > maxW) { lines.push(line); line = p.t; } else line = next;
    });
    if (line) lines.push(line);
    return lines;
  }

  function background(c, th, dark) {
    c.fillStyle = th.bg; c.fillRect(0, 0, 1080, 1920);
    if (dark) { glow(c, 120, 80, 620, "30,90,60", 0.42); glow(c, 1020, 760, 520, "30,90,60", 0.3); glow(c, 300, 1500, 700, "30,90,60", 0.2); }
    else { glow(c, 0, 420, 520, "30,90,60", 0.13); glow(c, 1080, 760, 520, "192,91,107", 0.1); }
    grid(c, 0, 0, 1080, 1920, th.grid);
  }

  function face(c, th, dark) {
    var cx = 700, cy = 330, r = 118;
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
    c.fillStyle = B.forest; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    c.fillStyle = B.rose; c.fillRect(cx - r, cy - r, r * 2, 40);
    plain(c, "sudo", cx, cy - r + 29, "400 24px " + MONO, B.mist, "center");
    c.fillStyle = B.mist; c.beginPath(); c.arc(cx - 40, cy - 8, 16, 0, Math.PI * 2); c.arc(cx + 40, cy - 8, 16, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.roundRect(cx - 40, cy + 44, 80, 14, 7); c.fill();
    c.restore();
  }

  function hero(c, card, th, dark) {
    var x = 150, y = 110, w = 780, h = 720, r = 32;
    c.save(); c.shadowColor = dark ? "rgba(0,0,0,0.45)" : "rgba(7,26,19,0.28)"; c.shadowBlur = 70; c.shadowOffsetY = 28;
    c.fillStyle = dark ? B["mist-2"] : B.forest; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); c.restore();
    c.save(); c.beginPath(); c.roundRect(x, y, w, h, r); c.clip();
    var g = c.createLinearGradient(x, y, x + w, y + h);
    if (dark) { g.addColorStop(0, B["mist-2"]); g.addColorStop(1, B.mist); } else { g.addColorStop(0, "#216143"); g.addColorStop(1, "#19492f"); }
    c.fillStyle = g; c.fillRect(x, y, w, h);
    if (dark) { glow(c, 360, 260, 320, "56,149,96", 0.3); glow(c, 850, 740, 300, "192,91,107", 0.18); grid(c, x, y, w, h, "rgba(18,36,26,0.035)"); }
    else { glow(c, 330, 250, 360, "159,208,176", 0.3); glow(c, 860, 790, 340, "7,26,19", 0.4); grid(c, x, y, w, h, "rgba(248,251,248,0.03)"); }
    if (card.hero === "face") face(c, th, dark); else mark(c, 481, 364, 516, th.heroMark, 22);
    spaced(c, "AGENT ACTIVITY · YEAR IN REVIEW", 204, 179, "400 20px " + MONO, th.heroEyebrow, 0.2);
    mark(c, 840, 154, 36, th.heroMarkSmall, 2.6);
    var tf = fitFont(c, card.title, "300 150px " + SERIF, 672, 60), size = parseInt(tf.match(/(\d+)px/)[1], 10);
    var base = 612;
    spaced(c, "2026", 204, base - size * 0.7 - 62, "400 34px " + MONO, th.heroText, 0.2);
    plain(c, card.title, 204, base, tf, th.heroText);
    plain(c, "Wrapped", 220, 752, "italic 300 150px " + SERIF, th.heroWord);
    c.restore();
    return size;
  }

  var COLS = { 1: [[84, 912]], 2: [[84, 400], [536, 460]] };
  function header(c, th, label, x, y, w) {
    spaced(c, label, x, y, "400 22px " + MONO, th.eyebrow, 0.2);
    c.fillStyle = th.rule; c.fillRect(x, y + 26, w, 2);
  }
  // One list column. Returns {h, lines}: h is the height from the header baseline to the last baseline.
  function listCol(c, th, accent, col, x, w, y, size) {
    header(c, th, col.header, x, y, w);
    var font = "500 " + size + "px " + SANS, lh = Math.round(size * 1.13), gap = 15, indent = 46, by = y + 26 + 50, maxLines = 0;
    col.items.forEach(function (it, i) {
      var rw = 0;
      if (it.right) { setFont(c, "400 24px " + MONO); rw = c.measureText(it.right).width + 24; }
      var tw = w - indent - rw, lines = wrapText(c, it.text, font, tw), ll;
      var tail = [];
      if (it.sub) tail.push({ s: it.sub, font: "400 " + size + "px " + SANS, color: th.sub });
      if (it.note) tail.push({ s: it.note, font: "400 24px " + MONO, color: th.sub });
      var lastX = 0, lastLine;
      lines.forEach(function (l, j) { plain(c, l, x + indent, by + j * lh, font, th.body); });
      lastLine = lines[lines.length - 1]; setFont(c, font); lastX = c.measureText(lastLine).width;
      var ty = by + (lines.length - 1) * lh;
      tail.forEach(function (t) {
        setFont(c, t.font); var tw2 = c.measureText(t.s).width;
        if (lastX + 18 + tw2 > tw) { ty += lh; lastX = 0; lines.push(""); } else lastX += 18;
        plain(c, t.s, x + indent + lastX, ty, t.font, t.color); lastX += tw2;
      });
      maxLines = Math.max(maxLines, lines.length);
      plain(c, String(i + 1).padStart(2, "0"), x, by - 2, "400 22px " + MONO, accent);
      if (it.right) plain(c, it.right, x + w, by, "400 24px " + MONO, th.sub, "right");
      by += (lines.length - 1) * lh + lh + gap;
    });
    return { h: by - lh - gap - y + 24, lines: maxLines };
  }
  function statCol(c, th, accent, col, x, w, y) {
    header(c, th, col.label, x, y, w);
    var top = y + 26, last;
    if (col.kind === "number") {
      var f = fitFont(c, col.value, "300 110px " + SERIF, col.unit ? w - 70 : w, 50);
      last = top + 113; plain(c, col.value, x, last, f, accent);
      if (col.unit) { setFont(c, f); plain(c, col.unit, x + c.measureText(col.value).width + 10, last, "italic 300 56px " + SERIF, accent); }
    } else {
      var font = col.kind === "display" ? "300 92px " + SERIF : "italic 300 56px " + SERIF, lh = col.kind === "display" ? 96 : 57;
      var lines = wrapText(c, col.value, font, w);
      lines.forEach(function (l, i) { plain(c, l, x, top + (col.kind === "display" ? 92 : 66) + i * lh, font, accent); });
      last = top + (col.kind === "display" ? 92 : 66) + (lines.length - 1) * lh;
    }
    if (col.caption) {
      var cl = wrapText(c, col.caption, "400 28px " + SANS, w), cy = last + (col.kind === "number" ? 48 : 46);
      cl.forEach(function (l, i) { plain(c, l, x, cy + i * 33, "400 28px " + SANS, th.body); });
      last = cy + (cl.length - 1) * 33;
    }
    return { h: last - y + 24, lines: 0 };
  }
  // Draws a row with its header baseline at y and returns {h, lines}.
  function drawRow(c, th, accent, row, y, size) {
    var cols = COLS[row.cols.length], h = 0, lines = 0;
    row.cols.forEach(function (col, i) {
      var r = row.kind === "lists" ? listCol(c, th, accent, col, cols[i][0], cols[i][1], y, size) : statCol(c, th, accent, col, cols[i][0], cols[i][1], y);
      h = Math.max(h, r.h); lines = Math.max(lines, r.lines);
    });
    return { h: h, lines: lines };
  }

  function footer(c, card, th, dark, ft) {
    mark(c, 80, ft - 6, 78, th.footMark, 5);
    spaced(c, "RUNA", 172, ft + 42, "300 46px " + SERIF, th.body, 0.28);
    spaced(c, "npx github:Trappetarn/agent-wrapped", 172, ft + 84, "400 24px " + MONO, th.site, 0.08);
    var tf = "italic 300 34px " + SERIF, tl = wrapText(c, card.tagline, tf, 520);
    // The tagline ends on the RUNA baseline and grows upward, so the run command below gets its own row.
    tl.forEach(function (l, i) { plain(c, l, 996, ft + 42 - (tl.length - 1 - i) * 40, tf, dark ? "rgba(248,251,248,0.85)" : B.ink, "right"); });
    return ft + 90;
  }

  var measureCtx = document.createElement("canvas").getContext("2d");
  var FOOT_TOP = 1740, ROWS_TOP = 904, MIN_GAP = 72;
  // Lays the rows out between the hero and the footer, spreading the free space evenly.
  function drawCard(c, card, size) {
    var dark = card.theme === "dark", th = THEMES[card.theme], accent = th.accent[card.accent];
    background(c, th, dark);
    var heroSize = hero(c, card, th, dark);
    var m = card.rows.map(function (row) { return drawRow(measureCtx, th, accent, row, 0, size); });
    var lines = Math.max.apply(null, m.map(function (r) { return r.lines; }).concat([0]));
    var used = m.reduce(function (s, r) { return s + r.h; }, 0);
    var free = FOOT_TOP - 70 - ROWS_TOP - used;
    var gap = Math.max(MIN_GAP, Math.min(200, free / (m.length + 0.5)));
    var y = ROWS_TOP + (gap > MIN_GAP ? gap * 0.5 - 20 : 0), end = y;
    card.rows.forEach(function (row, i) { drawRow(c, th, accent, row, y, size); end = y + m[i].h; y = end + gap; });
    var ft = Math.max(1720, Math.min(1780, end + gap + 30));
    var bottom = footer(c, card, th, dark, ft);
    return { bottom: bottom, end: end, footerTop: ft, lines: lines, heroSize: heroSize };
  }

  var ITEM_SIZES = [30, 28, 26, 24, 22];
  var shrunk = [];
  function draw(card, canvas) {
    var scratch = document.createElement("canvas"); scratch.width = 1080; scratch.height = 1920;
    var pick = ITEM_SIZES[ITEM_SIZES.length - 1];
    for (var i = 0; i < ITEM_SIZES.length; i++) {
      var r = drawCard(scratch.getContext("2d"), card, ITEM_SIZES[i]);
      // Lists wrap to at most 3 lines, the last row clears the footer, and the footer stays on the canvas.
      if (r.lines <= 3 && r.end + 60 <= r.footerTop && r.bottom <= 1890) { pick = ITEM_SIZES[i]; break; }
    }
    var out = drawCard(canvas.getContext("2d"), card, pick);
    if (pick !== ITEM_SIZES[0]) shrunk.push(card.id + ": items " + pick + "px");
    if (out.heroSize < 150) shrunk.push(card.id + ": title " + out.heroSize + "px");
    return out;
  }
  window.__cardNotes = shrunk;

  // ---- Share: one selected card, shared as a file where supported, else downloaded. ----
  var CARDS = D.cards, canvases = {}, chosen = CARDS[0];
  var SHARE_TEXT = "My AI agents' " + W.window.end.slice(0, 4) + ", wrapped: I'm " + W.personality.name + ". What's yours? npx github:Trappetarn/agent-wrapped";
  function select(card, fig) {
    chosen = card;
    document.querySelectorAll("#cardgrid figure").forEach(function (f) { f.setAttribute("aria-pressed", String(f === fig)); });
  }
  function blobOf(cb) { canvases[chosen.id].toBlob(function (b) { if (b) cb(b); }, "image/png"); }
  function fileName() { return "agent-wrapped-" + chosen.id + ".png"; }
  function download() {
    blobOf(function (blob) {
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fileName();
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
  }
  $("share-download").addEventListener("click", download);
  var probe = typeof File === "function" && navigator.canShare && navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] });
  if (probe) {
    $("share-native").hidden = false;
    $("share-native").addEventListener("click", function () {
      blobOf(function (blob) {
        navigator.share({ files: [new File([blob], fileName(), { type: "image/png" })], text: SHARE_TEXT + " " + D.share.url }).catch(function () {});
      });
    });
  }
  D.share.targets.forEach(function (t) {
    var a = document.createElement("a");
    a.className = "link"; a.target = "_blank"; a.rel = "noopener"; a.textContent = t.label;
    a.href = t.url.replace("{text}", encodeURIComponent(SHARE_TEXT)).replace("{url}", encodeURIComponent(D.share.url));
    a.addEventListener("click", download);
    $("share-targets").appendChild(a);
  });
  $("share-copy").addEventListener("click", function () {
    navigator.clipboard.writeText(SHARE_TEXT + " " + D.share.url).then(function () { status($("share-status"), "Copied.", false); }, function () { status($("share-status"), "Could not copy.", true); });
  });

  // Copy buttons next to each way to run Agent Wrapped.
  document.querySelectorAll("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function () {
        b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1500);
      }, function () { b.textContent = "Could not copy"; });
    });
  });

  // The keep-history button: the only write the page can ask for. Nothing happens until the click.
  var keep = $("keep-history");
  if (keep) keep.addEventListener("click", function () {
    var st = $("keep-status");
    keep.disabled = true;
    fetch("/keep-history", { method: "POST", headers: { "x-agent-wrapped": "1" } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body && r.body.error ? r.body.error : "Could not update the setting.");
        st.className = ""; st.textContent = "Done. Claude Code now keeps " + num(r.body.retentionDays) + " days.";
        keep.hidden = true;
      })
      .catch(function (err) {
        keep.disabled = false;
        st.className = "err"; st.textContent = err && err.message ? err.message : "Could not update the setting.";
      });
  });

  var built = false;
  wire("open-cards", "cards", function () {
    if (built) return;
    built = true;
    var fonts = ["300 150px Fraunces", "italic 300 150px Fraunces", "500 30px Manrope", "400 28px Manrope", "400 22px 'DM Mono'"];
    Promise.all(fonts.map(function (f) { return document.fonts.load(f).catch(function () {}); })).then(function () { return document.fonts.ready; }).then(function () {
      var grid = $("cardgrid"); grid.style.setProperty("--n", String(CARDS.length));
      CARDS.forEach(function (card) {
        var fig = document.createElement("figure"), cv = document.createElement("canvas");
        cv.width = 1080; cv.height = 1920; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Share card: " + card.title);
        draw(card, cv);
        fig.tabIndex = 0; fig.setAttribute("role", "button"); fig.setAttribute("aria-pressed", String(card === CARDS[0]));
        fig.addEventListener("click", function () { select(card, fig); });
        fig.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(card, fig); } });
        canvases[card.id] = cv;
        fig.appendChild(cv); grid.appendChild(fig);
      });
    });
  });
})();
`;

// src/cards.ts
var num = (n) => n.toLocaleString("en-US");
var clean = (s) => s.replace(/--/g, "-‌-");
var pairs = (a) => Array.from({ length: Math.ceil(a.length / 2) }, (_, i) => a.slice(i * 2, i * 2 + 2));
var statRows = (cols) => pairs(cols).map((c) => ({ kind: "stats", cols: c }));
function buildCards(w) {
  const agent = w.harnessShare[0];
  const total = w.harnessShare.reduce((s, h) => s + h.count, 0);
  const tagline = "In " + (agent?.name ?? "your agent") + " we trust. In “don’t ask again”, we don’t.";
  const ranked = (header, r) => r.length ? [{ header, items: r.map((x) => ({ text: clean(x.name), note: num(x.count) })) }] : [];
  const common = { tagline };
  const top5Lists = [...ranked("TOP COMMANDS", w.topCommands), ...ranked("TOP CONNECTORS", w.topConnectors)];
  const top5 = {
    ...common,
    id: "top5",
    title: "Top 5",
    theme: "light",
    accent: "forest",
    hero: "rune",
    rows: [
      ...top5Lists.length ? [{ kind: "lists", cols: top5Lists }] : [],
      { kind: "stats", cols: [{ label: "TOOL CALLS", kind: "number", value: num(w.totals.toolCalls) }, ...agent ? [{ label: "TOP AGENT", kind: "italic", value: agent.name }] : []] }
    ]
  };
  const command = w.topCommands[0];
  const connector = w.topConnectors[0];
  const highlights = {
    ...common,
    id: "highlights",
    title: "Highlights",
    theme: "dark",
    accent: "forest",
    hero: "rune",
    rows: statRows([
      ...agent ? [{ label: "TOP AGENT", kind: "italic", value: agent.name, caption: Math.round(agent.count / total * 100) + "% of tool calls" }] : [],
      ...command ? [{ label: "TOP COMMAND", kind: "italic", value: clean(command.name), caption: num(command.count) + " runs" }] : [],
      ...connector ? [{ label: "TOP CONNECTOR", kind: "italic", value: clean(connector.name), caption: num(connector.count) + " calls" }] : [],
      { label: "AGENT HOURS", kind: "number", value: num(w.totals.agentHours), unit: "h" }
    ])
  };
  const p = w.personality;
  const personality = {
    ...common,
    id: "personality",
    title: "Personality",
    theme: "dark",
    accent: "forest",
    hero: "face",
    rows: [
      { kind: "stats", cols: [...p.agentAgeDays !== null ? [{ label: "AGENT AGE", kind: "number", value: num(p.agentAgeDays) + (p.agentAgeIsMinimum ? "+" : ""), unit: p.agentAgeDays === 1 && !p.agentAgeIsMinimum ? "day" : "days" }] : [], { label: "TRUST STATUS", kind: "italic", value: p.trustStatus }] },
      { kind: "stats", cols: [{ label: "PERSONALITY", kind: "display", value: p.name }] },
      { kind: "stats", cols: [{ label: "TOP GENRE", kind: "italic", value: p.genre }, { label: "FAVOURITE HANGOUT", kind: "italic", value: p.hangout }] }
    ]
  };
  const tracks = {
    ...common,
    id: "tracks",
    title: "Top tracks",
    theme: "light",
    accent: "rose",
    hero: "rune",
    rows: [
      ...w.tracks.length ? [{ kind: "lists", cols: [{ header: "YOUR TOP TRACKS", items: w.tracks.map((t) => ({ text: clean(t.title), sub: "(" + clean(t.mix) + ")", right: num(t.plays) })) }] }] : [],
      { kind: "stats", cols: [{ label: "TOP GENRE", kind: "italic", value: p.genre }, { label: "PLAYS", kind: "number", value: num(w.totals.toolCalls) }] }
    ]
  };
  return [top5, highlights, personality, tracks];
}

// src/page.ts
var esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var num2 = (n) => n.toLocaleString("en-US");
var MONTHS2 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var COUNT_WORDS = ["zero", "one", "two", "three", "four", "five"];
function parseYmd2(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
var shortDate = (s) => `${parseYmd2(s).getDate()} ${MONTHS2[parseYmd2(s).getMonth()]}`;
function heatLayout(year) {
  const offset = new Date(year, 0, 1).getDay();
  const days = Math.round((new Date(year + 1, 0, 1).getTime() - new Date(year, 0, 1).getTime()) / 86400000);
  const monthCols = Array.from({ length: 12 }, (_, m) => Math.floor((offset + Math.round((new Date(year, m, 1).getTime() - new Date(year, 0, 1).getTime()) / 86400000)) / 7));
  return { offset, days, columns: Math.ceil((offset + days) / 7), monthCols };
}
function coverageRow(w) {
  const c = w.coverage;
  const line = c.cutOff && c.detailSince !== null && c.retentionDays !== null ? `<span id="coverage">Detailed history starts ${shortDate(c.detailSince)}. Claude Code deletes logs older than ${num2(c.retentionDays)} days.</span>` : "";
  const button = c.cutOff || c.retentionDays !== null && c.retentionDays < 366 ? `<button class="mini" id="keep-history" type="button">Keep a year of history</button><span id="keep-status" role="status"></span>` : "";
  return line || button ? `<p class="cov">${line}${button}</p>` : "";
}
function heatmap(w) {
  const nonzero = w.daily.filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => nonzero[Math.min(nonzero.length - 1, Math.floor(nonzero.length * p))] ?? 1;
  const [t1, t2] = [q(0.4), q(0.75)];
  const start = parseYmd2(w.window.start);
  const layout = heatLayout(start.getFullYear());
  const streak = w.longestStreak;
  const cells = Array.from({ length: layout.days }, (_, i) => {
    const day = new Date(start.getFullYear(), 0, 1 + i);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const first = i === 0 ? ` style="grid-row-start:${layout.offset + 1}"` : "";
    if (i >= w.daily.length)
      return `<i class="d future"${first}></i>`;
    const n = w.daily[i];
    const level = n === 0 ? 0 : n <= t1 ? 1 : n <= t2 ? 2 : 3;
    const inStreak = streak !== null && key >= streak.start && key <= streak.end;
    return `<i class="d l${level}${inStreak ? " st" : ""}"${first} title="${key}: ${num2(n)} tool calls"></i>`;
  });
  const months = layout.monthCols.map((col, m) => `<span style="left:calc(${col} * var(--step))">${MONTHS2[m]}</span>`).join("");
  return `<div class="heat" style="width:calc(${layout.columns} * var(--step) - var(--gap))"><div class="heatgrid" role="img" aria-label="Tool calls per day">${cells.join("")}</div><div class="months">${months}</div>${coverageRow(w)}</div>`;
}
var head = (left, right = "") => `<h3 class="thead"><span>${left}</span>${right ? `<span>${right}</span>` : ""}</h3>`;
var rank = (i) => `<span class="tr">${String(i + 1).padStart(2, "0")}</span>`;
var plural = (n, word) => `${num2(n)}<small> ${word}${n === 1 ? "" : "s"}</small>`;
function ranked2(rows) {
  return `<ol class="ranks">${rows.map((r, i) => `<li>${rank(i)}<span class="tt">${esc(r.name)}</span><span class="tn">${num2(r.count)}</span></li>`).join("")}</ol>`;
}
function bigStat(label, value, sub) {
  return `<div class="big">${head(label)}<span class="bv">${value}</span><span class="bs">${sub}</span></div>`;
}
function compact(n) {
  if (n < 1000)
    return String(Math.round(n));
  const units = [[1000, "K"], [1e6, "M"], [1e9, "B"]];
  for (const [size, suffix] of units) {
    const v = Math.round(n / size * 10) / 10;
    if (v < 1000 || suffix === "B")
      return `${v}${suffix}`;
  }
  return String(Math.round(n));
}
function summaryCard(w) {
  const s = w.longestStreak;
  const streak = s ? bigStat("Longest streak", plural(s.days, "day"), `${shortDate(s.start)} – ${shortDate(s.end)}, outlined`) : "";
  return `<section class="card sheet summary"><div class="bigs">${bigStat("Tool calls", num2(w.totals.toolCalls), `${num2(w.totals.agentHours)} agent hours · ${num2(w.totals.sessions)} session${w.totals.sessions === 1 ? "" : "s"}${w.tokens ? ` · ${compact(w.tokens.total)} tokens` : ""}`)}${streak}</div>${heatmap(w)}</section>`;
}
function toolsCard(w) {
  if (w.topTools.length === 0)
    return "";
  return `<section class="card sheet">${head("Top tools", "Calls")}${ranked2(w.topTools)}</section>`;
}
function connectorsCard(w) {
  if (w.topConnectors.length === 0)
    return "";
  return `<section class="card sheet">${head("Top connectors", "Calls")}${ranked2(w.topConnectors)}</section>`;
}
var RISK_CHARGES = new Set(["pushMain", "readEnv", "rmRf", "forcePush", "curlSh"]);
var MAX_CHARGES = 5;
function chargesCard(w) {
  if (w.charges.length === 0)
    return "";
  const shown = [...w.charges].sort((a, b) => b.count - a.count).slice(0, MAX_CHARGES);
  const n = shown.length;
  const title = `Charged with vibe coding, on ${COUNT_WORDS[n] ?? String(n)} ${n === 1 ? "count" : "counts"}`;
  const rows = shown.map((c) => `<li${RISK_CHARGES.has(c.id) ? ' class="risk"' : ""}><span class="cn">${num2(c.count)}<small>×</small></span><span class="cl">${esc(c.label)}</span></li>`).join("");
  return `<section class="card sheet charges"><span class="stamp" aria-hidden="true">GUILTY</span>${head("The charge sheet")}<span class="ctitle">${title}</span><ol class="${n >= 4 ? "many" : ""}">${rows}</ol></section>`;
}
function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}
function highlightsRow(w) {
  const { busiestDay: b, longestSession: l, topProject: p } = w.highlights;
  const items = [
    b ? `<span>Busiest day <strong>${esc(shortDate(b.date))}</strong>, ${num2(b.toolCalls)} calls</span>` : "",
    l ? `<span>Longest session <strong>${esc(duration(l.minutes))}</strong></span>` : "",
    p ? `<span class="proj">Top project <strong>${esc(p.name)}</strong></span>` : ""
  ].filter(Boolean);
  return items.length ? `<div class="bs hl">${items.join("<i> · </i>")}</div>` : "";
}
function hoursCard(w) {
  const total = w.hours.reduce((a, b) => a + b, 0);
  if (total === 0 || w.rushHour === null)
    return "";
  const max = Math.max(...w.hours);
  const r = w.rushHour;
  const inRush = (h) => (h - r.from + 24) % 24 < 3;
  const bars = w.hours.map((n, h) => `<i class="${inRush(h) ? "rushbar" : ""}" style="height:${Math.max(2, Math.round(n / max * 100))}%" title="${String(h).padStart(2, "0")}:00: ${num2(n)}"></i>`).join("");
  const hh = (h) => `${String(h).padStart(2, "0")}:00`;
  const latest = w.latestStart ? `<span class="bs">Latest session start: <strong>${esc(w.latestStart.time)}</strong>, a ${esc(w.latestStart.weekday)} in ${esc(w.latestStart.month)}</span>` : "";
  return `<section class="card sheet hours">${head("When your agents work")}<span class="rush">${hh(r.from)}–${hh(r.to)}<small> rush hour</small></span><div class="bars" role="img" aria-label="Tool calls by hour of day">${bars}</div><div class="axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>${latest}${highlightsRow(w)}</section>`;
}
function personalityCard(w) {
  const p = w.personality;
  const fact = (label, value, cls, wide = false) => `<div${wide ? ' class="wide"' : ""}><dt>${label}</dt><dd class="${cls}">${value}</dd></div>`;
  const age = p.agentAgeDays !== null ? fact("Agent age", `${num2(p.agentAgeDays)}${p.agentAgeIsMinimum ? "+" : ""}<small> ${p.agentAgeDays === 1 && !p.agentAgeIsMinimum ? "day" : "days"}</small>`, "age") : "";
  const cut = p.name.lastIndexOf(" ");
  const title = cut > 0 ? `${esc(p.name.slice(0, cut))} <em>${esc(p.name.slice(cut + 1))}</em>` : `<em>${esc(p.name)}</em>`;
  return `<section class="card soul"><div class="hero"><span class="hyear" aria-hidden="true">${esc(w.window.end.slice(0, 4))}</span><span class="htitle"><span class="sr">Personality: </span>${title}</span><div class="face" aria-hidden="true"><b class="cap"><em>sudo</em></b><i class="eye e1"></i><i class="eye e2"></i><i class="mouth"></i></div></div>
<dl class="facts">${age}${fact("Trust status", esc(p.trustStatus), "trust")}${fact("Favourite hangout", esc(p.hangout), "line", true)}</dl></section>`;
}
function tracksCard(w) {
  if (w.tracks.length === 0)
    return "";
  const rows = w.tracks.map((t, i) => `<li>${rank(i)}<span class="tt">${esc(t.title)} <span class="mix">(${esc(t.mix)})</span></span><span class="tn">${num2(t.plays)}</span></li>`).join("");
  return `<section class="card sheet tracks">${head("Your top tracks", "Plays")}<ol class="ranks">${rows}</ol></section>`;
}
function midRight(w) {
  const inner = chargesCard(w) + modelCard(w);
  return inner ? `<div class="midr">${inner}</div>` : "";
}
function modelCard(w) {
  if (w.topModel === null)
    return "";
  const models = w.topModel.models;
  const total = models.reduce((a, m) => a + m.count, 0);
  const pct = (n) => n > 0 && n / total * 100 < 1 ? "<1" : String(Math.round(n / total * 100));
  const segs = models.map((m, i) => `<div class="m${i}" style="width:${m.count / total * 100}%"></div>`).join("");
  const legend = models.map((m, i) => `<span><i class="m${i}"></i>${esc(m.name)} ${pct(m.count)}%</span>`).join("");
  const aria = models.map((m) => `${m.name} ${pct(m.count)}%`).join(", ");
  return `<section class="card sheet model">${head("Top model")}<span class="mval">${esc(models[0].name)}<small>${pct(models[0].count)}%</small></span><div class="segs" role="img" aria-label="${esc(aria)}">${segs}</div><div class="legend">${legend}</div></section>`;
}
function dateRange(w) {
  const first = w.daily.findIndex((n) => n > 0);
  const ws = parseYmd2(w.window.start);
  const s = first > 0 ? new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + first) : ws;
  const e = parseYmd2(w.window.end);
  return `${MONTHS2[s.getMonth()]} ${s.getDate()} – ${MONTHS2[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
}
var SHARE_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6h14v-6"/></svg>`;
var ARROW = `<svg class="arrow" width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="var(--white)"/><path d="M6.5 11h9M11.5 7l4 4-4 4" stroke="var(--forest)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
var runWays = () => `<section class="ways" aria-labelledby="ways-h"><h3 id="ways-h">Friends can run theirs ${RUN_WAYS.length === 2 ? "two ways" : "these ways"}</h3>${RUN_WAYS.map((r) => `<div class="way"><span class="where">${esc(r.where)}</span><ol>${r.commands.map((c) => `<li><code>${esc(c)}</code><button class="link" type="button" data-copy="${esc(c)}" aria-label="Copy ${esc(c)}">Copy</button></li>`).join("")}</ol></div>`).join("")}</section>`;
function renderPage(w) {
  const data = JSON.stringify({ wrapped: w, share: { url: SHARE_URL, targets: SHARE_TARGETS }, brand: BRAND, cards: buildCards(w) }).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const harnesses = w.harnesses.map((h) => HARNESS_NAME[h]).join(" · ");
  const empty = w.totals.toolCalls === 0;
  const body = empty ? `<section class="card sheet empty">${head("Nothing to wrap yet")}<p class="ctitle">No Claude Code, Codex or Cursor history found for ${w.window.start.slice(0, 4)} on this laptop.</p></section>` : `<div class="main"><div class="left">${summaryCard(w)}<div class="mid"><div class="midl"><div class="toprow">${toolsCard(w)}${connectorsCard(w)}</div>${hoursCard(w)}</div>${midRight(w)}</div></div><div class="right">${personalityCard(w)}${tracksCard(w)}</div></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent Wrapped ${w.window.end.slice(0, 4)}</title>
<style>${fontFaceCss()}${CSS}</style></head><body>
<div class="app">
<div class="backdrop" aria-hidden="true"></div>
<nav><span class="navnote scope">Counts this computer only. Cloud sessions and other computers are not included.</span><span class="navnote">Agent Wrapped · by</span><span class="lockup" role="img" aria-label="Runa">${markSvg(13)}<span class="wm" aria-hidden="true">UNA</span></span></nav>
<header><div><p class="eyebrow">${dateRange(w)}${harnesses ? ` · ${esc(harnesses)}` : ""}</p><h1>Your agents' ${w.window.end.slice(0, 4)},<br><em>wrapped.</em></h1></div>
<div class="btns"><button class="pill share" id="open-cards" type="button">${SHARE_ICON}Share</button>
<a class="pill primary cta" href="${TEAMS_URL}" target="_blank" rel="noopener">Talk agent safety with us${ARROW}</a></div></header>
${body}
</div>
<dialog id="cards"><div class="mh"><h2>Share your Wrapped</h2><button class="x" data-close aria-label="Close">×</button></div>
<p class="note">Pick a card. Cards are drawn on your laptop; nothing is uploaded until you post it.</p>
<div class="cardgrid" id="cardgrid"></div>
<div class="sharebar"><button class="pill primary" id="share-native" type="button" hidden>Share image…</button><button class="pill" id="share-download" type="button">Download image</button><span class="sharevia">or post on</span><span id="share-targets"></span><button class="link" id="share-copy" type="button">Copy text</button><p class="status" id="share-status" role="status"></p></div>
<p class="fine">X, LinkedIn, Reddit and Bluesky open with your text filled in. Attach the downloaded image there.</p>
${runWays()}</dialog>
<script type="application/json" id="data">${data}</script>
<script>${CLIENT_SCRIPT}</script>
</body></html>`;
}
var CSS = `${brandCss()}
.share{gap:8px}
.pill.primary.cta{background:var(--ink-dark);border-color:var(--ink-dark)}
.pill.cta{height:52px;padding:0 12px 0 24px;font-size:16px}
/* The two header buttons use Fraunces, Runa's wordmark and headline face. Only Light (300) is bundled. */
header .pill{font:300 18px/1 Fraunces,Georgia,serif}header .pill.cta{font-size:20px}
.cardgrid figure{cursor:pointer;border-radius:14px;outline:2px solid transparent;outline-offset:4px}
.cardgrid figure[aria-pressed="true"]{outline-color:var(--forest)}
.sharebar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin-top:14px}
.sharevia{font-size:13px;color:var(--muted)}
.ways{margin-top:16px;padding-top:14px;border-top:1px solid var(--border);display:grid;grid-template-columns:max-content minmax(0,1fr);gap:10px 28px}
@media (max-width:760px){.ways{grid-template-columns:minmax(0,1fr)}}
.ways h3{grid-column:1/-1;margin:0;font:300 19px/1.2 Fraunces,Georgia,serif}
.way{display:flex;flex-direction:column;gap:6px;min-width:0}
.where{font:700 11px Manrope,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.way ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.way li{display:flex;align-items:center;gap:10px;min-width:0}
.way code{flex:1;min-width:0;overflow-wrap:anywhere;padding:7px 10px;border-radius:10px;background:var(--white);border:1px solid var(--border);font:400 13px/1.35 "DM Mono",ui-monospace,monospace;color:var(--ink)}
:root{--mono:'DM Mono',ui-monospace,SFMono-Regular,Menlo,monospace}
*{box-sizing:border-box}body{--pad:clamp(20px,calc(17.5vh - 110px),40px);margin:0;background:var(--mist);color:var(--ink);font-family:Manrope,system-ui,-apple-system,'Segoe UI',sans-serif}
/* Why: the date line and byline are 28px rows with 11–12px text, so their ink starts 6px below the row top. Pulling the top padding up by that 6px makes the visible gap at the top match the left, right and bottom. */
.app{position:relative;height:100vh;min-height:700px;padding:calc(var(--pad) - 6px) var(--pad) var(--pad);display:flex;flex-direction:column;gap:12px}
.backdrop{position:absolute;left:0;right:0;top:0;height:200px;z-index:-1;background:radial-gradient(520px 200px at 12% 0%,color-mix(in srgb,var(--forest),transparent 82%),transparent),radial-gradient(420px 180px at 92% 20%,color-mix(in srgb,var(--rose),transparent 88%),transparent)}
/* Why: the byline sits in the top-right corner on the same line as the date eyebrow, not on a row of its own. Both are 28px tall and start at the same top, so their centres line up. */
nav{position:absolute;top:calc(var(--pad) - 6px);right:var(--pad);z-index:1;display:flex;justify-content:flex-end;align-items:center;gap:10px;height:28px}
header .eyebrow{line-height:28px}.navnote{font-size:12px;color:var(--muted)}
.navnote.scope{margin-right:14px}
.cov{margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;font-size:12px;color:var(--muted)}
.mini{height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--border);background:var(--white);color:var(--forest);font:700 12px Manrope,system-ui,sans-serif;cursor:pointer}
#keep-status.err{color:var(--rose)}
header{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex:none}
.eyebrow{display:block;margin:0 0 4px;font-family:var(--mono);font-size:11px;font-weight:400;letter-spacing:.2em;text-transform:uppercase;color:var(--forest)}
h1{margin:0;font-family:Fraunces,Georgia,serif;font-weight:300;font-size:40px;line-height:1.02}h1 em{font-style:italic;color:var(--forest)}
.btns{display:flex;gap:10px;align-items:center}
.pill{height:44px;padding:0 18px;border-radius:999px;border:1px solid var(--border);background:var(--white);color:inherit;font:700 14px Manrope,system-ui,sans-serif;cursor:pointer;display:inline-flex;align-items:center;text-decoration:none}
.pill.primary{gap:12px;padding-right:10px;background:var(--forest);border-color:var(--forest);color:var(--mist)}
.link{padding:0 2px 3px;border:0;border-bottom:1px solid var(--forest);background:none;color:var(--forest);font:600 14px Manrope,system-ui,sans-serif;cursor:pointer;text-decoration:none}.btns{gap:22px}
button:focus-visible,a:focus-visible{outline:3px solid var(--rose);outline-offset:2px}
.main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,3fr) minmax(280px,1fr);gap:14px}
.left,.right{min-height:0;display:flex;flex-direction:column;gap:14px}
.card{border-radius:22px;padding:18px 20px;min-height:0}
h3{margin:0;font-size:13px;font-weight:700;color:var(--muted)}
.sheet.summary{flex:none;padding:16px 24px;flex-direction:row;align-items:center;gap:28px}
.bigs{flex:none;min-width:210px;display:flex;flex-direction:column;gap:10px}.bigs .bs{white-space:nowrap}
.heat{--cell:10px;--gap:3px;--step:calc(var(--cell) + var(--gap));flex:none;max-width:100%;display:flex;flex-direction:column;gap:6px;overflow:hidden}
.heatgrid{display:grid;grid-template-rows:repeat(7,var(--cell));grid-auto-flow:column;grid-auto-columns:var(--cell);gap:var(--gap)}
.d{width:var(--cell);height:var(--cell);border-radius:3px;display:block;background:var(--mist-2)}
.l1{background:color-mix(in srgb,var(--mist-2),var(--forest) 35%)}.l2{background:color-mix(in srgb,var(--mist-2),var(--forest) 65%)}.l3{background:var(--forest)}
.d.st{box-shadow:0 0 0 1.5px var(--rose)}
.months{position:relative;height:14px;font-family:var(--mono);font-size:11px;color:var(--muted)}.months span{position:absolute;top:0}.d.future{background:none;box-shadow:inset 0 0 0 1px var(--border)}
.mid{flex:1;min-height:0;display:flex;gap:14px}
.midl{flex:2;min-width:0;display:flex;flex-direction:column;gap:14px}
.midr{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:14px}
.toprow{flex:none;display:flex;gap:14px}.toprow .card{flex:1;min-width:0}
.axis{display:flex;justify-content:space-between;font-family:var(--mono);font-size:11px;color:var(--muted)}
.hl{display:flex;white-space:nowrap}.hl span{flex:none}.hl i{font-style:normal;white-space:pre}.hl .proj{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.empty{max-width:520px}
dialog{border:1px solid color-mix(in srgb,var(--white),transparent 30%);border-radius:24px;padding:24px 28px;max-width:min(980px,94vw);max-height:92vh;overflow:auto;background:color-mix(in srgb,var(--white),transparent 45%);backdrop-filter:blur(22px) saturate(150%);box-shadow:0 30px 80px -20px color-mix(in srgb,var(--forest),transparent 65%);color:var(--ink)}
dialog::backdrop{background:color-mix(in srgb,var(--ink-dark),transparent 45%)}
.mh{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}.mh h2{margin:0;font:300 26px/1.2 Fraunces,Georgia,serif}
.x{border:0;background:none;font-size:28px;line-height:1;cursor:pointer;color:var(--muted)}
.note,.fine{color:var(--muted);font-size:14px;line-height:1.4}.fine{font-size:12px}
.cardgrid{display:grid;grid-template-columns:repeat(var(--n,4),minmax(0,1fr));gap:16px;width:min(calc(var(--n,4)*225px),86vw)}
.cardgrid figure{margin:0;display:flex;flex-direction:column;gap:8px}.cardgrid canvas{width:100%;aspect-ratio:9/16;border-radius:16px;background:var(--ink-dark)}
.cardgrid .pill{height:38px;justify-content:center;font-size:13px}
.status{margin:0;font-size:13px;min-height:1em}.status.err{color:var(--rose)}
pre{background:var(--white);border:1px solid var(--border);border-radius:12px;padding:12px;font:13px var(--mono);overflow:auto;max-height:50vh}.row{display:flex;gap:14px;align-items:center}
.by{margin:8px 0 0;display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted)}.lockup{display:inline-flex;align-items:center;gap:6px;color:var(--forest)}
/* The rune stands in for the R: cap height, one letter-space before UNA, foot on the baseline. */
nav .lockup{gap:.2em;font-size:15px;align-items:baseline}nav .lockup .mark{position:relative;top:1.5px;margin-left:-4px}
.wm{font:300 15px Fraunces,Georgia,serif;letter-spacing:.42em;margin-right:-.42em;color:var(--ink)}
@keyframes settle{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.card{animation:settle .8s ease-out both}.right .card{animation-delay:.1s}
.soul,.tracks{--mint:#9FD0B0;--accent:var(--forest);--rule:rgb(18 36 26 / .16);--sub:rgb(18 36 26 / .72);color:var(--ink);border:1px solid color-mix(in srgb,var(--mint),var(--forest) 18%)}
.soul{flex:none;padding:12px;overflow:hidden;display:flex;flex-direction:column;gap:12px;background:radial-gradient(120% 60% at 0% 0%,color-mix(in srgb,var(--mist),transparent 55%),transparent 70%),var(--mint)}
.hero{flex:none;position:relative;overflow:hidden;border-radius:16px;padding:84px 14px 12px;display:flex;flex-direction:column;justify-content:flex-end;gap:4px;color:var(--ink);background:linear-gradient(135deg,var(--mist-2),var(--mist));box-shadow:0 10px 24px rgb(18 36 26 / .14)}
.hyear{position:absolute;left:14px;top:12px;font:400 11px var(--mono);letter-spacing:.2em;color:rgb(18 36 26 / .78)}
.htitle{font:300 28px/1 Fraunces,Georgia,serif}
.htitle em{color:var(--forest);font-style:italic}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.face{position:absolute;right:16px;top:12px;width:64px;height:64px;border-radius:50%;overflow:hidden;background:var(--forest)}
.face .cap{position:absolute;left:0;top:0;right:0;height:13px;background:var(--rose);display:flex;justify-content:center;align-items:center}
.face .cap em{font:normal 7px var(--mono);color:var(--mist)}
.face .eye{position:absolute;top:26px;width:9px;height:9px;border-radius:50%;background:var(--mist)}
.face .e1{left:18px}.face .e2{right:18px}
.face .mouth{position:absolute;left:24px;top:43px;width:16px;height:4px;border-radius:2px;background:var(--mist)}
.facts{flex:none;margin:0;padding:0 8px 8px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px}
.facts>div{min-width:0;display:flex;flex-direction:column}
.facts .wide{grid-column:span 2}
dt{font:400 10px var(--mono);letter-spacing:.2em;text-transform:uppercase;color:var(--sub);padding-bottom:5px;margin-bottom:6px;border-bottom:1px solid var(--rule)}
dd{margin:0;color:var(--forest);font-family:Fraunces,Georgia,serif;font-weight:300}
.age{font-size:30px;line-height:1}
.age small{font-size:16px;font-style:italic}
.trust{font-size:18px;line-height:1.15;font-style:italic}
.line{font-size:17px;line-height:1.25;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mix{color:var(--sub,var(--muted));font-weight:400}
/* The light share card: mist on a faint forest grid, mono eyebrows over hairlines, forest accent. */
.sheet{--accent:var(--forest);--rule:rgb(18 36 26 / .12);display:flex;flex-direction:column;gap:8px;color:var(--ink);border:1px solid var(--border);background:linear-gradient(rgb(30 90 60 / .045) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,rgb(30 90 60 / .045) 1px,transparent 1px) 0 0/24px 24px,var(--mist)}
.thead{margin:0;display:flex;justify-content:space-between;align-items:baseline;gap:10px;font:400 10px var(--mono);letter-spacing:.2em;text-transform:uppercase;color:var(--sub,var(--muted));padding-bottom:6px;border-bottom:1px solid var(--rule)}
.ranks{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.ranks li{display:flex;align-items:baseline;gap:10px}
.tr{font:400 11px var(--mono);color:var(--accent);flex:none}
/* Why: Manrope's standard ligature draws "--" as one dash, which would misspell CLI flags in names. */
.tt{flex:1;min-width:0;font-size:13px;line-height:1.3;font-weight:500;overflow-wrap:anywhere;font-variant-ligatures:no-common-ligatures}
.tn{font:12px var(--mono);color:var(--sub,var(--muted))}
.big{display:flex;flex-direction:column}
.bv{font:300 40px/1.05 Fraunces,Georgia,serif;color:var(--accent);margin-top:4px}.bv small,.rush small{font-size:.5em;font-style:italic}.cn small{font-size:.75em}
.bs{font-size:12px;line-height:1.35;color:var(--ink)}.bs strong{font-weight:700}
.hours{flex:1}.rush{font:italic 300 22px/1.1 Fraunces,Georgia,serif;color:var(--accent)}
.bars{flex:1;min-height:16px;display:flex;align-items:flex-end;gap:3px}.bars i{flex:1;border-radius:4px 4px 0 0;background:rgb(30 90 60 / .12)}.bars i.rushbar{background:var(--forest)}
.charges{position:relative;flex:1;min-width:0;padding:18px 20px}
.ctitle{display:block;font:300 22px/1.15 Fraunces,Georgia,serif}
.stamp{position:absolute;right:16px;top:12px;transform:rotate(-8deg);border:2px solid var(--rose);color:var(--rose);background:var(--mist);border-radius:6px;padding:1px 9px;font:500 13px var(--mono);letter-spacing:.12em}
.charges ol{flex:1;margin:0;padding:0;list-style:none;display:flex;flex-direction:column;justify-content:flex-start}.charges ol.many{justify-content:space-evenly}
.charges li{display:flex;align-items:baseline;gap:14px;padding:7px 0;border-bottom:1px solid var(--rule)}.charges li:last-child{border-bottom:0}
.charges li.risk{background:var(--rose-tint);margin:0 -20px;padding-left:20px;padding-right:20px}.charges li.risk .cn{color:var(--rose)}
.cn{font:300 28px/1 Fraunces,Georgia,serif;min-width:72px;color:var(--accent)}.cl{font-size:14px;line-height:1.3}
.model{flex:none;padding:12px 20px;gap:6px}
.mval{font:italic 300 22px/1.1 Fraunces,Georgia,serif;color:var(--accent);display:flex;align-items:baseline;justify-content:space-between;gap:10px}.mval small{font:400 12px var(--mono);font-style:normal;color:var(--muted)}
.segs{display:flex;height:8px;border-radius:999px;overflow:hidden;background:rgb(30 90 60 / .12)}.m0{background:var(--forest)}.m1{background:var(--sage)}.m2{background:#9FD0B0}.m3{background:var(--blush)}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font:10px var(--mono);color:var(--muted)}.legend i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px}
/* Top tracks takes the mint card theme, like Personality: ink text, forest ranks, dark hairlines. */
/* The hero stays compact; Top tracks takes the column's spare height, or Personality does when it is alone. */
.soul:last-child,.soul:last-child .hero{flex:1}
.tracks .ranks{flex:1;justify-content:space-evenly}
.tracks{flex:1;padding:16px 20px;gap:8px;background:linear-gradient(rgb(18 36 26 / .04) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,rgb(18 36 26 / .04) 1px,transparent 1px) 0 0/24px 24px,radial-gradient(120% 80% at 100% 100%,color-mix(in srgb,var(--mist),transparent 60%),transparent 70%),var(--mint)}
/* Short windows: the charge sheet tightens so all its counts stay inside the tile. */
@media (max-height:860px){.charges{gap:6px;padding:14px 20px}.ctitle{font-size:19px}.charges li{padding-block:4px}.cn{font-size:22px;min-width:60px}.cl{font-size:13px}}
@media (max-width:1360px){.heat{--cell:9px;--gap:2px}}
/* Five charges (the cap) on a short window: tighter rows so the count stays inside the tile. */
@media (max-height:800px){.charges ol.many li{padding-block:2px}.charges ol.many .cn{font-size:19px;min-width:52px}}
@media (prefers-reduced-motion:reduce){.card{animation:none}*{transition:none!important}}
@media (max-width:1100px),(max-height:700px){.app{height:auto;padding:14px 20px 20px}nav{position:static}header{flex-direction:column;align-items:flex-start}.btns{flex-wrap:wrap}.main{display:flex;flex-direction:column}.sheet.summary{flex-direction:column;align-items:flex-start}.mid,.toprow{flex-direction:column}.cardgrid{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

// src/server.ts
var FONT_DIR = [join8(dirname3(fileURLToPath(import.meta.url)), "fonts"), join8(dirname3(fileURLToPath(import.meta.url)), "../dist/fonts")].find(existsSync4);
var FONT_NAMES = new Set(FONT_FILES.map((f) => f.file));
function serve(wrapped, home, port = 4747) {
  const html = renderPage(wrapped);
  let boundPort = 0;
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") {
      res.writeHead(403).end("Forbidden");
      return;
    }
    if (req.url === "/keep-history") {
      const origin = req.headers.origin;
      const own = origin === `http://localhost:${boundPort}` || origin === `http://127.0.0.1:${boundPort}`;
      if (req.method !== "POST" || !own || req.headers["x-agent-wrapped"] !== "1") {
        res.writeHead(403).end("Forbidden");
        return;
      }
      req.resume();
      const r = keepHistory(home);
      res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(r.body));
      return;
    }
    if (req.method === "GET" && (req.url === "/" || req.url?.startsWith("/?"))) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html);
    } else if (req.method === "GET" && req.url?.startsWith("/fonts/") && FONT_DIR && FONT_NAMES.has(req.url.slice(7))) {
      res.writeHead(200, { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable" }).end(readFileSync4(join8(FONT_DIR, req.url.slice(7))));
    } else {
      res.writeHead(404).end("Not found");
    }
  });
  return new Promise((resolve, reject) => {
    const tryPort = (p, left) => {
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && left > 0)
          tryPort(p + 1, left - 1);
        else
          reject(err);
      });
      server.listen(p, "127.0.0.1", () => {
        boundPort = server.address().port;
        resolve({ server, port: boundPort });
      });
    };
    tryPort(port, 20);
  });
}

// src/cli.ts
var args = process.argv.slice(2);
var flag = (n) => args.includes(n);
var homeArg = args.indexOf("--home");
function openBrowser(url) {
  const [cmd, argv] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, argv, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {}
}
async function main() {
  if (flag("--help") || flag("-h")) {
    console.log([
      "agent-wrapped [--no-open] [--json] [--no-save]",
      "  Reads local Claude Code, Codex and Cursor history and opens a report on http://localhost:4747.",
      "  --no-open  print the URL, do not open a browser",
      "  --json     print the computed report as JSON and exit",
      "  --no-save  do not write ~/.agent-wrapped/daily.json (dates and counts per day, kept for next year's report)"
    ].join(`
`));
    return;
  }
  const now = new Date;
  const home = (homeArg >= 0 ? args[homeArg + 1] : undefined) ?? homedir();
  const window = windowFor(now);
  const read = readAll(home, now);
  const wrapped = computeWrapped(read, window);
  if (flag("--json")) {
    console.log(JSON.stringify(wrapped, null, 2));
    return;
  }
  const days = [...transcriptDays(read.events, window), ...read.backfill];
  if (!flag("--no-save") && days.length > 0) {
    const problem = saveDaily(home, days);
    if (problem)
      console.log(problem);
  }
  const { totals, personality, harnesses } = wrapped;
  console.log(`Agent Wrapped ${wrapped.window.start.slice(0, 4)}: ${harnesses.length ? harnesses.map((h) => HARNESS_NAME[h]).join(", ") : "no agent history found"}`);
  console.log(`${totals.toolCalls.toLocaleString("en-US")} tool calls, ${totals.sessions.toLocaleString("en-US")} ${totals.sessions === 1 ? "session" : "sessions"}, ${totals.agentHours} agent hours`);
  console.log(`You are ${personality.name}. Everything stays on this laptop.`);
  const { port } = await serve(wrapped, home);
  const url = `http://localhost:${port}`;
  console.log(`Report: ${url}  (Ctrl-C to stop)`);
  if (!flag("--no-open"))
    openBrowser(url);
  process.on("SIGINT", () => process.exit(0));
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
