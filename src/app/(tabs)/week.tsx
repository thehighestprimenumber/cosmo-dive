import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { addDays, daysBetween } from '../../domain/dates';
import { briskSeconds, formatMinutes, formatValue, walkMeters, goalEmoji, goalTitle } from '../../domain/format';
import { addEventWithForm } from '../../services/calendar';
import type { UpcomingChallenge } from '../../domain/challenge';
import { isMovable, placeSession, RESTORE_DAYS, sessionOn, switchedAway, type KeySession, type SessionKind, type WeekPlan } from '../../domain/plan';
import type { DateKey, GoalEvent } from '../../domain/types';
import { sourceFor } from '../../sources';
import { useApp } from '../../state/AppState';
import { Button, Card, Field, Label, ProgressBar, styles } from '../../ui/components';
import { CoachCard } from '../../ui/CoachCard';
import { weatherEmoji } from '../../domain/weather';
import { progressLine, unitOf } from '../../domain/units';
import { colors, STATUS_COLOR } from '../../ui/theme';

const SESSION_LABEL: Record<SessionKind, string> = {
  long_walk: '🥾 Long walk',
  back_to_back: '🥾 Long walk, day 2',
  brisk_walk: '⚡ Brisk walk',
  trek_day: '🏔️ Trek day',
};

/** General health, any sport: the key sessions aren't walks. */
const HEALTH_LABEL: Partial<Record<SessionKind, string>> = {
  long_walk: '🌿 Long cardio',
  brisk_walk: '⚡ Intensity',
};
const labelFor = (k: SessionKind, s: { event?: unknown; anySport?: boolean } | null | undefined) =>
  (s && !s.event && s.anySport ? HEALTH_LABEL[k] : undefined) ?? SESSION_LABEL[k];

const dayName = (d: DateKey) =>
  new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

export default function WeekScreen() {
  const { snapshot, settings } = useApp();
  if (!snapshot || !settings) return null;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.h1, { marginBottom: 12 }]}>This week</Text>

        {snapshot.focus === 'cardio' && snapshot.week.cardio ? <ScoreCard /> : <VolumeCard />}
        <WeatherCard />
        <WeekList plan={snapshot.plan} />
        <UpcomingChallenges />

        <CoachCard />

        {snapshot.nextPlan ? (
          <>
            <Text style={[styles.h2, { marginTop: 8 }]}>Next week · {snapshot.nextPlan.volume?.km ?? '?'} km</Text>
            <Text style={[styles.muted, { marginBottom: 8 }]}>
              Arrange it now if you already know your week. Its km are confirmed on Monday.
            </Text>
            <WeekList plan={snapshot.nextPlan} />
          </>
        ) : (
          <Text style={[styles.hint, { textAlign: 'center', marginBottom: 16 }]}>
            Next week’s plan appears on Sunday evening.
          </Text>
        )}

        <EventCard />
        <CycleCard />
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * The week and the month in the focus's own score unit (heart minutes for the
 * general-health focus): one currency for days, week and month.
 */
function ScoreCard() {
  const { snapshot } = useApp();
  if (!snapshot) return null;
  const { week, month } = snapshot.progress;
  const unit = unitOf(week.unit);
  const cardio = snapshot.week.cardio;
  const badge = cardio?.light === 'period' ? '🌸 Light week (period)' : cardio?.light === 'every4' ? '🌙 Light week' : null;
  const monthName = new Date(snapshot.today + 'T12:00:00').toLocaleDateString([], { month: 'long' });
  return (
    <Card>
      <Label>{unit.emoji} Your heart plan</Label>
      <Text style={styles.h2}>
        {unit.format(week.target)} this week
      </Text>
      {badge && <Text style={styles.body}>{badge}</Text>}
      <ProgressBar fraction={week.target ? Math.min(1, week.done / week.target) : 0} done={week.left === 0} />
      <Text style={styles.body}>{progressLine(week)}</Text>
      {snapshot.week.heart.vigorous > 0 && (
        <Text style={styles.muted}>
          {snapshot.week.heart.moderate} min moderate + {snapshot.week.heart.vigorous} min vigorous (counted twice)
        </Text>
      )}
      <Text style={[styles.body, { marginTop: 8 }]}>
        {monthName}: {progressLine(month)}
      </Text>
      <ProgressBar fraction={month.target ? Math.min(1, month.done / month.target) : 0} done={month.left === 0} />
      <Text style={[styles.hint, { marginTop: 4 }]}>
        {unit.explain} The week grows at most 10% a week up to the WHO’s 150, then at most 5% toward its upper end, 300; every day’s goal
        is a share of what’s left, in a different type each day (heart minutes, time, Zone 2+, distance walking or
        riding), all worth the same. The month adds up its weeks.
      </Text>
      {cardio?.notes.map((n) => (
        <Text key={n} style={[styles.muted, { marginTop: 4 }]}>
          · {n}
        </Text>
      ))}
    </Card>
  );
}

/** Week n of the plan: km planned / done / left, last week, and why. */
function VolumeCard() {
  const { snapshot, settings } = useApp();
  if (!snapshot || !settings) return null;
  const { volume, doneKm, leftKm, lastWeekKm, targetKm } = snapshot.week;
  const ev = settings.event;
  const heading = ev
    ? `Toward ${ev.name}`
    : settings.dailyTargetKm
      ? `Toward ${settings.dailyTargetKm} km a day`
      : 'Your weekly plan';
  const badge =
    volume.light === 'period'
      ? '🌸 Light week (period)'
      : volume.light === 'every4'
        ? '🌙 Light week'
        : volume.eventWeek
          ? '🏔️ Event week'
          : volume.preEvent
            ? '🪶 Lighter week before your goal'
            : volume.backToBack
              ? '🥾🥾 Back-to-back week'
              : null;

  return (
    <Card>
      <Label>{heading}</Label>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={styles.h2}>{targetKm} km this week</Text>
        <Text style={styles.muted}>last week {lastWeekKm} km</Text>
      </View>
      {badge && <Text style={styles.body}>{badge}</Text>}
      <ProgressBar fraction={targetKm ? Math.min(1, doneKm / targetKm) : 0} done={leftKm === 0} />
      <Text style={styles.body}>
        {doneKm} km done · {leftKm} km left
        {snapshot.week.elevationKnown ? ` · ⛰️ ${snapshot.week.climbM} m climbed` : ''}
      </Text>
      {targetKm < volume.km && (
        <Text style={styles.hint}>
          The plan’s level is {volume.km} km; this week asks {targetKm}: the long walk at its weekly size (the big one is
          the monthly challenge){snapshot.busyDays.some((d) => d >= snapshot.plan.week && d <= addDays(snapshot.plan.week, 6)) ? ' and lighter work days' : ''}.
          Dance and other workouts without distance count as km at your walking pace.
        </Text>
      )}
      <Text style={styles.body}>
        ❤️ Zone 2: {snapshot.week.zone2.minutes} of {snapshot.week.zone2.targetMin} min
      </Text>
      {snapshot.week.heart && (
        <Text style={styles.body}>
          💓 Heart minutes: {snapshot.week.heart.total} of {snapshot.week.heart.target} (WHO)
          {snapshot.week.heart.vigorous > 0 ? ` · ${snapshot.week.heart.vigorous} vigorous count double` : ''}
        </Text>
      )}
      {snapshot.week.zone2.aerobic && (
        <Text style={styles.hint}>
          Aerobic base phase for the altitude: more easy Zone 2 days. A stronger base makes the same effort cheaper
          when there’s less oxygen.
        </Text>
      )}
      {ev?.ascentM && !snapshot.week.elevationKnown ? (
        <Text style={[styles.hint, { color: colors.pending }]}>
          No elevation from your watch yet, so long walks don’t have a climb target. Check Diagnostics, and that Samsung
          Health shares elevation with Health Connect.
        </Text>
      ) : null}
      <Text style={[styles.hint, { marginTop: 4 }]}>
        Heading to {volume.destinationKm} km a week, at most +10% a week. Days adapt to what you’ve done: do more
        today and the rest of the week gets lighter.
      </Text>
      {volume.notes.map((n) => (
        <Text key={n} style={[styles.muted, { marginTop: 4 }]}>
          · {n}
        </Text>
      ))}
    </Card>
  );
}

function WeekList({ plan }: { plan: WeekPlan }) {
  const { snapshot, settings, moveKeySession, syncing, updateSettings, refresh } = useApp();
  const [moving, setMoving] = useState<string | null>(null);
  if (!snapshot || !settings) return null;
  const today = snapshot.today;
  const todayDone = !!snapshot.todayProgress?.done;
  const days = Array.from({ length: 7 }, (_, i) => addDays(plan.week, i));
  const dropped = plan.sessions.filter((s) => s.dropped);
  const challenge = snapshot.challenge.weeks.includes(plan.week);
  const trekIndex = (s: KeySession) => plan.sessions.filter((x) => x.kind === 'trek_day').indexOf(s) + 1;

  const { thisMonth, byCycle, upcoming } = snapshot.challenge;
  /** To the next week that isn't your period week. */
  const moveChallenge = async () => {
    let to = addDays(plan.week, 7);
    while (upcoming.periodWeeks.includes(to)) to = addDays(to, 7);
    await updateSettings({ challengeMoves: { ...settings.challengeMoves, [upcoming.month]: to } });
    await refresh({ regenerateToday: true });
  };
  const undoMove = async () => {
    const moves = { ...settings.challengeMoves };
    delete moves[upcoming.month];
    await updateSettings({ challengeMoves: moves });
    await refresh({ regenerateToday: true });
  };
  const isThisWeek = plan.week <= today && addDays(plan.week, 6) >= today;
  const challengeNote = !isThisWeek
    ? ''
    : challenge
      ? `🏆 This week has the month’s challenge${!settings.event && settings.anySport ? ' (any sport)' : ' walk'}${byCycle ? ' (your high-energy week)' : ''}.`
      : thisMonth > plan.week
        ? `🏆 This month’s challenge: the week of ${dayName(thisMonth)}${byCycle ? ', your high-energy week' : ''}.`
        : '';
  return (
    <Card>
      {challengeNote ? <Text style={[styles.hint, { marginBottom: 6 }]}>{challengeNote}</Text> : null}
      {isThisWeek && upcoming.week === plan.week && !upcoming.done && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
          <View style={{ flex: 1 }}>
            <Button variant="secondary" title="🏆 Move the challenge to next week" onPress={() => void moveChallenge()} disabled={syncing} />
          </View>
        </View>
      )}
      {isThisWeek && upcoming.moved && upcoming.week !== plan.week && (
        <Text style={[styles.hint, { marginBottom: 6 }]}>
          You moved this month’s challenge.{' '}
          <Text style={{ color: colors.accent, fontWeight: '700' }} onPress={() => void undoMove()}>
            Undo
          </Text>
        </Text>
      )}
      {days.map((d) => {
        const session = sessionOn(plan, d);
        const view = snapshot.days.get(d);
        const goal = view?.goal ?? snapshot.previews[d] ?? null;
        const isFuture = d > today;
        const canMove = session && isMovable(session) && (d > today || (d === today && !todayDone));
        const status = view?.status ?? (isFuture ? 'future' : 'none');
        return (
          <View key={d} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.cardBorder }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: STATUS_COLOR[status] }} />
              <Text style={[styles.body, { width: 92, fontWeight: d === today ? '800' : '400' }]}>
                {d === today ? 'Today' : dayName(d)}
                {snapshot.busyDays.includes(d) ? ' 💼' : ''}
                {(() => {
                  const f = snapshot.weather.forecast.find((x) => x.date === d);
                  return f ? ` ${weatherEmoji(f)}` : '';
                })()}
              </Text>
              <View style={{ flex: 1 }}>
                {session ? (
                  <Text style={styles.body}>
                    {session.kind === 'long_walk' && challenge
                      ? !settings.event && settings.anySport
                        ? '🏆 Monthly challenge (any sport)'
                        : '🏆 Monthly challenge walk'
                      : goal && goal.kind === 'intervals'
                        ? `${goalEmoji(goal)} ${goalTitle(goal, settings)}`
                        : labelFor(session.kind, settings)}
                    {session.kind === 'trek_day' ? ` ${trekIndex(session)}` : ''}
                    {goal && 'meters' in goal ? ` · ${isFuture ? 'about ' : ''}${formatValue(goal, goal.meters)}` : ''}
                    {goal && (goal.kind === 'duration' || goal.kind === 'hr_zone') ? ` · ${goalTitle(goal, settings)}` : ''}
                    {goal && goal.kind === 'long_walk' && goal.ascentM ? `, ⛰️ ${goal.ascentM} m` : ''}
                    {goal && goal.kind === 'brisk_walk' ? ` (~${formatMinutes(briskSeconds(goal))})` : ''}
                    {goal && walkMeters(goal) != null && d >= today ? <MapLink km={walkMeters(goal)! / 1000} kind={goal.kind} /> : null}
                  </Text>
                ) : goal && !isFuture ? (
                  <Text style={styles.muted}>
                    {goalEmoji(goal)} {goalTitle(goal, settings)}
                    {walkMeters(goal) != null && d >= today ? <MapLink km={walkMeters(goal)! / 1000} kind={goal.kind} /> : null}
                  </Text>
                ) : (
                  <Text style={styles.muted}>{isFuture ? 'Daily goal, set on the day' : '—'}</Text>
                )}
                {snapshot.busyWhy[d] && d >= today ? (
                  snapshot.busyDays.includes(d) ? (
                    <Text style={styles.hint}>
                      💼 Work day: {snapshot.busyWhy[d].join(', ') || 'from your calendar'}.{' '}
                      <Text
                        style={{ color: colors.accent, fontWeight: '700' }}
                        onPress={async () => {
                          await updateSettings({ notWorkDays: [...(settings?.notWorkDays ?? []), d].filter((x) => x >= addDays(today, -14)) });
                          await refresh({ regenerateToday: d === today });
                        }}
                      >
                        Not a work day
                      </Text>
                    </Text>
                  ) : (
                    <Text style={styles.hint}>
                      You said it isn’t a work day.{' '}
                      <Text
                        style={{ color: colors.accent, fontWeight: '700' }}
                        onPress={async () => {
                          await updateSettings({ notWorkDays: (settings?.notWorkDays ?? []).filter((x) => x !== d) });
                          await refresh({ regenerateToday: d === today });
                        }}
                      >
                        Undo
                      </Text>
                    </Text>
                  )
                ) : null}
                {(() => {
                  const away = d <= today && d >= addDays(today, -RESTORE_DAYS) ? switchedAway(plan, d, { kind: view?.goal?.kind, switchedFrom: view?.meta?.switchedFrom }) : null;
                  if (!away) return null;
                  return (
                    <Text style={styles.hint}>
                      You switched this day’s goal: the {labelFor(away.kind, settings).toLowerCase()} moved on.{' '}
                      <Text
                        style={{ color: colors.accent, fontWeight: '700' }}
                        onPress={() =>
                          Alert.alert(
                            'Back to the planned goal?',
                            `${dayName(d)}’s goal goes back to the ${labelFor(away.kind, settings).toLowerCase()} and is checked again with what you did that day, even if it was already complete.`,
                            [
                              { text: 'Cancel', style: 'cancel' },
                              { text: 'Put it back', onPress: () => void refresh({ restoreDay: d }) },
                            ],
                          )
                        }
                      >
                        ↩️ Undo
                      </Text>
                    </Text>
                  );
                })()}
                {session && session.day !== session.plannedDay && (
                  <Text style={styles.hint}>
                    Moved from {dayName(session.plannedDay)}
                    {snapshot.busyDays.includes(session.plannedDay) && !session.pinned ? ' (work day)' : ''}
                  </Text>
                )}
              </View>
              {canMove && (
                <Pressable onPress={() => setMoving(moving === session.id ? null : session.id)} hitSlop={8}>
                  <Text style={{ color: colors.accent, fontWeight: '700' }}>Move</Text>
                </Pressable>
              )}
            </View>
            {session && moving === session.id && (
              <View style={[styles.chips, { marginTop: 8 }]}>
                {Array.from({ length: 7 }, (_, k) => addDays(plan.week, k))
                  .filter((x) => x !== d && !!placeSession(plan, session.id, x, today, todayDone))
                  .map((x) => (
                    <Pressable
                      key={x}
                      disabled={syncing}
                      style={styles.chip}
                      onPress={async () => {
                        setMoving(null);
                        await moveKeySession(plan.week, session.id, x);
                      }}
                    >
                      <Text style={styles.chipText}>
                        {x === today ? 'Today' : dayName(x)}
                        {sessionOn(plan, x) ? ' ⇄' : ''}
                      </Text>
                    </Pressable>
                  ))}
              </View>
            )}
          </View>
        );
      })}
      {dropped.map((s) => (
        <Text key={s.id} style={[styles.hint, { marginTop: 8 }]}>
          {s.swapped
            ? `🔁 ${labelFor(s.kind, settings)} done another way on ${dayName(s.swapped)} (same effort, any sport).`
            : `${SESSION_LABEL[s.kind]} skipped this week: no free day was left.`}
          {Array.from({ length: 7 }, (_, k) => addDays(plan.week, k))
            .filter((x) => !!placeSession(plan, s.id, x, today, todayDone))
            .map((x) => (
              <Text key={x} style={{ color: colors.accent, fontWeight: '700' }} onPress={() => void moveKeySession(plan.week, s.id, x)}>
                {'  '}Do it {x === today ? 'today' : dayName(x)}
              </Text>
            ))}
        </Text>
      ))}
    </Card>
  );
}

/** A dated goal (a hike, or a multi-day trek) the plan builds toward. */
function EventCard() {
  const { settings, snapshot, updateSettings, refresh } = useApp();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(settings?.event?.name ?? '');
  const [km, setKm] = useState(settings?.event ? String(settings.event.km) : '');
  const [days, setDays] = useState(settings?.event?.days ? String(settings.event.days) : '1');
  const [date, setDate] = useState(settings?.event?.date ?? '');
  const [climb, setClimb] = useState(settings?.event?.ascentM ? String(settings.event.ascentM) : '');
  const [altitude, setAltitude] = useState(settings?.event?.altitudeM ? String(settings.event.altitudeM) : '');
  if (!settings || !snapshot) return null;
  const ev = settings.event;

  const save = async () => {
    const k = Number(km.replace(',', '.'));
    const n = Number(days);
    if (!name.trim()) return Alert.alert('Give your goal a name, e.g. “Sierra Norte trek”.');
    if (!(k >= 3 && k <= 60)) return Alert.alert('Distance per day should be between 3 and 60 km.');
    if (!(Number.isInteger(n) && n >= 1 && n <= 21)) return Alert.alert('Days should be a whole number from 1 to 21.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= snapshot.today) {
      return Alert.alert('Date should look like 2027-07-10 and be in the future.');
    }
    const up = climb.trim() ? Number(climb) : 0;
    if (!(up >= 0 && up <= 3000)) return Alert.alert('Climb per day should be 0–3000 m, or empty.');
    const alt = altitude.trim() ? Number(altitude) : 0;
    if (!(alt >= 0 && alt <= 6000)) return Alert.alert('Altitude should be 0–6000 m, or empty.');
    const event: GoalEvent = {
      name: name.trim(),
      km: k,
      date,
      days: n,
      ...(up ? { ascentM: up } : {}),
      ...(alt ? { altitudeM: alt } : {}),
    };
    await updateSettings({ event });
    setEditing(false);
    await refresh({ regenerateToday: true });
  };

  if (!editing && ev && addDays(ev.date, (ev.days ?? 1) - 1) >= snapshot.today) {
    const until = daysBetween(snapshot.today, ev.date);
    const multi = (ev.days ?? 1) >= 2;
    return (
      <Card style={{ borderColor: colors.accent }}>
        <Label>🎯 Goal with a date</Label>
        <Text style={styles.h2}>
          {ev.name}: {multi ? `${ev.days} days × ${ev.km} km` : `${ev.km} km`}
          {ev.ascentM ? `, ⛰️ ${ev.ascentM} m up a day` : ''}
          {ev.altitudeM ? `, up to ${ev.altitudeM} m` : ''}
        </Text>
        <Text style={styles.muted}>
          {until <= 0 ? 'It’s on! You’ve trained for this.' : `Starts ${ev.date} · in ${until} days (${Math.round(until / 7)} weeks)`}.
          {multi
            ? ' Your weekly km grows toward it; in the last 8 weeks before the taper the long walk becomes two days in a row.'
            : ' Your weekly km grows toward it, with a lighter week just before.'}
        </Text>
        {snapshot.week.volume.reachableEventKm != null && (
          <Text style={[styles.body, { color: colors.pending, marginTop: 6 }]}>
            ⚠️ At a safe pace you’ll reach about {snapshot.week.volume.reachableEventKm} km by then.
          </Text>
        )}
        <Button title="Edit" variant="secondary" onPress={() => setEditing(true)} />
        <Button
          title="Remove"
          variant="secondary"
          onPress={async () => {
            await updateSettings({ event: null });
            await refresh({ regenerateToday: true });
          }}
        />
      </Card>
    );
  }

  if (!editing) {
    return (
      <Card>
        <Label>🎯 Goal with a date</Label>
        <Text style={styles.muted}>
          Training for a hike or a multi-day trek? Add it and your weekly plan builds up to it.
        </Text>
        <Button title="Add a goal with a date" variant="secondary" onPress={() => setEditing(true)} />
      </Card>
    );
  }

  return (
    <Card>
      <Label>🎯 Goal with a date</Label>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Sierra Norte trek" />
      <Field
        label="Distance per day (km)"
        value={km}
        onChangeText={setKm}
        keyboardType="decimal-pad"
        placeholder="15"
        hint="For a multi-day trek, the longest day’s distance."
      />
      <Field label="Days in a row" value={days} onChangeText={setDays} keyboardType="number-pad" placeholder="1" />
      <Field
        label="Climb per day (m, optional)"
        value={climb}
        onChangeText={setClimb}
        keyboardType="number-pad"
        placeholder="900"
        hint="Metres up on the hardest day. Long walks then become hill walks that build up to it."
      />
      <Field
        label="Highest altitude (m, optional)"
        value={altitude}
        onChangeText={setAltitude}
        keyboardType="number-pad"
        placeholder="3000"
        hint="From 1500 m, the 16 weeks before the trip build your aerobic base: more easy Zone 2 days."
      />
      <Field
        label="First day"
        value={date}
        onChangeText={setDate}
        keyboardType="numbers-and-punctuation"
        placeholder="2027-07-10"
      />
      <Button title="Save" onPress={save} />
      <Button title="Cancel" variant="secondary" onPress={() => setEditing(false)} />
    </Card>
  );
}

/** Light weeks follow your period: from Health Connect, or a "started today" tap. */
type CycleView = NonNullable<ReturnType<typeof useApp>['snapshot']>['cycle'];

/** What the app read from your records, and what it predicts. */
function CycleSummary({ cycle, today }: { cycle: NonNullable<CycleView>; today: DateKey }) {
  const range = (p: { start: DateKey; end: DateKey }) => `${dayName(p.start)} – ${dayName(p.end)}`;
  const ongoing = cycle.next && cycle.next.start <= today;
  const rows: [string, string][] = [
    [
      'Cycle length',
      cycle.source === 'history'
        ? `${cycle.cycleDays} days (median of your last cycles: ${cycle.recentGaps.join(', ')})`
        : `${cycle.cycleDays} days (your setting; needs 2 recorded cycles to learn it${
            cycle.recentGaps.length ? `, found ${cycle.recentGaps[0]}` : ''
          })`,
    ],
    [
      'Period length',
      `${cycle.periodDays} days${cycle.periodSource === 'history' ? ' (from your records)' : ' (default; your records have no end dates)'}`,
    ],
    ['Last recorded', `${range(cycle.lastKnown)} · ${cycle.knownCount} period${cycle.knownCount === 1 ? '' : 's'} known`],
  ];
  if (cycle.next && cycle.next.start !== cycle.lastKnown.start) {
    rows.push([ongoing ? 'Now (predicted)' : 'Next (predicted)', `${range(cycle.next)} · in ${daysBetween(today, cycle.next.start)} days`]);
  }
  return (
    <View style={{ marginBottom: 8 }}>
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <View key={k} style={{ marginBottom: 4 }}>
            <Text style={[styles.body, { fontWeight: '700' }]}>{k}</Text>
            <Text style={styles.muted}>{v}</Text>
          </View>
        ))}
    </View>
  );
}

function CycleCard() {
  const { settings, snapshot, updateSettings, refresh, logPeriodStart, syncing } = useApp();
  const [access, setAccess] = useState<boolean | null>(null);
  const [cycleDays, setCycleDays] = useState(String(settings?.cycleDays ?? 28));
  useEffect(() => {
    let cancelled = false;
    const src = settings ? sourceFor(settings) : null;
    src?.hasCycleAccess
      ?.()
      .then((ok) => !cancelled && setAccess(ok))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings]);
  if (!settings || !snapshot) return null;
  const cycle = snapshot.cycle;

  return (
    <Card>
      <Label>🌸 Light week with your period</Label>
      {cycle ? <CycleSummary cycle={cycle} today={snapshot.today} /> : null}
      <Text style={[styles.muted, { marginBottom: 4 }]}>
        {cycle?.next
          ? 'The week with most of your next period is your light week (25% less, no pace push).'
          : 'Tell Daily Spark when your period starts and the light week will fall on it. Without it, every 4th week is light.'}{' '}
        This stays on your phone.
      </Text>
      <Button title="My period started today" variant="secondary" onPress={logPeriodStart} disabled={syncing} />
      {access === false && (
        <Button
          title="Read cycle data from Health Connect"
          variant="secondary"
          onPress={async () => {
            const src = sourceFor(settings);
            const ok = (await src.requestCycleAccess?.().catch(() => false)) ?? false;
            setAccess(ok);
            if (ok) await refresh({ regenerateToday: true });
          }}
        />
      )}
      <Field
        label="Typical cycle length (days)"
        value={cycleDays}
        onChangeText={setCycleDays}
        keyboardType="number-pad"
        hint={
          cycle?.source === 'history'
            ? 'Not used now: your cycle length comes from your records.'
            : 'Used until 2 cycles are recorded.'
        }
      />
      <Button
        title="Save cycle length"
        variant="secondary"
        onPress={async () => {
          const n = Number(cycleDays);
          if (!(Number.isInteger(n) && n >= 18 && n <= 45)) return Alert.alert('Cycle length should be 18–45 days.');
          await updateSettings({ cycleDays: n });
          await refresh({ regenerateToday: true });
        }}
      />
    </Card>
  );
}

/** Walks worth moving because of the forecast: Apply or Not now. */
function WeatherCard() {
  const { snapshot, settings, moveKeySession, updateSettings, refresh, syncing } = useApp();
  if (!snapshot || !settings || !snapshot.weather.suggestions.length) return null;
  return (
    <Card style={{ borderColor: colors.pending }}>
      <Label>🌦️ Weather</Label>
      {snapshot.weather.suggestions.map((w) => (
        <View key={w.key} style={{ marginTop: 6 }}>
          <Text style={styles.body}>
            {SESSION_LABEL[w.kind]} on {dayName(w.from)}: {w.why}. {dayName(w.to)} looks better ({w.better}).
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title={`Move to ${dayName(w.to)}`} disabled={syncing} onPress={() => moveKeySession(w.week, w.sessionId, w.to)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Not now"
                variant="secondary"
                disabled={syncing}
                onPress={async () => {
                  await updateSettings({ weatherDismissed: [...settings.weatherDismissed, w.key].slice(-30) });
                  await refresh();
                }}
              />
            </View>
          </View>
        </View>
      ))}
    </Card>
  );
}

/** The next monthly challenges with day, km and time, to block the hours early. */
function UpcomingChallenges() {
  const { snapshot, settings } = useApp();
  if (!snapshot || !settings || !snapshot.challenge.next.length) return null;
  const anySport = !settings.event && settings.anySport;
  const block = async (c: UpcomingChallenge) => {
    const t = snapshot.usualTime ?? { hour: 9, minute: 0 };
    const start = new Date(`${c.day}T${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}:00`);
    // Walking time plus half an hour for breaks.
    const end = new Date(start.getTime() + (c.minutes + 30) * 60_000);
    const r = await addEventWithForm(
      {
        title: anySport ? `🏆 Challenge, ${formatMinutes(c.minutes * 60)} any sport` : `🏆 Challenge walk, ${c.km} km`,
        start,
        end,
        notes: `Daily Spark monthly challenge: ${
          anySport
            ? `${c.confirmed ? '' : 'about '}${formatMinutes(c.minutes * 60)} of any sport (a ${c.km} km walk at your pace), plus breaks.`
            : `${c.confirmed ? '' : 'about '}${c.km} km, about ${formatMinutes(c.minutes * 60)} walking at your pace, plus breaks.`
        }${c.confirmed ? '' : ' An estimate: the day and km are confirmed the Sunday before.'}`,
      },
      settings.workCalendars,
    ).catch(() => 'error' as const);
    if (r === 'no-access') Alert.alert('Calendar access is off', 'Allow Calendar for Daily Spark in Android settings to add the event.');
    else if (r === 'no-calendar') Alert.alert('No calendar to add it to', 'Every calendar on this phone is read-only or one of your shift calendars.');
    else if (r === 'error') Alert.alert('Couldn’t open your calendar', 'Try again, or add the event by hand.');
  };
  return (
    <Card>
      <Label>🏆 Upcoming challenges</Label>
      {snapshot.challenge.next.map((c) => (
        <View key={c.week} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.body}>
              <Text style={{ fontWeight: '700' }}>
                {new Date(c.day + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}
              </Text>
              {' · '}
              {c.confirmed ? '' : '~'}
              {anySport ? `${formatMinutes(c.minutes * 60)} any sport (≈ ${c.km} km walk)` : `${c.km} km · ~${formatMinutes(c.minutes * 60)}`}
            </Text>
            <Text style={styles.hint}>{c.confirmed ? 'In the plan' : 'Estimate: confirmed the Sunday before'}</Text>
          </View>
          <Pressable onPress={() => void block(c)} hitSlop={8}>
            <Text style={{ color: colors.accent, fontWeight: '700' }}>📅 Block it</Text>
          </Pressable>
        </View>
      ))}
      <Text style={styles.hint}>
        Estimates use your usual long-walk day and this week’s level. Time is walking at your pace
        {anySport ? ' (ride, dance or walk it, in one outing or a few)' : ''}; the event adds half an hour for breaks. Move a challenge from the challenge week (or ask the coach).
      </Text>
    </Card>
  );
}

function MapLink({ km, kind }: { km: number; kind: string }) {
  return (
    <Text
      style={{ color: colors.accent, fontWeight: '700' }}
      onPress={() => router.push({ pathname: '/route-map', params: { km: String(km), kind } })}
    >
      {'  '}🗺️ Map
    </Text>
  );
}
