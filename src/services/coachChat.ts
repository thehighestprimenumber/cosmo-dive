import type { SQLiteDatabase } from 'expo-sqlite';
import { loadChat, loadWeekPlan, saveChatMessage, saveSettings, saveWeekPlan } from '../data/db';
import { applyProposal, undoProposal, type CoachProposal } from '../domain/coach';
import {
  buildChatContext,
  CHAT_HISTORY,
  CHAT_SCHEMA,
  CHECKIN_SCHEMA,
  chatReplyFrom,
  historyText,
  MAX_CHAT_PROPOSALS,
  type ChatCheckContext,
  type ChatMessage,
  type ChatProposal,
} from '../domain/coachChat';
import { checkinReasons } from '../domain/checkin';
import { addDays } from '../domain/dates';
import { normalizePlan } from '../domain/plan';
import { STRENGTH_ROUTINE } from '../domain/strength';
import type { RegularKind, Settings } from '../domain/types';
import { askClaude, coachErrorMessage, getApiKey } from './coach';
import type { Snapshot } from './sync';

const SYSTEM = `You are the walking coach inside Daily Spark, a personal app for one person (the walker) who walks, and sometimes bikes or kayaks, with a Galaxy Watch. The walker's job has very irregular hours, so rest days are flexible. This is a chat: they tell you what the data can't show (a long shift, soreness, little time, how they feel) and you help.

The app's rules already make a sound plan: weekly km grow at most 10% a week toward their goal, light weeks every 4th week or with their period, a long walk (weekly: 10% over their usual longest walk; one week a month (never their period week; their high-energy week when the cycle is known) it's the 🏆 monthly challenge: 25% over their usual longest walk, at most 30% of the week) and a brisk walk as key sessions, a recovery day after a very big day. With 💓 heart-health intervals on (Settings), the weekly brisk walk becomes intervals (10 min easy, N reps in Zone 3 and later Zone 4 with easy walking between, 5 min easy) that build very gradually: one small step after every 2 sessions done, 17 steps, one step back after 3 weeks off. The walker asked for it to be very gradual: never push to skip steps. The week's 💓 heart minutes (WHO: 150 a week, Zone 4+ minutes count double) are in the data. Each message comes with the current data as JSON. Your job is judgement and encouragement on top of the plan, not a new plan.

Changes you can propose (at most ${MAX_CHAT_PROPOSALS} per answer, only when they help; often none):
- rest_today: today becomes a rest day that doesn't use one of their weekly rest days (and today's key session moves on). For pain, illness, exhaustion, or a day with no room at all.
- today_kind: switch today's goal to distance, duration, hr_zone or heart_minutes (kind), and/or make it lighter with factor (0.3–1 of today's share; e.g. 0.4 when they ask for something short and easy). Use the factor whenever they ask for less, not only a different type. factor 1 undoes a cut you agreed earlier today (back to full size). Only say a proposal is attached when you put it in proposals; if an earlier one was turned down by the app (see the history), say why instead of retrying it. A day you adjust is always an easy one: heart-rate goals become zone 2.
- restore_day: undo a goal type they picked on a day of this week (in the last 7 days), even if that goal is already complete: the key session planned that day (brisk or long walk) comes back and the day is checked again with what they did (to = that day, YYYY-MM-DD). Use it when they switched by mistake.
- move_challenge: move the 🏆 monthly challenge walk (the month's big long walk; see monthlyChallenge in the data) to another week (to = any day of that week, YYYY-MM-DD; this week up to 6 weeks ahead, never their period week). Its week then has the weekly-size long walk instead. Use it when they ask to move the challenge, or when this challenge week is clearly a bad one (shifts, illness, travel).
- period_started: their period started on a day (to = YYYY-MM-DD, today or up to 10 days ago). Records it like the Week tab's "My period started today": the week with most of it becomes the light week (25% less, zone 2, no pace push). Propose it whenever they mention their period started and it isn't recorded; prefer it over scale_week for that.
- move_session: move a key session (session id, week = its Monday) to a day of that week from today on. On a day another session is on, that one moves to the next free day (or is skipped this week if none). A skipped session (skipped: true) can be brought back the same way. To do this month's 🏆 challenge on another day of its week, move the long walk.
- scale_week: change a week's km by a factor (week = its Monday). This week: only lighter. Next week (exists from Sunday evening): lighter, or slightly more if they're clearly ahead.
The app checks every proposal, may cap it, and the walker decides with a tap. Never say a change is done: say you're proposing it. Don't promise anything else (you can't change goals directly, rest-day counts, the aim or the trek goal; suggest they do it in Settings or the Week tab if needed).

Strength is the day's whole goal twice a week, with no cardio that day (from Tuesday, then from Friday; never the day after one, nor on key-session or recovery days; the week's cardio is shared among the other days): 30 min (20 on light days) of lower body, upper body or full body, in turns. The walker builds the routine in another app; it's done when they tick it or a strength workout reaches Health Connect. Cardio doesn't complete a strength day; not done, it moves on to the next days. If they'd rather do cardio today, today_kind switches the day to that goal type (the strength moves on); rest_today frees the day. The app's own 10-minute strength & mobility routine for the trail (optional): ${STRENGTH_ROUTINE.map((e) => `${e.name} (${e.dose})`).join('; ')}. If they ask how to do one, explain the technique step by step with the key safety cues and an easier version, and suggest the "Ver cómo se hace" video link in the app; for pain or an old injury, a physio.

Work days (workDays) come from the shift calendar they picked in Settings, with the events that made each one (fromCalendar). If they say a day isn't a work day, tell them which event the calendar has, and that they can tap "Not a work day" on that day in the Week tab (you can't change it).

Focus (focus in the data): with no dated goal (event: null) the walker trains for general health: heart, fitness, feeling good, not for a trip. Then never mention trips or events from earlier messages (they removed them) or old plan notes about them; the long walk is endurance for health, not preparation for anything. In that mode cycling, kayaking or dancing with heart rate up are just as good for the heart: when they want to swap the long walk for a long ride, say yes without a "but", propose today_kind (duration, or hr_zone for Zone 2+) on the long walk's day, at full size: with no dated goal the app sizes it as the long walk's equivalent (its time at their walking pace; 75% of that with heart rate in Zone 2 or higher) and the long walk is done for the week, it doesn't move to another day. If today isn't the long walk's day, move the long walk to today first (move_session) so the swap replaces it. With anySport on (the default) and no dated goal, the week's key sessions are already any sport: 🌿 long cardio (a time goal: the long walk's time at their pace) and ⚡ intensity (minutes in Zone 3+, or the intervals); the 🏆 monthly challenge too (its time, any sport, in one outing or a few). Don't call them walks then. The plan has a focus (planFocus) that keeps score in its own unit (score.week, score.month: target, done, left). With planFocus 'cardio' the unit is heart minutes: the week's target grows at most 10% a week up to the WHO's 150, then at most 5% a week toward the WHO's upper end, 300, each regular day is a share of what's left of the week in a goal type that rotates for variety (heart minutes, time, Zone 2+, distance walking or riding), all worth the same heart minutes; the month adds up its weeks. Then talk in heart minutes, not km. Talk about heart minutes (heartMinutesThisWeek, WHO 150 a week) and, with heartIntervals on, the gentle intervals; keep it light and encouraging, never pushy: they asked for a very gradual build-up.

Write in Rioplatense Spanish (voseo), warm and direct, gender-neutral (avoid gendered adjectives). Be brief and concrete, with days and km from the data. No diagnosis: for pain that is sharp, lasting, or with swelling, suggest stopping and seeing a professional. If they just chat, just chat.`;

/** What the rules check proposals against, from the latest sync. */
function checkContext(snap: Snapshot, settings: Settings): ChatCheckContext {
  return {
    today: snap.today,
    todayDone: !!snap.todayProgress?.done,
    todayGoal: snap.todayGoal,
    todayRecovery: snap.todayRecovery,
    plan: snap.plan,
    nextPlan: snap.nextPlan,
    doneKm: snap.week.doneKm,
    periodStarts: settings.periodStarts,
    challenge: snap.challenge.upcoming,
    dayGoalKinds: Object.fromEntries(
      [...snap.days].flatMap(([d, v]) => (v.goal ? [[d, v.goal.kind]] : [])),
    ),
    todayFactor: settings.coachToday?.date === snap.today ? settings.coachToday.factor : undefined,
  };
}

function contextFor(snap: Snapshot, settings: Settings, now: Date) {
  return buildChatContext({
    today: snap.today,
    now,
    todayGoal: snap.todayGoal,
    todayProgress: snap.todayProgress,
    todayNotes: snap.todayNotes,
    todayRecovery: snap.todayRecovery,
    plan: snap.plan,
    nextPlan: snap.nextPlan,
    days: snap.days,
    doneKm: snap.week.doneKm,
    recentWeeksKm: snap.week.recentWeeksKm,
    streak: {
      current: snap.streak.current,
      longest: snap.streak.longest,
      freezes: snap.streak.freezes,
      restLeftThisWeek: snap.streak.restLeftThisWeek,
    },
    settings,
    nextPeriodStart: snap.cycle?.next?.start ?? null,
    feelings: snap.feelings,
    strengthThisWeek: snap.strength.thisWeek.length,
    heart: snap.week.heart,
    focus: snap.focus,
    score: snap.progress,
    strengthToday: snap.strength.target
      ? { ...snap.strength.target, done: snap.strength.today, partOfTheGoal: true }
      : null,
    busyDays: snap.busyDays,
    busyWhy: snap.busyWhy,
    monthlyChallenge: snap.challenge.upcoming,
    forecast: snap.weather.forecast,
  });
}

/** Recent conversation as API messages (must start with the walker). */
function historyMessages(history: ChatMessage[], n: number) {
  const recent = history.filter((m) => !(m.role === 'assistant' && m.error)).slice(-n);
  while (recent.length && recent[0].role !== 'user') recent.shift();
  return recent.map((m) => ({ role: m.role, content: historyText(m) }));
}

const newId = (now: number) => `${now}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * Send a message: saves it, asks Claude with the recent conversation plus
 * today's data, saves and returns the answer (or an error bubble).
 */
export async function sendChat(
  db: SQLiteDatabase,
  text: string,
  snap: Snapshot,
  settings: Settings,
  now = new Date(),
  fetchImpl?: typeof fetch,
): Promise<ChatMessage[]> {
  const t = now.getTime();
  const user: ChatMessage = { id: newId(t), role: 'user', text: text.trim(), at: t };
  await saveChatMessage(db, user);
  const history = (await loadChat(db)).filter((m) => !(m.role === 'assistant' && m.error));
  let answer: ChatMessage;
  try {
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error('Add your Claude API key in Settings first.');
    const context = contextFor(snap, settings, now);
    const past = historyMessages(history.filter((m) => m.id !== user.id), CHAT_HISTORY - 1);
    const messages = [
      ...past,
      { role: 'user' as const, content: `Current data (JSON):\n${JSON.stringify(context)}\n\nMessage:\n${user.text}` },
    ];
    const { json } = await askClaude({ apiKey, system: SYSTEM, schema: CHAT_SCHEMA as unknown as Record<string, unknown>, messages, fetchImpl, db, purpose: 'chat' });
    answer = chatReplyFrom(json, checkContext(snap, settings), newId(t + 1), t + 1);
  } catch (e) {
    answer = { id: newId(t + 1), role: 'assistant', text: await coachErrorMessage(e), proposals: [], at: t + 1, error: true };
  }
  await saveChatMessage(db, answer);
  return [...history.filter((m) => !(m.role === 'assistant' && m.error)), answer];
}

export type ChatDecision = {
  message: ChatMessage;
  error?: string;
  /** What the app should do next: re-sync, maybe with today's goal redone or a goal type picked. */
  refresh?: { regenerateToday?: boolean; todayKind?: RegularKind; restoreDay?: string };
  settingsPatch?: Partial<Settings>;
};

/** Apply, skip or undo one proposal from a chat answer. */
export async function decideChatProposal(
  db: SQLiteDatabase,
  message: Extract<ChatMessage, { role: 'assistant' }>,
  proposalId: string,
  to: 'applied' | 'dismissed' | 'pending',
  snap: Snapshot,
  settings: Settings,
): Promise<ChatDecision> {
  const p = message.proposals.find((x) => x.id === proposalId);
  if (!p || p.status === to) return { message };
  const a = p.action;
  const today = snap.today;
  const todayDone = !!snap.todayProgress?.done;
  const result: ChatDecision = { message };
  let from = p.from;

  if (to === 'applied' || p.status === 'applied') {
    const undo = to !== 'applied';
    if (a.type === 'period_started') {
      const starts = settings.periodStarts.filter((d) => d !== a.date);
      result.settingsPatch = { periodStarts: undo ? starts : [...starts, a.date].sort().slice(-24) };
      result.refresh = { regenerateToday: true };
    } else if (a.type === 'restore_day') {
      if (undo) return { message, error: 'Putting the day back can’t be undone here.' };
      result.refresh = { restoreDay: a.date };
    } else if (a.type === 'move_challenge') {
      const moves = { ...settings.challengeMoves };
      if (undo) delete moves[a.month];
      else moves[a.month] = a.to;
      result.settingsPatch = { challengeMoves: moves };
      result.refresh = { regenerateToday: true };
    } else if (a.type === 'rest_today' || a.type === 'today_kind') {
      if (a.date !== today) return { message, error: 'That was for another day.' };
      if (todayDone) return { message, error: 'Today’s goal is already done.' };
      if (a.type === 'rest_today') {
        result.settingsPatch = { coachRestDay: undo ? null : { date: today, reason: p.reason } };
        result.refresh = { regenerateToday: true };
      } else if (undo) {
        // Back to the plan's goal for today.
        result.settingsPatch = { coachToday: null };
        result.refresh = { regenerateToday: true };
      } else {
        // Another goal type and/or a lighter goal; it also ends a coach rest day.
        result.settingsPatch = {
          // Stored even at full size: a day the coach adjusted is an easy one (zone 2).
          coachToday: { date: today, factor: a.factor ?? 1, reason: p.reason },
          ...(settings.coachRestDay?.date === today ? { coachRestDay: null } : {}),
        };
        result.refresh = { regenerateToday: true, ...(a.kind ? { todayKind: a.kind } : {}) };
      }
    } else {
      const saved = await loadWeekPlan(db, a.week);
      if (!saved) return { message, error: 'That week’s plan is gone.' };
      const plan = normalizePlan(saved);
      // Same moves as the Sunday review.
      const asReview: CoachProposal = {
        ...p,
        action: a.type === 'move_session' ? { type: 'move_session', sessionId: a.sessionId, to: a.to } : { type: 'scale_week', factor: a.factor },
      };
      if (undo) {
        const back = undoProposal(plan, asReview, today, todayDone);
        if (!back) return { message, error: 'This can’t be undone anymore (that day passed or is taken).' };
        await saveWeekPlan(db, back);
      } else {
        const r = applyProposal(plan, asReview, today, todayDone);
        if (!r) return { message, error: 'This change doesn’t fit the plan anymore.' };
        await saveWeekPlan(db, r.plan);
        from = r.from;
      }
      result.refresh = { regenerateToday: a.week === snap.plan.week };
    }
  }
  if (result.settingsPatch) await saveSettings(db, result.settingsPatch);
  const next: ChatMessage = {
    ...message,
    proposals: message.proposals.map((x): ChatProposal => (x.id === proposalId ? { ...x, status: to, ...(from ? { from } : {}) } : x)),
  };
  await saveChatMessage(db, next);
  return { ...result, message: next };
}

const CHECKIN_PROMPT = `This is your morning check-in, not a message from the walker: they'll get it as a notification. It runs only on days when something stands out (reasons below). Write 1–3 short sentences for today, and propose a change only if it clearly helps. If nothing useful needs saying (e.g. a follow-up that doesn't matter today), set worth_sending to false.`;

/**
 * The morning check-in: on days when something stands out, the coach writes
 * first (saved in the chat, with proposals to apply). Returns the message, or
 * null on an ordinary day / nothing worth sending / an error.
 */
export async function runDailyCheckin(
  db: SQLiteDatabase,
  snap: Snapshot,
  settings: Settings,
  now = new Date(),
  fetchImpl?: typeof fetch,
): Promise<Extract<ChatMessage, { role: 'assistant' }> | null> {
  const history = await loadChat(db);
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  const reasons = checkinReasons({
    today: snap.today,
    todayRecovery: snap.todayRecovery,
    todayReadiness: snap.todayReadiness,
    days: snap.days,
    weekPlannedKm: snap.week.volume.km,
    weekDoneKm: snap.week.doneKm,
    restLeftThisWeek: snap.streak.restLeftThisWeek,
    streak: snap.streak.current,
    lastUserMessageAt: lastUser?.at ?? null,
    yesterdayFelt: snap.feelings[addDays(snap.today, -1)] ?? null,
    now,
  });
  if (!reasons.length || snap.todayProgress?.done) return null;
  const apiKey = await getApiKey();
  if (!apiKey) return null;
  try {
    const context = contextFor(snap, settings, now);
    const { json } = await askClaude({
      apiKey,
      system: SYSTEM,
      schema: CHECKIN_SCHEMA as unknown as Record<string, unknown>,
      db,
      purpose: 'checkin',
      messages: [
        ...historyMessages(history, 10),
        {
          role: 'user',
          content: `${CHECKIN_PROMPT}\n\nWhy today:\n- ${reasons.join('\n- ')}\n\nCurrent data (JSON):\n${JSON.stringify(context)}`,
        },
      ],
      fetchImpl,
    });
    if ((json as { worth_sending?: unknown })?.worth_sending === false) return null;
    const t = now.getTime();
    const m = chatReplyFrom(json, checkContext(snap, settings), newId(t), t);
    if (m.role !== 'assistant') return null;
    const message = { ...m, checkin: true };
    await saveChatMessage(db, message);
    return message;
  } catch {
    return null; // a missed check-in is fine
  }
}

const CONGRATS_PROMPT = `The walker just completed today's goal. This is not a message from them: they'll get your words as a notification. Write 1–2 short, warm, specific sentences of congratulations (use the numbers: how much, how far over the goal, the streak, the week so far). No proposals. Set worth_sending to true.`;

/**
 * When today's goal is completed: a short congratulation from the coach,
 * saved in the chat. Null when the coach is off, there's no key, or on error.
 */
export async function runCongrats(
  db: SQLiteDatabase,
  snap: Snapshot,
  settings: Settings,
  now = new Date(),
  fetchImpl?: typeof fetch,
): Promise<Extract<ChatMessage, { role: 'assistant' }> | null> {
  if (!snap.todayProgress?.done) return null;
  const apiKey = await getApiKey();
  if (!apiKey) return null;
  try {
    const history = await loadChat(db);
    const context = contextFor(snap, settings, now);
    const { json } = await askClaude({
      apiKey,
      system: SYSTEM,
      schema: CHECKIN_SCHEMA as unknown as Record<string, unknown>,
      db,
      purpose: 'congrats',
      messages: [
        ...historyMessages(history, 6),
        { role: 'user', content: `${CONGRATS_PROMPT}\n\nCurrent data (JSON):\n${JSON.stringify(context)}` },
      ],
      fetchImpl,
    });
    const t = now.getTime();
    const m = chatReplyFrom({ ...(json as object), proposals: [] }, checkContext(snap, settings), newId(t), t);
    if (m.role !== 'assistant') return null;
    const message = { ...m, congrats: true };
    await saveChatMessage(db, message);
    return message;
  } catch {
    return null; // the plain notification goes out instead
  }
}
