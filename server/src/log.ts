// Request and AI logs as JSON lines, one file per day in server/data/logs/, so "why was it slow?" and
// "did Flash answer?" can be answered after the fact. Off until index.ts turns it on, so tests write nothing.
// Never logs request bodies (meal text, photos, health data) or tokens.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
export const KEEP_LOG_DAYS = 14;

let logDir: string | null = null;
let usageFile: string | null = null;
let quiet = false;

/** Turns on file logging and the persisted AI usage counter under `dataDir`. */
export function initLogging(dataDir: string, opts: { quiet?: boolean } = {}) {
  logDir = path.join(dataDir, 'logs');
  usageFile = path.join(dataDir, 'ai-usage.json');
  quiet = !!opts.quiet;
  mkdirSync(logDir, { recursive: true, mode: 0o700 });
  try {
    usage = JSON.parse(readFileSync(usageFile, 'utf8')) as Usage;
  } catch {
    // first run, or an unreadable file: start counting from zero
  }
  pruneLogs();
}

const localDay = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let prunedFor = '';
function pruneLogs() {
  if (!logDir) return;
  const today = localDay();
  if (prunedFor === today) return;
  prunedFor = today;
  const cutoff = localDay(Date.now() - KEEP_LOG_DAYS * 86_400_000);
  for (const f of readdirSync(logDir)) {
    const day = f.match(/^(\d{4}-\d{2}-\d{2})\.jsonl$/)?.[1];
    if (day && day < cutoff) rmSync(path.join(logDir, f), { force: true });
  }
}

export type LogFields = Record<string, string | number | boolean | null | undefined>;

/** One event: written to today's log file (when on) and printed as a short line. */
export function log(event: string, fields: LogFields = {}) {
  const line = { t: new Date().toISOString(), event, ...fields };
  if (logDir) {
    pruneLogs();
    try {
      appendFileSync(path.join(logDir, `${localDay()}.jsonl`), JSON.stringify(line) + '\n', { mode: 0o600 });
    } catch (e) {
      console.error('log write failed', e instanceof Error ? e.message : e);
    }
  }
  if (!quiet && logDir) {
    const rest = Object.entries(fields)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ');
    console.log(`${line.t.slice(11, 19)} ${event} ${rest}`);
  }
}

// ---------- AI usage counter ----------

/** Gemini's free quotas reset at midnight US Pacific, so usage is counted per Pacific day. */
export const pacificDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(ms);

type Counts = { calls: number; ok: number; failed: number };
export type Usage = { day: string; models: Record<string, Counts> };
let usage: Usage = { day: pacificDay(), models: {} };

/** Counts one call to a model. Failed calls count too: Google counts them against the free quota. */
export function countAiCall(model: string, ok: boolean, now = Date.now()) {
  const day = pacificDay(now);
  if (usage.day !== day) usage = { day, models: {} };
  const c = (usage.models[model] ??= { calls: 0, ok: 0, failed: 0 });
  c.calls++;
  if (ok) c.ok++;
  else c.failed++;
  if (usageFile) {
    try {
      writeFileSync(usageFile, JSON.stringify(usage), { mode: 0o600 });
    } catch {}
  }
}

/** Today's (Pacific) counts per model. */
export function aiUsage(now = Date.now()): Usage {
  const day = pacificDay(now);
  return usage.day === day ? usage : { day, models: {} };
}

/** Tests start from zero. */
export function resetUsage() {
  usage = { day: pacificDay(), models: {} };
}
