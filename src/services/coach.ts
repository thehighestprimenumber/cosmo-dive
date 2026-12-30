import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import type Anthropic from '@anthropic-ai/sdk';
import { loadCoachRecord, loadWeekPlan, saveCoachRecord, saveWeekPlan } from '../data/db';
import {
  applyProposal,
  buildReviewInput,
  MAX_PROPOSALS,
  REVIEW_SCHEMA,
  reviewFrom,
  undoProposal,
  type CoachRecord,
  type CoachReview,
  type ReviewInput,
} from '../domain/coach';
import { normalizePlan } from '../domain/plan';
import type { DateKey, Settings } from '../domain/types';
import type { Snapshot } from './sync';

const KEY_NAME = 'anthropic-api-key';
export const COACH_MODEL = 'claude-opus-5-5';

// ---- the API key: only in Android's encrypted storage, never in the database or a backup ----

export const getApiKey = () => SecureStore.getItemAsync(KEY_NAME).catch(() => null);
export const setApiKey = (key: string) => SecureStore.setItemAsync(KEY_NAME, key.trim());
export const deleteApiKey = () => SecureStore.deleteItemAsync(KEY_NAME);

const SYSTEM = `You are the walking coach inside Daily Spark, a personal app for one person (the walker) who walks, and sometimes bikes or kayaks, with a Galaxy Watch. The walker's job has very irregular hours, so rest days are flexible.

Every Sunday evening you review the week that is ending and look at next week's plan, which the app's rules already made: weekly km grow at most 10% a week toward the walker's goal, with a light week every 4th week or during their period, a long walk (weekly: 10% over their usual longest walk; one week a month (never their period week; their high-energy week when the cycle is known) it's the 🏆 monthly challenge: 25% over their usual longest walk, at most 30% of the week) and a brisk walk as key sessions, and taper before a dated goal. With 💓 heart-health intervals on (Settings), the weekly brisk walk becomes intervals (10 min easy, N reps in Zone 3 and later Zone 4 with easy walking between, 5 min easy) that build very gradually: one small step after every 2 sessions done, 17 steps, one step back after 3 weeks off. The walker asked for it to be very gradual: never push to skip steps. The week's 💓 heart minutes (WHO: 150 a week, Zone 4+ minutes count double) are in the data. Those rules are sound; your job is judgement on top of them, not a new plan. With no dated goal (event null) the walker trains for general health (heart and fitness), not a trip: don't mention past trips or events; judge the week by consistency and heart minutes (in the general-health focus the plan keeps score in heart minutes: a weekly target growing at most 10% a week up to the WHO's 150, then at most 5% toward 300) rather than km, and any cardio (bike, kayak, dance) counts. Unless they turned it off, the key sessions are then 🌿 long cardio (time, any sport) and ⚡ intensity (Zone 3+ minutes or intervals), not walks; the monthly challenge too (its time, any sport).

What you can propose (at most ${MAX_PROPOSALS}, and none if the plan already fits):
- move_session: move one of next week's key sessions (by id) to one of next week's free days. Use it when this week's pattern (e.g. which days they actually managed a long walk) suggests a better day.
- scale_week: change next week's km by a factor. Below 1 when the week looks like too much (missed days, low readiness, a long run of hard weeks). Above 1 only if they are clearly ahead; the app caps it at nextWeek.maxKm anyway.
The app checks and may cap each proposal, and the walker decides whether to apply it. Don't propose anything else, and don't describe changes you can't propose as if they would happen.

Write in Rioplatense Spanish (voseo), warm and direct, like a coach who knows them; address them directly with vos and avoid gendered adjectives. Be specific: name days, km and sessions from the data. No medical advice beyond common sense; if something looks like pain or illness, suggest rest and seeing someone. Keep the summary to 2–4 short sentences and each reason to one or two.`;

/** The SDK is loaded only when the coach is used, so it can never slow down or break app start. */
const loadSdk = async (): Promise<typeof Anthropic> => (await import('@anthropic-ai/sdk')).default;

/**
 * One request to Claude, answered as JSON matching `schema`. Throws on
 * network, auth or refusal problems.
 */
export async function askClaude(opts: {
  apiKey: string;
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  schema: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  /** Where to keep the debug log of this request (Coach screen → 🐞). */
  db?: SQLiteDatabase;
  purpose?: CoachCall['purpose'];
}): Promise<{ json: unknown; model: string }> {
  const started = Date.now();
  const calls: CoachCall[] = [];
  const log = async (c: Omit<CoachCall, 'at' | 'purpose' | 'ms'>) => {
    calls.push({ at: started, purpose: opts.purpose ?? 'chat', ms: Date.now() - started, ...c });
    if (opts.db) await appendCoachLog(opts.db, calls[calls.length - 1]).catch(() => {});
  };
  const Sdk = await loadSdk();
  const client = new Sdk({
    apiKey: opts.apiKey,
    maxRetries: 2,
    timeout: 120_000,
    ...(opts.fetchImpl ? { fetch: opts.fetchImpl } : {}),
  });
  const strict = () =>
    client.beta.messages.create({
      model: COACH_MODEL,
      max_tokens: 16000,
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: opts.schema } },
      system: opts.system,
      messages: opts.messages,
    });
  // Plan B if the request is rejected (400): no schema enforcement or fallback,
  // the schema goes in the instructions and the JSON is read leniently.
  const lenient = () =>
    client.beta.messages.create({
      model: COACH_MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      system: `${opts.system}\n\nAnswer with only one JSON object (no other text, no code fences) matching this JSON schema:\n${JSON.stringify(opts.schema)}`,
      messages: opts.messages,
    });
  const describe = (e: unknown) => {
    if (e instanceof Sdk.APIError) {
      const body = e.error as { error?: { type?: string; message?: string } } | undefined;
      return {
        status: e.status ?? null,
        error: [body?.error?.type, body?.error?.message ?? e.message].filter(Boolean).join(': '),
        requestId: e.requestID ?? null,
      };
    }
    return { status: null, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e), requestId: null };
  };
  let response;
  try {
    response = await strict();
  } catch (e) {
    await log({ mode: 'strict', ...describe(e) });
    if (!(e instanceof Sdk.BadRequestError)) throw e;
    try {
      response = await lenient();
    } catch (e2) {
      await log({ mode: 'lenient', ...describe(e2) });
      throw e2;
    }
  }
  const mode = calls.length ? 'lenient' : 'strict';
  const ok = {
    mode,
    status: 200,
    model: response.model,
    stopReason: response.stop_reason ?? null,
    tokensIn: response.usage?.input_tokens ?? null,
    tokensOut: response.usage?.output_tokens ?? null,
    requestId: (response as unknown as { _request_id?: string | null })._request_id ?? null,
  } as const;
  if (response.stop_reason === 'refusal') {
    await log({ ...ok, error: 'refusal' });
    throw new Error('The coach couldn’t answer this time.');
  }
  if (response.stop_reason === 'max_tokens') {
    await log({ ...ok, error: 'cut off (max_tokens)' });
    throw new Error('The coach’s answer was cut off.');
  }
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') {
    await log({ ...ok, error: 'no text in the answer' });
    throw new Error('The coach sent an empty answer.');
  }
  try {
    const json = parseJsonLoose(text.text);
    await log(ok);
    return { json, model: response.model };
  } catch (e) {
    await log({ ...ok, error: `unreadable JSON: ${text.text.slice(0, 200)}` });
    throw e;
  }
}

// ---- debug log (last 30 requests, shown on the Coach screen) ----

export type CoachCall = {
  at: number;
  purpose: 'chat' | 'review' | 'checkin' | 'congrats';
  /** strict: JSON schema enforced; lenient: plan B after a 400. */
  mode: 'strict' | 'lenient';
  ms: number;
  status: number | null;
  model?: string;
  stopReason?: string | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  requestId?: string | null;
  error?: string;
};

const LOG_KEY = 'coachDebugLog';

export async function loadCoachLog(db: SQLiteDatabase): Promise<CoachCall[]> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', LOG_KEY);
  return row ? (JSON.parse(row.value) as CoachCall[]) : [];
}

async function appendCoachLog(db: SQLiteDatabase, c: CoachCall): Promise<void> {
  const all = [...(await loadCoachLog(db)), c].slice(-30);
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', LOG_KEY, JSON.stringify(all));
}

/** The JSON object in a reply, even with stray text or code fences around it. */
export function parseJsonLoose(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('The coach’s answer wasn’t readable.');
  }
}

/** One request to Claude for this week's review. */
export function requestReview(apiKey: string, input: ReviewInput, fetchImpl?: typeof fetch, db?: SQLiteDatabase) {
  return askClaude({
    db,
    purpose: 'review',
    apiKey,
    system: SYSTEM,
    schema: REVIEW_SCHEMA as unknown as Record<string, unknown>,
    messages: [{ role: 'user', content: `Here is the data (JSON):\n${JSON.stringify(input)}` }],
    fetchImpl,
  });
}

/** Human-readable error for the app (no raw stack traces). */
export async function coachErrorMessage(e: unknown): Promise<string> {
  const Anthropic = await loadSdk().catch(() => null);
  if (!Anthropic) return e instanceof Error ? e.message : String(e);
  if (e instanceof Anthropic.AuthenticationError) return 'The API key was rejected. Check it in Settings.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'This API key can’t use the model.';
  if (e instanceof Anthropic.RateLimitError) return 'Too many requests right now. Try again later.';
  if (e instanceof Anthropic.APIConnectionError) return 'No connection to the coach. Check your internet.';
  // Show what the API said, so a problem can be reported and fixed.
  if (e instanceof Anthropic.APIError) {
    const detail = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message;
    return `The coach service had a problem (${e.status ?? 'error'}): ${detail}`;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Ask for the review of the week ending now (planning next week). Stores the
 * review, or the failed attempt. Needs next week's plan (Sunday evening on).
 */
export async function runWeeklyReview(
  db: SQLiteDatabase,
  snap: Snapshot,
  settings: Settings,
  now = Date.now(),
): Promise<CoachRecord> {
  const nextPlan = snap.nextPlan;
  if (!nextPlan?.volume) throw new Error('Next week’s plan appears on Sunday evening.');
  const apiKey = await getApiKey();
  if (!apiKey) throw new Error('Add your Claude API key in Settings first.');
  const input = buildReviewInput({
    today: snap.today,
    plan: snap.plan,
    nextPlan,
    days: snap.days,
    doneKm: snap.week.doneKm,
    recentWeeksKm: snap.week.recentWeeksKm,
    streak: { current: snap.streak.current, longest: snap.streak.longest, freezes: snap.streak.freezes },
    settings,
    nextPeriodStart: snap.cycle?.next?.start ?? null,
    feelings: snap.feelings,
    busyDays: snap.busyDays,
  });
  let record: CoachRecord;
  try {
    const { json, model } = await requestReview(apiKey, input, undefined, db);
    record = { ok: true, review: reviewFrom(json, nextPlan, snap.week.doneKm, now, model) };
  } catch (e) {
    const prev = await loadCoachRecord(db, nextPlan.week);
    record = {
      ok: false,
      week: nextPlan.week,
      error: await coachErrorMessage(e),
      attempts: (prev && !prev.ok ? prev.attempts : 0) + 1,
      lastAttempt: now,
    };
  }
  await saveCoachRecord(db, nextPlan.week, record);
  return record;
}

/** Apply or undo one proposal on its week's saved plan; marks it in the review. */
export async function setProposal(
  db: SQLiteDatabase,
  review: CoachReview,
  proposalId: string,
  to: 'applied' | 'dismissed' | 'pending',
  today: DateKey,
  todayDone: boolean,
): Promise<{ review: CoachReview; error?: string }> {
  const p = review.proposals.find((x) => x.id === proposalId);
  if (!p) return { review };
  let from = p.from;
  if (to === 'applied' || (to === 'pending' && p.status === 'applied')) {
    const saved = await loadWeekPlan(db, review.week);
    if (!saved) return { review, error: 'That week’s plan is gone.' };
    const plan = normalizePlan(saved);
    if (to === 'applied') {
      const r = applyProposal(plan, p, today, todayDone);
      if (!r) return { review, error: 'This change doesn’t fit the plan anymore (a day passed or is taken).' };
      await saveWeekPlan(db, r.plan);
      from = r.from;
    } else {
      const undone = undoProposal(plan, p, today, todayDone);
      if (!undone) return { review, error: 'This can’t be undone anymore (that day passed or is taken).' };
      await saveWeekPlan(db, undone);
    }
  }
  const next: CoachReview = {
    ...review,
    proposals: review.proposals.map((x) => (x.id === proposalId ? { ...x, status: to, ...(from ? { from } : {}) } : x)),
  };
  await saveCoachRecord(db, review.week, { ok: true, review: next });
  return { review: next };
}
