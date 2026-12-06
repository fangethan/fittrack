// Google Gemini calls that must return JSON. Free tier friendly:
// "flash" tries Gemini Flash first and drops to Flash-Lite once Flash's daily free quota is used up.
import { GoogleGenAI } from '@google/genai';

export type ModelPref = 'flash' | 'flash-lite';
export const MODEL_IDS: Record<ModelPref, string> = {
  flash: 'gemini-3.8-flash',
  'flash-lite': 'gemini-3.5-flash-lite',
};

export type Effort = 'low' | 'medium' | 'high';
export type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string };

export const aiEnabled = () => !!process.env.GEMINI_API_KEY;

/** The model returned no answer (e.g. a safety block). */
export class RefusedError extends Error {}

/** Every allowed model is out of free quota. `resetsAt` is when the daily quota comes back (ms). */
export class QuotaError extends Error {
  constructor(
    message: string,
    public resetsAt: number | null,
  ) {
    super(message);
  }
}

export type GenerateRequest = { model: string; system: string; input: Part[]; schema: Record<string, unknown>; effort: Effort };
/** Returns the model's text output, or null when it gave none. */
export type Generate = (req: GenerateRequest) => Promise<string | null>;

let client: GoogleGenAI | null = null;
const geminiGenerate: Generate = async (req) => {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const res = await client.interactions.create({
    model: req.model,
    system_instruction: req.system,
    input: req.input,
    response_format: { type: 'text', mime_type: 'application/json', schema: req.schema },
    generation_config: { thinking_level: req.effort },
    store: false, // don't keep meals and health data on Google's side
  });
  return res.output_text?.trim() || null;
};

let generate: Generate = geminiGenerate;
/** Tests swap in a fake model. */
export function setGenerator(g: Generate | null) {
  generate = g ?? geminiGenerate;
}

/** Gemini's free daily quotas reset at midnight US Pacific time. */
export function nextPacificMidnight(now = Date.now()): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  );
  // Pacific wall-clock time read as if it were UTC, minus the real time, gives the Pacific UTC offset.
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const offset = wall - Math.floor(now / 1000) * 1000;
  return Date.UTC(parts.year, parts.month - 1, parts.day + 1) - offset;
}

function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const extra = (e as { error?: unknown; body?: unknown }).error ?? (e as { body?: unknown }).body;
  return `${e.message} ${extra ? JSON.stringify(extra) : ''}`;
}
const isQuota = (e: unknown) => (e as { status?: number })?.status === 429 || /RESOURCE_EXHAUSTED/.test(errorText(e));
/** Daily quota (vs. the per-minute one, which clears within a minute). */
const isDaily = (e: unknown) => /PerDay|per day|daily/i.test(errorText(e));

/** Flash's daily quota is spent until this time, so skip straight to Flash-Lite (failed calls count against quota too). */
let flashOutUntil = 0;
export const flashExhaustedUntil = () => (Date.now() < flashOutUntil ? flashOutUntil : null);
export function resetQuotaState() {
  flashOutUntil = 0;
}

/** `flashBackAt`: when Flash's daily quota returns, if it's currently used up. */
export type AiResult = { data: unknown; model: ModelPref; fellBack: boolean; flashBackAt: number | null };

export async function structuredCall(opts: {
  system: string;
  input: Part[];
  schema: Record<string, unknown>;
  effort: Effort;
  prefer: ModelPref;
}): Promise<AiResult> {
  const order: ModelPref[] = opts.prefer === 'flash' && Date.now() >= flashOutUntil ? ['flash', 'flash-lite'] : ['flash-lite'];
  for (const model of order) {
    let text: string | null;
    try {
      text = await generate({ model: MODEL_IDS[model], system: opts.system, input: opts.input, schema: opts.schema, effort: opts.effort });
    } catch (e) {
      if (!isQuota(e)) throw e;
      const daily = isDaily(e);
      if (model === 'flash') {
        if (daily) flashOutUntil = nextPacificMidnight();
        continue; // per-minute or daily: this request goes to Flash-Lite
      }
      throw new QuotaError(
        daily
          ? "Today's free AI limit is used up (midnight US Pacific reset)."
          : 'Too many AI requests in the last minute. Wait a moment and try again.',
        daily ? nextPacificMidnight() : null,
      );
    }
    if (!text) throw new RefusedError('The AI returned no answer for this (it may have been blocked). Try again or enter it manually.');
    return { data: JSON.parse(text), model, fellBack: opts.prefer === 'flash' && model !== 'flash', flashBackAt: flashExhaustedUntil() };
  }
  throw new Error('unreachable');
}
