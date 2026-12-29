import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { loadChat } from '../../data/db';
import type { ChatMessage } from '../../domain/coachChat';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatKm, formatMinutes, formatValue, goalEmoji, goalSubtitle, goalTitle, walkMeters, formatSpeed } from '../../domain/format';
import { movingPace } from '../../domain/progress';
import { weekSummary } from '../../domain/summary';
import type { Activity, RegularKind } from '../../domain/types';
import { addDays, toDateKey } from '../../domain/dates';
import { ACHIEVEMENTS } from '../../domain/game';
import { sourceFor } from '../../sources';
import { useApp } from '../../state/AppState';
import { Button, Card, ProgressBar, styles } from '../../ui/components';
import { RateCard, StrengthCard } from '../../ui/TodayExtras';
import { BIG_DAY, bigDay, FOCUS_NAME } from '../../domain/strength';
import { colors, STATUS_COLOR } from '../../ui/theme';
import { progressLine } from '../../domain/units';

export default function TodayScreen() {
  const { settings, snapshot, syncing, error, sourceStatus, refresh, connect, updateSettings, updateReady, applyUpdate } = useApp();
  const done = !!snapshot?.todayProgress?.done;
  const game = snapshot?.game;
  const unlockedToday = game
    ? ACHIEVEMENTS.filter((a) => game.achievements[a.id] === snapshot?.today)
    : [];

  // Sleep is an optional extra permission; offer it if it's missing.
  const [sleepAccess, setSleepAccess] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    const src = settings ? sourceFor(settings) : null;
    src?.hasSleepAccess
      ?.()
      .then((ok) => !cancelled && setSleepAccess(ok))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings]);
  const allowSleep = async () => {
    const src = settings ? sourceFor(settings) : null;
    const ok = (await src?.requestSleepAccess?.().catch(() => false)) ?? false;
    setSleepAccess(ok);
    if (ok) refresh();
  };

  // Pop the flame when today's goal flips to done.
  const [scale] = useState(() => new Animated.Value(1));
  const wasDone = useRef(done);
  useEffect(() => {
    if (done && !wasDone.current) {
      Animated.sequence([
        Animated.spring(scale, { toValue: 1.6, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, friction: 3, useNativeDriver: true }),
      ]).start();
    }
    wasDone.current = done;
  }, [done, scale]);

  if (!settings) return null;
  const streak = snapshot?.streak;
  const goal = snapshot?.todayGoal;
  const progress = snapshot?.todayProgress;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => refresh()} tintColor={colors.accent} />}
      >
        {/* Streak header */}
        <View style={{ alignItems: 'center', marginVertical: 24 }}>
          <Animated.Text style={{ fontSize: 64, transform: [{ scale }] }}>{done ? '🔥' : '🔸'}</Animated.Text>
          <Text style={[styles.h1, { fontSize: 48 }]}>{streak?.current ?? 0}</Text>
          <Text style={styles.muted}>day streak · best {streak?.longest ?? 0}</Text>
          <Text style={[styles.muted, { marginTop: 4 }]}>
            {'🧊'.repeat(streak?.freezes ?? 0) || 'No freezes'}
            {'  ·  '}next freeze in {streak?.nextFreezeIn ?? 7} done days
          </Text>
          {game && (
            <View style={{ alignSelf: 'stretch', marginTop: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.body}>⭐ Level {game.level}</Text>
                <Text style={styles.muted}>
                  {game.into} / {game.needed} XP
                </Text>
              </View>
              <ProgressBar fraction={game.into / game.needed} done={false} />
            </View>
          )}
        </View>

        {unlockedToday.length > 0 && (
          <Card style={{ borderColor: colors.pending }}>
            <Text style={styles.label}>New achievement{unlockedToday.length > 1 ? 's' : ''}</Text>
            {unlockedToday.map((a) => (
              <Text key={a.id} style={styles.h2}>
                {a.emoji} {a.title}
              </Text>
            ))}
          </Card>
        )}

        {sourceStatus && sourceStatus.state !== 'ready' && (
          <Card style={{ borderColor: colors.pending }}>
            <Text style={styles.h2}>Can’t read your activities</Text>
            <Text style={styles.muted}>
              {sourceStatus.state === 'unavailable'
                ? sourceStatus.reason
                : 'Daily Spark needs permission to read exercise, distance and heart rate from Health Connect.'}
            </Text>
            {sourceStatus.state === 'needs_permission' && (
              <Button title="Grant access" onPress={async () => (await connect()) && refresh()} />
            )}
          </Card>
        )}

        {error && (
          <Card style={{ borderColor: colors.missed }}>
            <Text style={styles.h2}>Sync failed</Text>
            <Text style={styles.muted}>{error}</Text>
          </Card>
        )}

        {snapshot?.forwarded.some((f) => f.day === snapshot.today) && (
          <Card style={{ borderColor: colors.accent }}>
            <Text style={styles.body}>
              ↪️ Your {snapshot.forwarded.find((f) => f.day === snapshot.today)!.kind === 'brisk_walk' ? 'brisk walk' : 'long walk'}{' '}
              moved to today: its day passed before you could do it.
            </Text>
          </Card>
        )}

        {updateReady && (
          <Card style={{ borderColor: colors.accent }}>
            <Text style={styles.body}>🆕 A new version of Daily Spark is ready.</Text>
            <Button title="Restart to update" onPress={() => applyUpdate()} />
          </Card>
        )}

        {/* Today's goal */}
        {goal === null && (
          <Card>
            <Text style={styles.h2}>😴 Rest day</Text>
            <Text style={styles.muted}>From your old fixed schedule. Your streak is safe today.</Text>
          </Card>
        )}
        {goal && progress && (
          <Card style={done ? { borderColor: colors.done } : undefined}>
            <Text style={styles.label}>{snapshot.todayRecovery
                ? '🛌 Recovery day'
                : snapshot.todayBoss
                  ? '⚔️ Boss day'
                  : snapshot.todayChallenge
                    ? '🏆 Monthly challenge'
                    : 'Today’s goal'}</Text>
            <Text style={styles.h2}>
              {goalEmoji(goal)} {goalTitle(goal, settings)}
            </Text>
            {snapshot.todayReadiness === 'low' && <Text style={styles.body}>🪫 Take it easier today</Text>}
            {snapshot.todayReadiness === 'high' && <Text style={styles.body}>🔋 Well rested: a little extra today</Text>}
            <Text style={styles.muted}>{goalSubtitle(goal, settings)}</Text>
            <ProgressBar fraction={progress.fraction} done={done} />
            <Text style={styles.body}>
              {done
                ? `Goal complete! 🎉 ${formatValue(goal, progress.value)}`
                : `${formatValue(goal, progress.value)} of ${formatValue(goal, progress.target)}`}
            </Text>
            {goal.kind === 'brisk_walk' && <BriskWalks activities={snapshot.todayActivities} paceSPerKm={goal.paceSPerKm} />}
            {goal.kind === 'distance' && <DistanceBreakdown activities={snapshot.todayActivities} rideFactor={settings.rideFactor} />}
            {progress.strength && (
              <Text style={styles.body}>
                {progress.strength.done ? '✅' : '💪'} + {progress.strength.minutes} min of strength ·{' '}
                {FOCUS_NAME[progress.strength.focus].toLowerCase()}
                {progress.strength.done
                  ? ' · done'
                  : bigDay(progress.value, progress.target)
                    ? ' · covered by a big day (it moves on)'
                    : progress.value >= progress.target
                      ? ` · the part left (or reach ${BIG_DAY}× the goal)`
                      : ''}
              </Text>
            )}
            {progress.ascent && (
              <Text style={styles.body}>
                ⛰️ {Math.round(progress.ascent.value)} of {progress.ascent.target} m climbed (in the same walk)
              </Text>
            )}
            {walkMeters(goal) != null && !done && (
              <Button
                variant="secondary"
                title="🗺️ Plan the route on a map"
                onPress={() =>
                  router.push({
                    pathname: '/route-map',
                    // Distance goals add up over the day: the map shows what's left.
                    params: { km: String((goal.kind === 'distance' ? Math.max(progress.target - progress.value, 500) : walkMeters(goal)!) / 1000), kind: goal.kind },
                  })
                }
              />
            )}
            {snapshot.todayRecovery && !done && (
              <Text style={[styles.body, { marginTop: 4 }]}>
                Yesterday was a big one. Rest today, or take an easy stroll if you feel like moving: resting doesn’t use a
                rest day or touch your streak.
              </Text>
            )}
            {!done && streak && !snapshot.todayRecovery && (
              <Text style={[styles.hint, { marginTop: 8 }]}>
                {streak.restLeftThisWeek > 0
                  ? `Not today? Skipping uses 1 of your ${streak.restLeftThisWeek} rest day${streak.restLeftThisWeek === 1 ? '' : 's'} left this week — no streak lost.`
                  : 'No rest days left this week: skipping today costs a freeze or your streak.'}
              </Text>
            )}
            {!done && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.label}>Doing something different today?</Text>
                <View style={styles.chips}>
                  {KIND_CHOICES.map((c) => {
                    const on = goal.kind === c.kind;
                    return (
                      <Pressable
                        key={c.kind}
                        disabled={on || syncing}
                        onPress={() => refresh({ regenerateToday: true, todayKind: c.kind })}
                        style={[styles.chip, on && styles.chipOn]}
                      >
                        <Text style={[styles.chipText, on && { color: colors.text }]}>{c.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.hint}>
                  Time and heart rate goals count every sport, e.g. kayak or swimming.
                  {goal.kind === 'long_walk' || goal.kind === 'brisk_walk' || goal.kind === 'intervals'
                    ? settings.event
                      ? ' Switching moves today’s key session to your next free day.'
                      : ' Switching replaces today’s key session with the same effort in any sport (it doesn’t move to another day).'
                    : ''}
                </Text>
              </View>
            )}
            {snapshot.todayNotes.length > 0 && (
              <View style={{ marginTop: 12, gap: 2 }}>
                <Text style={styles.label}>Why this goal</Text>
                {snapshot.todayNotes.map((n) => (
                  <Text key={n} style={styles.muted}>
                    · {n}
                  </Text>
                ))}
              </View>
            )}
          </Card>
        )}
        <RateCard />
        <StrengthCard />
        {settings.coachEnabled && snapshot && <CoachNote today={snapshot.today} syncedAt={snapshot.syncedAt} />}
        {goal === undefined && !syncing && snapshot && (
          <Card>
            <Text style={styles.muted}>No goal yet. Pull down to sync.</Text>
          </Card>
        )}

        {sleepAccess === false && (
          <Card>
            <Text style={styles.h2}>😴 Smarter with your sleep</Text>
            <Text style={styles.muted}>
              Let Daily Spark read your sleep from Health Connect. After a short night or with a raised resting heart
              rate, your goal gets lighter; when you’re well rested, a little harder.
            </Text>
            <Button title="Allow sleep access" variant="secondary" onPress={allowSleep} />
          </Card>
        )}

        {/* Aim */}
        {snapshot?.aim && (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Text style={styles.label}>🎯 Aim: {snapshot.aim.km} km a day</Text>
              <Text style={styles.body}>{snapshot.aim.averageKm.toFixed(1)} km/day</Text>
            </View>
            <ProgressBar
              fraction={Math.min(1, snapshot.aim.averageKm / snapshot.aim.km)}
              done={snapshot.aim.averageKm >= snapshot.aim.km}
            />
            <Text style={styles.hint}>Your average over the last 14 days, counting every day.</Text>
            {snapshot.aim.suggestion && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.h2}>
                  🎉 You’re averaging {snapshot.aim.averageKm.toFixed(1)} km a day. Raise your aim to{' '}
                  {snapshot.aim.suggestion} km?
                </Text>
                <Button
                  title={`Raise to ${snapshot.aim.suggestion} km`}
                  onPress={async () => {
                    await updateSettings({ dailyTargetKm: snapshot.aim!.suggestion });
                    await refresh({ regenerateToday: true });
                  }}
                />
                <Button
                  title="Not now"
                  variant="secondary"
                  onPress={async () => {
                    await updateSettings({ aimSnoozedUntil: addDays(snapshot.today, 7) });
                    await refresh();
                  }}
                />
              </View>
            )}
          </Card>
        )}

        {/* This month, in the focus's score unit (heart minutes) */}
        {game && snapshot.progress.month.unit !== 'km' && (
          <Card>
            <Text style={styles.label}>
              {new Date(game.month + '-15').toLocaleDateString([], { month: 'long' })}
            </Text>
            <Text style={styles.body}>{progressLine(snapshot.progress.month)}</Text>
            <ProgressBar
              fraction={snapshot.progress.month.target ? Math.min(1, snapshot.progress.month.done / snapshot.progress.month.target) : 0}
              done={snapshot.progress.month.left === 0}
            />
            <Text style={styles.hint}>This week: {progressLine(snapshot.progress.week)}. The month adds up its weeks.</Text>
          </Card>
        )}
        {/* This month (walking km) */}
        {game && snapshot.progress.month.unit === 'km' && (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Text style={styles.label}>
                {new Date(game.month + '-15').toLocaleDateString([], { month: 'long' })} challenge
              </Text>
              <Text style={styles.body}>
                {Math.round(game.monthKm)} / {game.monthTarget} km
              </Text>
            </View>
            <ProgressBar fraction={Math.min(1, game.monthKm / game.monthTarget)} done={game.monthKm >= game.monthTarget} />
            <Text style={styles.hint}>Walking km this month (rides count 1/{settings.rideFactor}). Target: last month + 10%.</Text>
          </Card>
        )}

        {game && (
          <Pressable onPress={() => router.push('/achievements')}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.body}>
                  🏆 {Object.keys(game.achievements).length} of {ACHIEVEMENTS.length} achievements
                </Text>
                <Text style={styles.muted}>See all ›</Text>
              </View>
            </Card>
          </Pressable>
        )}

        {/* This week */}
        {snapshot && (
          <WeekCard
            summary={weekSummary(snapshot.streak.statuses, snapshot.today, settings.restDaysPerWeek, settings.startDate)}
            today={snapshot.today}
            km={snapshot.week}
          />
        )}

        {/* Today's activities */}
        {snapshot && snapshot.todayActivities.length > 0 && (
          <Card>
            <Text style={styles.label}>Today’s activities</Text>
            {snapshot.todayActivities
              .filter((a) => !a.synthetic)
              .map((a) => (
                <ActivityRow key={a.id} a={a} />
              ))}
            {snapshot.todayActivities
              .filter((a) => a.synthetic)
              .map((a) => (
                <Text key={a.id} style={[styles.muted, { paddingVertical: 6 }]}>
                  🚶 Other walking today (not a recorded workout): {formatKm(a.distanceM ?? 0)}
                </Text>
              ))}
          </Card>
        )}

        <Text style={[styles.muted, { textAlign: 'center' }]}>
          {snapshot ? `Synced ${new Date(snapshot.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
          {settings.dataSource === 'demo' ? ' · demo data' : ''}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const KIND_CHOICES: { kind: RegularKind; label: string }[] = [
  { kind: 'distance', label: '📏 Distance' },
  { kind: 'duration', label: '⏱️ Time' },
  { kind: 'hr_zone', label: '❤️ Heart rate' },
  { kind: 'heart_minutes', label: '🫀 Heart min' },
];

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function WeekCard({
  summary,
  today,
  km,
}: {
  summary: ReturnType<typeof weekSummary>;
  today: string;
  km: { doneKm: number; leftKm: number; volume: { km: number; light: string | null } };
}) {
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={styles.label}>This week</Text>
        <Text style={styles.body}>
          {summary.done}/{summary.planned} goals · {summary.restUsed} rest
        </Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
        {summary.days.map((d, i) => (
          <View key={d.date} style={{ alignItems: 'center', gap: 4 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: STATUS_COLOR[d.status],
                borderWidth: d.date === today ? 2 : 0,
                borderColor: colors.text,
              }}
            />
            <Text style={styles.muted}>{DAY_LETTERS[i]}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.hint, { marginTop: 8 }]}>
        {km.doneKm} of {km.volume.km} km this week · {km.leftKm} km left{km.volume.light ? ' · light week' : ''}
      </Text>
    </Card>
  );
}

function ActivityRow({ a }: { a: Activity }) {
  const time = new Date(a.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const parts = [formatMinutes(a.durationS), a.distanceM != null ? formatKm(a.distanceM) : null].filter(Boolean);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Text style={styles.body}>
        {a.sport === 'walk' ? '🚶' : a.sport === 'ride' ? '🚴' : '🏅'} {time}
        {a.label && a.sport === 'other' ? ` · ${a.label}` : ''}
      </Text>
      <Text style={styles.muted}>{parts.join(' · ')}</Text>
    </View>
  );
}

/** Today's morning check-in from the coach (if any), and the way into the chat. */
function CoachNote({ today, syncedAt }: { today: string; syncedAt: number }) {
  const db = useSQLiteContext();
  const [note, setNote] = useState<Extract<ChatMessage, { role: 'assistant' }> | null>(null);
  useEffect(() => {
    let live = true;
    loadChat(db)
      .then((all) => {
        const last = [...all].reverse().find((m) => m.role === 'assistant' && (m.checkin || m.congrats));
        if (live) setNote(last?.role === 'assistant' && toDateKey(last.at) === today ? last : null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [db, today, syncedAt]);
  if (!note) return <Button title="💬 Talk to the coach" variant="secondary" onPress={() => router.push('/coach')} />;
  const pending = note.proposals.filter((p) => p.status === 'pending').length;
  return (
    <Pressable onPress={() => router.push('/coach')}>
      <Card style={{ borderColor: colors.accent }}>
        <Text style={styles.label}>{note.congrats ? '🎉 From your coach' : '☀️ From your coach'}</Text>
        <Text style={styles.body}>{note.text}</Text>
        <Text style={[styles.hint, { color: colors.accent }]}>
          {pending ? `${pending} suggestion${pending > 1 ? 's' : ''} to look at · ` : ''}Open the chat ›
        </Text>
      </Card>
    </Pressable>
  );
}

/** For distance goals: what was walked and what was ridden (rides count 1/rideFactor). */
/** Each walk today with its speed while moving, so you can see why it counts or not. */
function BriskWalks({ activities, paceSPerKm }: { activities: Activity[]; paceSPerKm: number }) {
  const walks = activities.filter((a) => a.sport === 'walk' && !a.synthetic && (a.distanceM ?? 0) >= 200);
  if (!walks.length) return null;
  return (
    <Text style={styles.hint}>
      {walks
        .map((a) => {
          const pace = movingPace(a)!;
          const time = new Date(a.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return `${time}: ${formatKm(a.distanceM!)} at ${formatSpeed(pace)}${a.movingS == null ? '*' : ''} ${pace <= paceSPerKm ? '✓' : '(slower)'}`;
        })
        .join(' · ')}
      {'\n'}Speed while walking, pauses left out.
      {walks.some((a) => a.movingS == null) ? ' *Health Connect didn’t say when you paused: total time used.' : ''}
    </Text>
  );
}

function DistanceBreakdown({ activities, rideFactor }: { activities: Activity[]; rideFactor: number }) {
  const walkM = activities.filter((a) => a.sport === 'walk').reduce((t, a) => t + (a.distanceM ?? 0), 0);
  const rideM = activities.filter((a) => a.sport === 'ride').reduce((t, a) => t + (a.distanceM ?? 0), 0);
  const otherM = activities.reduce((t, a) => t + (a.sport === 'other' ? (a.equivalentM ?? 0) : 0), 0);
  if (rideM < 100 && otherM < 100) return null;
  return (
    <Text style={styles.hint}>
      {formatKm(walkM)} walked
      {rideM >= 100 ? ` + ${formatKm(rideM)} by bike (counts ÷${rideFactor} = ${formatKm(rideM / rideFactor)})` : ''}
      {otherM >= 100 ? ` + ${formatKm(otherM)} from dance and other workouts (their time at your walking pace)` : ''}
    </Text>
  );
}
