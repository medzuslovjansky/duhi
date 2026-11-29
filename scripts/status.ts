// Hourly status of the bots, for the badge in README.md.
// Run by .github/workflows/status.yml from the repository root: the bots are the services of compose.yml,
// their state comes from the server's Docker (DOCKER_HOST). Appends one sample per bot to <dir>/history.json
// and rewrites <dir>/badge.json (shields.io endpoint) and <dir>/STATUS.md. <dir> is a checkout of the `status` branch.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export type Sample = {
  t: string; // when it was taken
  up: boolean | null; // running and not restarting; null: the server did not answer
  id?: string; // container id; a deploy makes a new one
  started?: string;
  restarts?: number; // Docker's RestartCount of that container
  errors: number; // error lines it logged since the previous answered sample
};
export type Observation = Omit<Sample, 't'>;
export type History = Record<string, Sample[]>;

const HOUR = 3600_000;
const KEEP = 30 * 24 * HOUR;
const UNREACHABLE = 3; // this many unanswered checks in a row count as down

// One sample per bot of compose.yml. current = null: the server did not answer.
export function update(history: History, bots: string[], current: Record<string, Observation> | null, now: Date): History {
  const next: History = Object.create(null);
  for (const bot of bots) {
    const kept = (Object.hasOwn(history, bot) ? history[bot] : []).filter((s) => now.getTime() - Date.parse(s.t) < KEEP);
    const seen = current === null ? { up: null, errors: 0 } : Object.hasOwn(current, bot) ? current[bot] : { up: false, errors: 0 };
    next[bot] = [...kept, { t: now.toISOString(), ...seen }];
  }
  return next;
}

// A short gap in answers (a network hiccup) is left out; a long one is an outage.
function effective(samples: Sample[]): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < samples.length; ) {
    if (samples[i].up !== null) out.push(samples[i++].up as boolean);
    else {
      let j = i;
      while (j < samples.length && samples[j].up === null) j++;
      if (j - i >= UNREACHABLE) out.push(...Array(j - i).fill(false));
      i = j;
    }
  }
  return out;
}

export function summarize(samples: Sample[], now: Date) {
  const day = samples.filter((s) => now.getTime() - Date.parse(s.t) < 24 * HOUR);
  const answered = day.filter((s) => s.id);
  let restarts = 0;
  for (let i = 1; i < answered.length; i++) {
    const [a, b] = [answered[i - 1], answered[i]];
    if (a.id === b.id) restarts += Math.max(0, (b.restarts ?? 0) - (a.restarts ?? 0));
  }
  let silent = 0;
  while (silent < samples.length && samples[samples.length - 1 - silent].up === null) silent++;
  const last = samples.at(-1);
  const counted = effective(samples);
  return {
    // true, false, or null while the server has been silent for less than UNREACHABLE checks
    up: silent >= UNREACHABLE ? false : silent > 0 ? null : (last?.up ?? false),
    unreachable: silent >= UNREACHABLE,
    started: last?.up ? last.started : undefined,
    uptime30d: counted.length ? (100 * counted.filter(Boolean).length) / counted.length : null,
    restarts24h: restarts,
    errors24h: day.reduce((n, s) => n + s.errors, 0),
  };
}

const percent = (x: number | null) => (x === null ? '–' : (Math.floor(x * 10) / 10).toFixed(1)); // never round 99.96 up to 100.0
const date = (now: Date) => now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function badge(history: History, now: Date) {
  const bots = Object.entries(history).map(([bot, samples]) => ({ bot, ...summarize(samples, now) }));
  const stamp = ` · ${date(now)}`; // a badge that stopped updating shows its age
  if (!bots.length) return { schemaVersion: 1, label: 'status', message: `no bots${stamp}`, color: 'red' };
  if (bots.some((b) => b.unreachable)) return { schemaVersion: 1, label: 'status', message: `server unreachable${stamp}`, color: 'red' };
  const down = bots.filter((b) => b.up === false).map((b) => b.bot);
  if (down.length) return { schemaVersion: 1, label: 'status', message: `${down.join(', ')} down${stamp}`, color: 'red' };
  if (bots.some((b) => b.up === null)) return { schemaVersion: 1, label: 'status', message: `no answer${stamp}`, color: 'lightgrey' };
  const worst = Math.min(...bots.map((b) => b.uptime30d ?? 100));
  const color = bots.some((b) => b.restarts24h > 0) || worst < 99.5 ? (worst >= 95 ? 'yellow' : 'orange') : 'brightgreen';
  return { schemaVersion: 1, label: 'uptime 30d', message: `${percent(worst)}%${stamp}`, color };
}

export function report(history: History, now: Date, runUrl?: string): string {
  const rows = Object.entries(history).map(([bot, samples]) => {
    const s = summarize(samples, now);
    const state = s.up === null ? '⬜ no answer' : s.up ? '🟩 up' : '🟥 down';
    return `| ${bot} | ${state} | ${s.started ? s.started.slice(0, 16).replace('T', ' ') : '–'} | ${percent(s.uptime30d)}% | ${s.restarts24h} | ${s.errors24h} |`;
  });
  const hours = Array.from({ length: 24 }, (_, i) => new Date(now.getTime() - (23 - i) * HOUR));
  const charts = Object.entries(history).map(([bot, samples]) => {
    const perHour = hours.map((h) =>
      samples.filter((s) => s.t.slice(0, 13) === h.toISOString().slice(0, 13)).reduce((n, s) => n + s.errors, 0),
    );
    return [
      '```mermaid',
      'xychart-beta',
      `  title "${bot}: errors per hour, last 24 h (UTC)"`,
      `  x-axis [${hours.map((h) => `"${h.toISOString().slice(11, 13)}"`).join(', ')}]`,
      `  y-axis "errors" 0 --> ${Math.max(5, ...perHour)}`,
      `  bar [${perHour.join(', ')}]`,
      '```',
    ].join('\n');
  });
  return [
    '# Status',
    '',
    `Checked ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC${runUrl ? ` by [this run](${runUrl})` : ''}. Updated every hour.`,
    '',
    '| Bot | Now | Running since (UTC) | Uptime, 30 days | Restarts, 24 h | Errors, 24 h |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    ...charts.flatMap((c) => [c, '']),
    '## What the numbers mean',
    '',
    "- **Up**: the bot's container was running, and not between crash restarts, when the hourly check looked. A bot that runs but has lost its connection to Discord still counts as up.",
    `- **No answer**: the server did not answer the check. Up to ${UNREACHABLE - 1} such checks in a row are left out of the uptime; from ${UNREACHABLE} on, they count as down.`,
    '- **Uptime**: the share of hourly checks that found it up.',
    '- **Restarts**: times Docker restarted the container after it crashed. Deploys are not counted.',
    '- **Errors**: lines the bot wrote to its error log, without stack trace lines. Lines an old container wrote shortly before a deploy replaced it are not counted.',
    '',
    `The raw data is [history.json](history.json); the script is [scripts/status.ts](https://github.com/medzuslovjansky/duhi/blob/main/scripts/status.ts).`,
    '',
  ].join('\n');
}

// ponytail: counts stderr lines that start a message; multi-line errors that are not stack traces may count twice
export const countErrors = (stderr: string) => stderr.split('\n').filter((l) => /^[^\s}\]]/.test(l)).length;

// ponytail: reads the top-level service names of compose.yml by indentation, not a YAML parser
export const services = (compose: string) =>
  [...(compose.split(/^services:\s*$/m)[1] ?? '').split(/^\S/m)[0].matchAll(/^ {2}([\w.-]+):/gm)].map((m) => m[1]);

// Never print what Docker returned: logs may hold user text, inspect holds the bots' tokens.
function docker(...args: string[]) {
  const r = spawnSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 20 });
  if (r.status !== 0) throw new Error(`docker ${args[0]} exited with ${r.status ?? r.error?.message}`);
  return r.stdout.trim();
}

function collect(history: History, now: Date): Record<string, Observation> {
  const listed = docker('ps', '--all', '--filter', 'label=com.docker.compose.project=duhi', '--filter', 'label=com.docker.compose.oneoff=False',
    '--format', '{{.Label "com.docker.compose.service"}} {{.ID}}');
  const current: Record<string, Observation> = Object.create(null);
  for (const [bot, container] of listed.split('\n').filter(Boolean).map((l) => l.split(' '))) {
    const [state, restarts, id] = docker('inspect', '--format', '{{json .State}}\t{{.RestartCount}}\t{{.Id}}', container).split('\t');
    const s = JSON.parse(state);
    const up = s.Running && !s.Restarting && !s.Paused;
    if (Object.hasOwn(current, bot) && (current[bot].up || !up)) continue; // two containers of one service while one replaces the other
    const previous = (Object.hasOwn(history, bot) ? history[bot] : []).findLast((x) => x.id)?.t;
    const since = previous && now.getTime() - Date.parse(previous) < 25 * HOUR ? previous : new Date(now.getTime() - HOUR).toISOString();
    // Only the bot's stderr is read, and only counted. ponytail: 64 MB of errors in one hour fails the check
    const logs = spawnSync('docker', ['logs', '--since', since, '--until', now.toISOString(), container],
      { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 << 20 });
    if (logs.status !== 0) throw new Error(`docker logs ${bot} exited with ${logs.status ?? logs.error?.message}`);
    current[bot] = { up, id, started: s.StartedAt, restarts: Number(restarts), errors: countErrors(logs.stderr) };
  }
  return current;
}

if (import.meta.main) {
  const dir = process.argv[2] ?? '.';
  const file = join(dir, 'history.json');
  const now = new Date();
  const bots = services(readFileSync('compose.yml', 'utf8'));
  if (!bots.length) throw new Error('no services in compose.yml');
  const before: History = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  let current: Record<string, Observation> | null = null;
  for (let attempt = 0; attempt < 2 && !current; attempt++) {
    if (attempt) await sleep(60_000); // a deploy may be replacing the containers right now
    try {
      current = collect(before, now);
    } catch (error) {
      console.error((error as Error).message);
    }
  }
  if (!current) process.exitCode = 1; // the run fails, so GitHub mails the owner; the samples are still written
  const history = update(before, bots, current, now);
  const run = process.env.GITHUB_RUN_ID && `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  writeFileSync(file, JSON.stringify(history) + '\n'); // ponytail: 30 days of hourly samples, a few hundred KB; aggregate per day if more bots appear
  writeFileSync(join(dir, 'badge.json'), JSON.stringify(badge(history, now)) + '\n');
  writeFileSync(join(dir, 'STATUS.md'), report(history, now, run || undefined));
}
