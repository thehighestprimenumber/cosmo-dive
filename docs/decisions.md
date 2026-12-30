# Decisions log

Product decisions made while the owner was away, so they can be reviewed and changed. Newest first.

## 2026-12-30: cardio target keeps growing past 150, gently, up to 300

The owner's typical week was already 238 heart minutes, and the plan said "you're at the WHO's 150: the plan holds there" (it held at 238, never growing). The WHO recommends 150–300 minutes of moderate activity a week, with additional benefits toward the upper end. Now: up to 150 at most +10% a week (as before); past 150, at most +5% a week (they asked to build up very gradually) toward 300, then it holds. Same rules for holding or easing off after a short week, light weeks and hard sessions. PLAN_VERSION 21.

## 2026-12-30: strength is the day's goal itself

The owner: strength should be the goal itself, not an extra on top of the day's cardio.
- New goal type `strength {focus, minutes}`; `meta.strength` keeps the same (the tick, the watch routine). Done by a tick or a strength workout of ~80% of its length; cardio doesn't complete it (the old "2× the walking goal" escape is gone for new days). Stored older days keep their walking + strength rule.
- Same schedule (twice a week, from Tuesday then Friday, 48 h apart, 30 min or 20 on light days), but never on a key session day (long walk, brisk walk/intervals, trek), a recovery day, a day a key session was swapped to, or when you picked a goal type for today (picking one is how you choose cardio instead; the strength moves on).
- Coherence: the cardio split counts strength days as non-cardio days (regular days = 7 − rest − key days − 2), and mid-week rebalancing treats the strength days still ahead like rest days, so the week's heart minutes (or km) land on the other days.
- PLAN_VERSION 20.

## 2026-12-30: watch zone guide (walking or riding, no GPS); today's guide first

- The owner asked why heart-zone training would need GPS (it doesn't: the intervals guide only uses the heart-rate sensor; the pace guide needs GPS for min/km) and to choose bike or on foot.
- **Zone guide** (`ZoneActivity`): on days whose goal is Zone N+ minutes or heart minutes (widget state `zoneGuide`, bpm floors from your max HR). Pick 🚶 a pie or 🚴 en bici (remembered); heart rate only. It counts like the phone (seconds at or above the zone floor; heart minutes ×2 from Zone 4) on top of what today already counts, and speaks: start (today's goal, what's left, the bpm, record a Caminata/Ciclismo in Samsung Health), entering the zone, a nudge after 30 s below it (from minute 2, at most once a minute: "caminá más rápido o buscá una subida" / "pedaleá más fuerte o poné un cambio más duro"), every 5 minutes, halfway, done. The sport only changes the wording and which workout to record.
- A "free zone" mode (Zone 2+ without a goal) was offered and dropped: the owner isn't interested for now.
- **Watch home**: the guides are ordered by today's goal (intervals, then the brisk walk's pace guide, then the zone guide), today's highlighted; the pace guide without a target shows as "📍 Pace guide (GPS)" at the bottom. The owner had an intervals day and the watch sent them to the pace guide; the intervals button only shows with today's data from the phone, so Diagnostics now shows the phone data's date and which guide today has.

## 2026-12-29: pace guide says what's on, each section, and logs itself; watch Diagnostics

The owner tried the pace guide and it never spoke. By design it only spoke when you fell behind the target (after 2 minutes), came back on pace, at each km and when the distance was done; with no GPS fix or no Spanish voice it stayed silent, so there was no telling why. They asked for a diagnostics tab, a build to test with, and to hear when each section of the plan starts and what today's goal is.

- **Start**: the guide speaks right away (or buzzes once if voice is off): today's goal in Spanish (built on the phone, `src/domain/spoken.ts` → widget state `spoken`) and the plan: "first 2 minutes to warm up, then X min/km until Y km; I'll tell you each part". Then "GPS listo" at the first usable fix, or "todavía no tengo señal de GPS" after 90 s without one.
- **Sections**: "Ahora a ritmo…" when the 2-minute warm-up ends (target pace and distance left), "Mitad del camino" at half the distance, and at the distance: done, stop the recording in Samsung Health, then cool down (walking slowly while it records would slow the walk's average and could stop it counting as brisk). The screen shows the current section. The intervals guide adds today's goal to its warm-up cue (its phases were already announced).
- Pace-guide cues queue instead of cutting each other off.
- **Log** (`PaceLog`, last 120 lines on the watch): start, voice status, GPS fixes, fuzzy readings and jumps skipped, every cue and whether it was spoken or vibrated, a summary at stop.
- **Watch → 🔧 Diagnostics**: voice status (engine, Spanish or not), engines, media volume, permissions, GPS on, today's target, live counts while running, the build number; buttons to test the voice and the vibration and to run a simulated walk through the guide's rules (lists the cues it would give and speaks the first); the log.

## 2026-12-29: cardio rules engine, one strategy per focus, one score unit per strategy

The owner asked to rewrite the rules engine around cardiovascular health, with daily, weekly and monthly goals that add up, using the strategy pattern, and with each strategy keeping score in its own unit ("km for walking / trekking, heart points for cardio"; only cardio for now, but leave room for more).

- **Strategy pattern** (`src/services/focus/`): `FocusStrategy { id, unit, planWeek, needsRecompute, dayGoal, previewKey, week }`. `walking` wraps the existing km engine unchanged; `cardio` is new. sync.ts picks one with `focusIdFor(settings)`: cardio when there's no dated event and "Any sport" is on, walking otherwise. Weeks planned before the cardio engine (no `plan.cardio`) fall back to walking until recomputed. Intervals, strength, the streak, swaps and moves stay shared.
- **Score units** (`src/domain/units.ts`): `UNITS` maps a unit id (`km`, `heart_min`) to emoji, names, an explanation and a formatter. Snapshot `progress.week` / `progress.month` are `{unit, target, done, left}`; the Week tab, Today's month card, the widget and the coach render them without knowing the focus. A new focus with a new unit adds one entry and one strategy.
- **Cardio currency: heart minutes** (WHO): Zone 2–3 minute = 1, Zone 4–5 = 2 (zones as % of max HR, Zone 2+ counts as decided earlier). A workout without heart rate counts half its duration (most of a moderate workout is in Zone 2+); yoga, stretching and the like count 0. Synthetic all-day distance counts 0 (not a workout).
- **Week**: starts at the median of your last 4 weeks with data (90 without), grows at most 10% when last week reached 85% of its target, holds above 60%, eases off 10% below. Destination 150 (WHO), then holds. Light week ×0.75 (period week if the cycle is known, else every 4th week). A 9–10 "how did it feel" holds the week. The coach's weekly factor applies.
- **Split**: long session 30% of the week, intensity 20%, regular days share the rest (days minus rest days minus key days). The monthly challenge is 25% over your usual longest session (and +10% over the last challenge at most), on top of the week, not taken from other days.
- **Day**: regular days are a share of what's left (target − done − key sessions left) over the days left minus rest days left, bounded 0.5–1.5× the planned share. Work day ×0.5, coach lighter-today factor, readiness factor, boss day ×1.25 (not on light weeks). The type rotates heart minutes → time → Zone 2+ → distance (no hr_zone without heart-rate data) unless you pick one; all are sized to the same heart minutes using your own HM-per-minute ratio (median of the last 28 days, default 0.8) and walking pace. Recovery day after ≥ max(60, 1.75× a regular day).
- **Key sessions**: long = time (sized from its heart minutes); intensity = Zone 3+ minutes (Zone 2 on light weeks), at most 25% over your usual, or the intervals when they're on. A swap gives that session's heart minutes in the type you picked.
- **Month** = sum of the days' weekly targets (each day 1/7 of its week's target; future weeks at this week's). `month_champion` uses heart minutes in the cardio focus.
- PLAN_VERSION 19 (today's goal is recomputed unless done; past goals stay).

## 2026-12-27: general health, any sport: key sessions aren't walks

The owner wants varied goals (time, intensity, bike or walk) instead of a walking plan.

| Topic | Decision | Why / how to change |
|---|---|---|
| Switch | Settings → "🩺 Any sport (general health)", **on by default**; applies only with no dated goal | `settings.anySport` |
| Long session | 🌿 Long cardio: a time goal, the long walk's km at your walking pace, any sport. No boss, no recovery-day swap | `keyAs: 'long'` in `generateGoal` |
| Second session | ⚡ Intensity: minutes in Zone 3+ (Zone 2+ on light weeks), 40% of the brisk walk's time, capped at a step over your usual Zone 3 time, so it builds slowly. With heart-health intervals on: the intervals, as before | `keyAs: 'intensity'`, `INTENSITY_SHARE` |
| Challenge | The monthly 🏆 challenge is any sport too (asked by the owner the same day): a time goal, the challenge walk's time at your pace, in one outing or a few, still 30 XP. "📅 Block it" blocks that time. The next challenge's growth turns that time back into walking km | `keyAs: 'challenge'`; `prevChallengeKm` for time goals |
| Regular days | Unchanged: they already rotate time, heart rate and distance (walk or ride) | `kindForDay` |
| Week's km | Still the yardstick behind the plan; a key session done in any sport counts its full km for the rest of the week | `creditDay` in `refresh` |
| Rules version | `PLAN_VERSION` 18 | Today's goal is remade unless done |

## 2026-12-25: the coach in general-health mode

| Topic | Decision | Why / how to change |
|---|---|---|
| Trigger | No dated goal (removed in the Week tab) = general-health focus; the coach gets `focus`, `heartIntervals` and `heartMinutesThisWeek` | `buildChatContext` |
| Tone | No mentions of trips from older messages or old plan notes; the long walk is endurance for health | Chat and weekly review system prompts |
| Heart-rate goals | Count minutes in the goal's zone **or higher** ("20 min in Zone 2+"), not only that zone: for health, Zone 3 counts at least as much. Past days are rechecked the same way, so some may turn complete, never the other way | `measure` hr_zone → `secondsAtOrAbove` |
| Swap a key session | With no dated goal, switching the long (or brisk) walk's day to another goal type **replaces** it: today's goal is the session's equivalent (its km; time at your walking pace; heart rate: 75% of that time in Zone 2+, no usual-time cap, no boss) and the session is done for the week (`swapped`), not moved. The week keeps its share; later days get credit for its km once done. With a dated goal it still moves on | `swapSession`, `swapFor` in `generateGoal`, `swapCredit` in `refresh`. The owner asked for a long ride and got 30 min, then the long walk came back next day |
| Swap keeps its type | The type you (or the coach) pick on a swap day sticks when today's goal is redone later (it was reverting to distance) | `pickedToday` also from `switchedFrom`, which is kept on redo |
| Other cardio | A long ride (or kayak, dance) in place of the long walk: yes without a "but", today_kind at full size, and skipping the long walk that week is fine | The owner asked to swap the long walk for a ride and got a trip argument |

## 2026-12-20: zones stay as % of max heart rate (not Karvonen)

| Topic | Decision | Why / how to change |
|---|---|---|
| Zones | Kept at 50/60/70/80/90% of max heart rate. With the owner's resting heart rate (59), standard Karvonen zones (same %, of the heart rate reserve) come out **higher** (Zone 2 from ~135 bpm instead of ~111 with max 185), which would make walking goals much harder, against the "very gradual" ask. Samsung Health also uses % of max, so the watch and the app agree | `ZONE_FLOORS` in `src/domain/zones.ts`. If ever switched: keep past days on the old zones (store the thresholds in the goal) so history doesn't change |
| Resting heart rate | Still used for readiness (lighter day when 5+ bpm over usual). A falling resting heart rate over months is the sign the intervals work | `readiness.ts` |
| What matters more | Getting max heart rate right (Settings): every zone comes from it | |
| Max check | Settings shows the highest heart rate held for 2 min in a workout (the lowest reading of the best 2-minute stretch, so sensor spikes don't count). The owner's watch showed 206 as monthly max: we don't set it blindly; Settings suggests a max from Samsung Health data (via Health Connect): held-for-2-min + 5, never above the highest single reading (206 was a single reading, not sustained), with a "Use N bpm" button that fills the field; Save applies it. Not applied automatically: zones change every goal | `sustainedPeak`, `suggestedMaxHr` in `zones.ts`, `snapshot.hrPeak` |

## 2026-12-20: heart-health intervals, very gradual

The owner prefers general cardiovascular health to training for one trip, and asked to build up very gradually.

| Topic | Decision | Why / how to change |
|---|---|---|
| Switch | Settings → "💓 Heart-health intervals", off by default. When on, the weekly ⚡ brisk walk becomes an intervals session; light weeks keep the brisk walk | `settings.heartIntervals`, goal loop in `refresh` |
| Session | 10 min easy, N reps with easy walking between, 5 min easy | `WARMUP_S`, `COOLDOWN_S` in `src/domain/intervals.ts` |
| Progression | 17 small steps: Zone 3 from 3×2′ up to 2×10′, then Zone 4 from 4×1′ up to 4×4′. One step up after **2 sessions done** at a step; a missed session neither counts nor goes back; one step back after 3 weeks without one | `LEVELS`, `SESSIONS_PER_LEVEL`, `nextLevel` |
| Done | 75% of the hard time at the zone or above (heart rate lags behind effort) | `DONE_SHARE` |
| Heart minutes | Week tab: WHO's 150 min a week, minutes in Zone 2–3 plus Zone 4–5 counted double, from workouts' heart rate | `heartMinutes`, `snapshot.week.heart` |
| Trip | General-health mode = remove the dated goal in the Week tab; the plan then follows the aim / recent weeks | No new mode needed |
| Watch | "💓 Intervalos" button when today is an intervals day: live heart rate (sensor permission), phase clock, Spanish voice at each phase, 10 s before each rep, and when off the zone (no cues in a rep's first minute, then at most every 40 s); vibrations without a voice. The walk itself is still recorded in Samsung Health: that's what the phone counts | `IntervalActivity`, `intervals` in the widget state |
| Coach | Knows about intervals and heart minutes, and that the owner wants it very gradual | System prompts |

## 2026-12-19: the challenge grows at most 10% over the last one you walked

The upcoming challenges showed ~11 km after an 8 km one: 25% over the median of the weekly longest walks, which a few long walks had pushed up.

| Topic | Decision | Why / how to change |
|---|---|---|
| Growth | A challenge is at most 1.1 × the distance of your best outing in the last challenge (8 km → 8.8), and never under the weekly long walk | `CHALLENGE_GROWTH`, `cappedLongKm(…, prevChallengeKm)`; `prevChallengeKm` in `refresh` |
| Estimates | The upcoming list uses the same rule | |

## 2026-12-19: a voice instead of vibrations on the watch

| Topic | Decision | Why / how to change |
|---|---|---|
| Pace guide | Spoken in Spanish: "Más rápido. Vas a X por kilómetro; la meta es Y", "Bien, volviste al ritmo", "¡Distancia cumplida!", and each km with the pace (voice only). Watch speaker or earbuds; music ducks (navigation-guidance audio) | `Voice.kt`, `PaceGuideService` |
| Strength | Each exercise and rest is announced; the end of a timer is the next announcement; "¡Listo! Rutina terminada" | `StrengthActivity` |
| Switch | "🔊 Voice: on/off" on the pace guide screen, on by default; applies to both | `Voice.enabled` |
| Fallback | Without a Spanish text-to-speech voice on the watch (or voice off): the vibrations as before | `Voice.say` returns false |

## 2026-12-19: watch screens sized for the round screen (Galaxy Watch5 Pro)

| Topic | Decision | Why / how to change |
|---|---|---|
| Layout | Content inset to the square that fits in the circle (14.6% each side on round screens), extra bottom space so the last line scrolls above the curve; sizes in dp, not pixels | `WatchUi.screen` in `wear/.../WatchUi.kt` |
| Text | Scales with the screen width (1.0 at 192 dp, up to 1.2×) | `WatchUi.scale` |
| Buttons | Full-width pills: orange for the main action, dark for the others; pace guide first | `WatchUi.pill` |
| Bezel | The rotating bezel / crown scrolls the screens | Focused ScrollView |
| Tile | On screens ≥ 210 dp: bigger title and detail, 10 dp week dots | `SparkTileService.layout` |

## 2026-12-14: see why a day is a work day, and say it isn't

The owner says the app keeps thinking there's a shift on days the (single) shift calendar is empty. The calendar query does filter to the picked calendar; the cause couldn't be found from here, so the app now shows it and lets the owner override it.

| Topic | Decision | Why / how to change |
|---|---|---|
| Why | Week tab, under each upcoming 💼 day: the events behind it (title and time; "from the day before" for an overnight shift). The coach sees them too | `busyDaysWhy` in `src/domain/shifts.ts`, `snapshot.busyWhy` |
| Override | "Not a work day" on that day (undo: "Undo"). Kept for 2 weeks | `settings.notWorkDays`, filtered in `refresh` |
| Stale calendars | A picked calendar no longer on the phone shows in Settings (in orange) so it can be switched off | Calendar ids can change when an account is re-added |

## 2026-12-13: the challenge is 25% over your usual longest walk

The challenge asked 12.9 km (30% of the week) when the last long walk was about 7; the owner did 8 and felt that was enough.

| Topic | Decision | Why / how to change |
|---|---|---|
| Size | 1.25 × your usual longest walk (the weekly long walk is 1.1×), never under 15% nor over 30% of the week. Without walk history: 30% as before | `CHALLENGE_STEP`, `cappedLongKm` in `src/domain/volume.ts` |
| The week | The km the challenge no longer asks for come off the week (like the weekly long walk), not onto other days | `weekSplit` |
| Today | PLAN_VERSION 17: today's challenge goal (not done) is remade at the new size | |

## 2026-12-13: do the challenge on any day of its week; all-day shifts on the right day

The owner asked the coach to do this month's 🏆 today (Sunday); it couldn't (the brisk walk was on today, and it only moved the challenge between weeks), and it thought Sunday was a work day.

| Topic | Decision | Why / how to change |
|---|---|---|
| Occupied days | A key session can go to a day another session is on: that one moves to the next free day (after it if possible), or is skipped this week. Coach (`move_session`) and Week tab ("Move" chips show ⇄) | `placeSession` in `src/domain/plan.ts` |
| Skipped sessions | Can come back: Week tab "Do it today/…", or the coach (it now sees them, `skipped: true`) | Never one whose day passed without being skipped |
| Challenge on another day | Move the long walk within the week: it stays the challenge | Prompt says so |
| All-day shifts | Android stores all-day events at UTC midnight; read in Argentina that's 21:00 the day before, so the day before was a work day. Now the UTC date is used | `busyDaysFrom` in `src/domain/shifts.ts` |

## 2026-12-11: undo a goal type picked by mistake, even once done

The owner switched a brisk walk day to "Distance" by mistake; the 3 km goal completed and the brisk walk moved on.

| Topic | Decision | Why / how to change |
|---|---|---|
| What undo does | The key session that left that day comes back to it (pinned), the day's stored goal is deleted and remade from the plan, and the day is checked again with what you did. It's the one exception to "stored goals are never rewritten": only on your tap. If the remade goal isn't met, the day is incomplete and the session slides on as usual | `restoreDay` in `refresh`, `switchedAway` / `restoreSession` in `src/domain/plan.ts` |
| Where | Week tab, on that day: "You switched this day's goal… ↩️ Undo" (with a confirmation). Coach: new proposal `restore_day` | Last 7 days only (`RESTORE_DAYS`) |
| Which session | Recorded from now on (`meta.switchedFrom`). For days switched earlier: the session planned that day; the coach (and the undo) can also guess the one that had slid onto it | |
| Not undoable | Putting the day back can't itself be undone | |

## 2026-12-11: brisk walks use the time walking, not the time with pauses

An 8.29 km walk at 5.0 km/h (Samsung: 1:37:53 walking, 2:09:42 total) didn't count for a 4.6 km/h brisk walk: the app divided by the session's start-to-end time (3.8 km/h).

| Topic | Decision | Why / how to change |
|---|---|---|
| Moving time | Pause segments, or the session's distance records (stretches under 1.8 km/h are stops), whichever is shorter; never under 30% of the total. Unknown → total time, as before | `movingSeconds` in `src/domain/moving.ts`, read in `healthConnect.ts` |
| Several apps' records (fixed the same day) | Health Connect gave 265 distance records for one walk, only 1 from Samsung Health, overlapping (watch, phone…): adding them up hid the 32-min stop. Now: the app with the most records, overlaps merged, gaps are stops; ignored if it would make the walk faster than 8 km/h (records covering only part of it) | `movingSeconds`; Diagnostics → "Brisk walk check" shows records by app |
| Split walks | If a whole outing (parts up to 30 min apart) is fast enough, all of it counts, parts under 1 km included | `briskMeters` in `src/domain/progress.ts` |
| Showing it | On a brisk walk day, Today lists each walk with its speed while walking and ✓/(slower); * when Health Connect didn't say when you paused | `BriskWalks` |
| Past days | Rechecked on the next sync (last 35 days) | `RECHECK_DAYS` |

## 2026-12-10: a map for every walking distance, and the brisk walk's time

| Topic | Decision | Why / how to change |
|---|---|---|
| Map | "🗺️ Plan the route on a map" (Today) and "🗺️ Map" (Week) for distance goals, long and brisk walks, today and later days. For today's distance goal the map uses what's left (at least 0.5 km), since walks add up | `walkMeters` in `src/domain/format.ts` |
| Brisk walk time | Shown in its title and in the Week tab: km × target pace, rounded up to 5 min ("~35 min") | `briskSeconds` |

## 2026-12-08: the coach can undo today's cut, and says when a proposal was turned down

The coach said "acá va la propuesta" three times but nothing arrived: it proposed today's goal at full size (undoing its earlier 30% cut), the rules saw "same type, not lighter" and dropped it silently.

| Topic | Decision | Why / how to change |
|---|---|---|
| Back to full size | `today_kind` with factor 1 is valid when the coach cut today earlier: "Today's goal: back to full size". Proposing the size today already has is turned down | `checkChatAction`, `todayFactor` in the check context |
| Turned-down proposals | Shown under the coach's message ("⚠️ the coach proposed …, but the app can't do it: why") and read back to the coach, so it explains instead of promising again | `dropped` on the message, `historyText` |
| Promised but not attached | Answers without proposals read back as "[No proposal attached]"; the prompt says to only say it's attached when it is | `historyText`, SYSTEM prompt |

## 2026-12-05: see the challenges ahead and block them in your calendar

The owner needs to block several hours for each challenge walk, so the next ones are shown well in advance.

| Topic | Decision | Why / how to change |
|---|---|---|
| What's shown | Week tab card "🏆 Upcoming challenges": the next 3 (about 3 months), with day, km and walking time (rounded up to 15 min) | `upcomingChallenges` in `src/domain/challenge.ts` |
| Confirmed vs estimate | This and next week's plan give the real day and km. Later ones: your usual long-walk day (this week's plan, else Saturday) and 30% of this week's km, marked "estimate: confirmed the Sunday before" | Plans only exist a week ahead |
| Block it | "📅 Block it" opens the phone's event form prefilled (your usual walk time, else 09:00; walking time + 30 min for breaks) in a calendar that isn't a shift calendar. You confirm in the form | `addEventWithForm` in `src/services/calendar.ts`. A moved challenge doesn't move the event: change it by hand |

## 2026-12-05: move the monthly challenge

The coach couldn't move today's challenge to next week: it had no action for it (the challenge week was only computed).

| Topic | Decision | Why / how to change |
|---|---|---|
| Moves | Stored per month (`challengeMoves`: month → the Monday of the new week). The old week gets the weekly-size long walk; the new one the challenge (even if it's in the next month) | `challengeWeekOf` / `isChallengeWeek` / `upcomingChallenge` in `src/domain/volume.ts` |
| Coach | New chat proposal `move_challenge`: this week up to 6 weeks ahead, never a period week, not once the challenge is done. Undo puts it back | `checkChatAction` |
| Week tab | "🏆 Move the challenge to next week" on the challenge week (skips a period week); "You moved this month's challenge · Undo" | |

## 2026-12-05: a lighter week: long walk, dance classes, work days

The owner found the weekly km too high once the long walk shrank (its km had moved to the other days); part of her workouts are dance classes, which added no km; and in weeks with double shifts she can hardly leave home.

| Topic | Decision | Why / how to change |
|---|---|---|
| Long walk | What the weekly long walk no longer asks comes off the week instead of onto the other days. The challenge week keeps the full share | `weekSplit().km`. Replaces the 2026-12-05 "the week's total doesn't change" |
| Dance & co. | Workouts without distance that move you (dancing, kayak, swimming, "other workout"…) count their time as walking km at your pace: for distance goals, the week's km and the month's km. Strength, HIIT, pilates, yoga, stretching and breathing don't (strength has its own part) | `withMovementKm` in `src/domain/progress.ts`. Your recent weeks include them too, so the plan's level reflects all your movement |
| Work days | A work day from your calendar asks for half a regular day (was 70%), and the other half comes off the week instead of being made up on other days | `WORK_DAY`, `weekTargetKm` in `sync.ts`. Needs your shift calendars picked in Settings → Work shifts |
| Week tab | Shows what the week really asks, with a line explaining why it's under the plan's level | |
| Today | `PLAN_VERSION` 16 | |

## 2026-12-05: weekly long walk from your habits; the big one is a monthly challenge

The owner found a 12 km long walk every week far too much (30% of a ~40 km week). She suggested a challenge once a month, clearly marked.

| Topic | Decision | Why / how to change |
|---|---|---|
| Weekly long walk | 10% over your usual longest walk (median of each of the last 6 weeks' longest outing, 2+ weeks needed), never over 30% nor under 15% of the week. The km it doesn't take go to the other days (the week's total doesn't change) | `LONG_STEP`, `LONG_MIN_SHARE`, `usualLongKm` in `src/domain/volume.ts`. It grows as your long walks do |
| Monthly challenge | One week a month (weeks count for the month of their Sunday): never your period week; with your cycle known, the week with the most high-energy days (follicular phase: the day after your period until the estimated ovulation, cycle length − 14); without cycle data, the month's last week. The owner asked for it to avoid her period and fall on her best week. The long walk gets the full 30% share, marked 🏆 ("Monthly challenge" on Today, "🏆 Monthly challenge walk" in Week, 🏆 in Calendar), worth 30 XP like a boss day | `isChallengeWeek`. None on light, pre-event, event or back-to-back weeks (those keep their own long walks) |
| Trek | Back-to-back, pre-event and event weeks are unchanged: they're the real preparation | |
| Today | `PLAN_VERSION` 15: a long walk not done yet is redone with the new size | |
| Week tab | Says which week has this month's challenge ("your high-energy week" when placed by the cycle) | `challengeWeekOf`, `isHighEnergyDay` |

## 2026-12-02: Zone 2 goals follow your real Zone 2 time

The owner got "40 min in Zone 2", far more than she usually does. Heart-rate goals came only from the day's km share (its walking time × 50%, or 70% in the aerobic phase for the trek), whatever time she really spends in the zone.

| Topic | Decision | Why / how to change |
|---|---|---|
| Cap | A heart-rate goal is at most 25% above your usual time in that zone (median of days with some), never under 15 min; 20 min until 3 such days are known. As you do more, it grows | `ZONE_STEP`, `ZONE_MIN_S`, `ZONE_START_S`, `usualZoneSeconds` in `src/domain/generator.ts` |
| Today | `PLAN_VERSION` 14: today's goal is redone if not done yet | |

## 2026-11-29: long walk on a map

| Topic | Decision | Why / how to change |
|---|---|---|
| What it shows | Three circles around your start: dotted blue at the whole distance (one way: walk to a café and come back by public transport, the owner's favourite), orange at half the distance (out and back: turn around there), dashed green at a quarter (where a loop of that length usually reaches). Straight-line, so real routes are a bit longer: plan inside | `routeCircles` in `src/domain/routeMap.ts` |
| Cafés | Tried (OpenStreetMap places along the blue circle, with a Google Maps link each) and removed: on the phone the requests never loaded, and the owner said the circles are enough | |
| Start | Tap the map, or "📍 My location" (expo-location, asks for location the first time; last known position if under 2 min old, else a fresh one); remembered (`routeCenter`). First time: your weather place, else Buenos Aires | The owner couldn't put the start where she was. Needs a new APK |
| Map | Leaflet in a WebView (`react-native-webview` 14.0.1, SDK 58's version) with OpenStreetMap tiles, falling back to OpenTopoMap after 3 failed tiles: no API key (CARTO's tiles, the first choice, answered "API key required" on the phone). Needs a new APK | |
| Where | Today's goal card on a long-walk day ("🗺️ Plan the route on a map"), and "🗺️ Map" next to upcoming long walks in Week. "Open here in Maps" opens your maps app at the start | |

## 2026-11-28: strength shows in the calendar

A Friday with 2 h 22 of exercise showed as a rest day with no reason given: it was a strength day without the strength. The calendar's day card now shows the strength part (done / not done) and lets you mark it done on a past day (that day and the streak are redone).

Asked by the owner: **a strength day with 2× the walking goal or more counts without the strength**; the strength isn't counted as done, so it stays on for the next days (`BIG_DAY` in `src/domain/strength.ts`). Applies to past days too (they're recomputed), Friday's 2 h 22 for 41 min included.

## 2026-11-26: calendar permission

| Topic | Decision | Why / how to change |
|---|---|---|
| Write permission | `WRITE_CALENDAR` is no longer blocked in `app.json` | expo-calendar on Android asks for read and write together and checks both before listing calendars or events; with write blocked, "Read my calendar" was denied with no prompt. The app still never writes to the calendar |
| Denied | After a denied request, Settings shows how to allow it and a button to the app's Android settings | |

## 2026-11-25: strength is part of the goal, twice a week

The owner wants strength in the goal 2 days a week, with another app building the routine: the plan only says minutes and type.

| Topic | Decision | Why / how to change |
|---|---|---|
| Which days | The first from Tuesday, the second from Friday; never the day after one (48 h), on a long-walk/back-to-back/trek day, or a recovery day. Brisk-walk days are allowed. Not done on its day, it stays on the next days | Flexible like rest days. `strengthFor` in `src/domain/strength.ts` (`EARLIEST_DAY`) |
| How much | 30 min; 20 on light weeks, low readiness, or a day eased by the coach | `STRENGTH_MINUTES(_LIGHT)` |
| What | Lower body → upper body → full body, rotating across weeks (all three get done; trekking needs legs most, and full body covers them again) | `ROTATION` |
| Part of the goal | A day with strength is complete only with both the walking goal and the strength part; otherwise it's a day without the goal (uses a rest day). Stored in the goal (`meta.strength`), so past days never change. `PLAN_VERSION` 13: today's goal is redone if not done yet | `progressFor` in `sync.ts` |
| Done | Ticked on Today, finished on the watch's guided routine, or a strength workout (strength training, weightlifting, calisthenics, HIIT, pilates, boot camp, exercise class) in Health Connect of 80%+ of the minutes. A 15+ min one on any other day counts for the week | So the routine app only has to write to Health Connect |
| Off switch | Settings → "Strength in the goal" (then it's optional again, 2 a week, XP only). Off means no day asks for it, including past days made while it was on (they're recomputed) | `strengthInGoal`. Fixed 2026-12-02: turning it off only changed new days |
| Coach | Knows today's strength part; if you can't do it, "rest today" frees the day | |

## 2026-11-25: the coach congratulates

| Topic | Decision | Why / how to change |
|---|---|---|
| Goal done | When today's goal completes, the coach writes 1–2 specific sentences (numbers, streak), once a day. Saved in the chat ("🎉 Goal complete"), shown on Today, and in the background it's the notification (the plain "Goal complete!" one if the coach is off or fails) | `runCongrats` in `src/services/coachChat.ts`, called from `afterSync` |
| Morning | Yesterday's goal done at ≥120% is a check-in reason: the morning message congratulates | `BEAT_BY` in `src/domain/checkin.ts` |

## 2026-11-23: move minutes from Google Fit (via Health Connect)

Samsung Health has write permission but writes nothing to Health Connect on the owner's phone; Google Fit writes exercise, distance and **activity intensity** (moderate/vigorous minutes, its "move minutes").

| Topic | Decision | Why / how to change |
|---|---|---|
| Source | Health Connect's activity-intensity records, from any app (Google Fit here). Not the Google Fit API directly: it's being shut down, and Fit already shares through Health Connect | |
| Native | New local Expo module `modules/health-extra` (react-native-health-connect doesn't know this record type). It reads the type by reflection, so it builds with any Health Connect client and reports "unsupported" if the installed one lacks it; depends on the latest `connect-client` | |
| Permission | `READ_ACTIVITY_INTENSITY` declared in the manifest; Settings → Move minutes → "Allow move minutes" shows Health Connect's prompt | |
| How it counts | Moderate and vigorous intervals outside recorded workouts, overlaps once; per day the larger of move minutes and raised-heart-rate minutes counts for time goals | `intensitySeconds` / `combineActive` |
| Diagnostics | "Move minutes today" line in 🐞 | |

## 2026-11-23: the coach records your period; coach-adjusted days are easy

| Topic | Decision | Why / how to change |
|---|---|---|
| Period | New chat proposal "Period started today / Mon: light week": records the start like the Week tab button, so the week becomes the light one (25% less, zone 2, no pace push). Undo removes it | The owner told the coach about her period; it could only cut 10% and pointed to Settings |
| Easy day | Any goal change the coach makes for today is an easy day: heart-rate goals in zone 2, no boss | It suggested "chatting pace" and the goal came out as 51 min in zone 3 (odd weeks use zone 3) |

## 2026-11-23: short and easy when you ask for it

The owner asked the coach for "a short, slow walk" on a work day and got "Move for 1 h 56 min".

| Topic | Decision | Why / how to change |
|---|---|---|
| Walking pace | Kept within 9–14 min/km | Recorded walks (Google Fit here) include stops: 2 h 30 for 7.7 km gave 18:40 min/km, so 6.2 km became almost 2 hours. `walkingPace` in `src/domain/aim.ts` |
| Lighter today | The coach's "today's goal" proposal can also make today lighter: today's share × 0.3–1 ("Today's goal: Time, 60% lighter"), with or without another type. Stored as `settings.coachToday`; undo brings the plan's goal back | Before, it could only switch the type, keeping the full share |
| Picked type | A goal type you picked for today survives today's goal being redone (new rules, sleep, coach) | |
| Rules version | `PLAN_VERSION` 12 | |

## 2026-11-23: the plan catches up with what you actually walk

The owner: "goals are very low, 2+ km is too little". This week was planned at 15.3 km after a 23.2 km week: the plan started from a 14.7 km "typical week" and grew only ~4% a week (just enough to reach the trek in June), never looking at what was actually walked.

| Topic | Decision | Why / how to change |
|---|---|---|
| Catch-up | Each week's base is at least the average of the last 2 weeks with data (never above the destination), then the usual growth applies | Safe by definition: you already walked it. `planVolume` / `recentWeeksKm` in `src/domain/volume.ts` |
| Doing less | Unchanged: holding or easing off still follows last week vs. its plan | |
| Rules version | `PLAN_VERSION` 11: this week's km are recomputed and today's goal is redone unless done | |

## 2026-11-22: active minutes from all-day heart rate

The owner asked for Samsung's "move minutes". Health Connect doesn't share Samsung's raised-HR or active time (its newer activity-intensity type isn't in our library, and it's unclear whether Samsung writes it).

| Topic | Decision | Why / how to change |
|---|---|---|
| What counts | Time with the heart rate at zone 2 or more (60% of max HR; 111 bpm at 185) **outside recorded workouts**, from the watch's all-day readings. Two raised readings up to 6 minutes apart are joined; further apart, not | Close to Samsung's "raised HR activity time"; works for any activity. `raisedSeconds` in `src/domain/activeTime.ts` |
| Where it counts | Time goals (with recorded workouts, which count with their own duration). It replaces the distance-based estimate on days with heart-rate readings; days without readings keep the estimate | |
| How far back | The last 14 days on each sync (older days keep the estimate) | All-day heart rate is a lot of data |
| Check | Diagnostics (🐞): today's active minutes, the threshold, the number of readings and how often the watch reads | Compare with Samsung for a few days; tune the threshold or the 6-minute gap if needed |
| Next if needed | Steps per minute (≥100/min) needs a new Health Connect permission, so an APK | |

## 2026-11-22: over-the-air updates (EAS Update)

| Topic | Decision | Why / how to change |
|---|---|---|
| What | expo-updates: changes that don't touch native code reach the phone as an update (no APK). The app checks at start (a quick one applies right away) and when it comes back to the foreground ("🆕 Restart to update" on Today) | `src/services/updates.ts` |
| When an APK is still needed | Native changes: the Expo fingerprint of the Android app differs from the last published APK's (stored in the release notes), or `wear/` changed. Otherwise no APK is built at all | `plan` job in the workflow |
| Compatibility | `runtimeVersion` policy "fingerprint": an update only reaches an APK with the same native code | An incompatible update can't crash an older APK |
| CI | `update` job on every push: typecheck, lint, tests, then `eas update --branch production` (channel `production`). Needs the `EXPO_TOKEN` secret; without it the job does nothing | |
| Account | The owner's free expo.dev account; the token lives only in GitHub secrets | |
| Version code | Still set by CI per build; it doesn't change the fingerprint (checked) | |
| Diagnostics | Shows the running update id, date, channel and runtime | |

## 2026-11-22: faster builds

Measured on build 40: phone Gradle build 13 min (both CPU types in one job), emulator check 3.7 min, watch 1.7 min, the rest ~1 min; ~20 min in all.

| Topic | Decision | Why / how to change |
|---|---|---|
| Gradle cache | `setup-gradle` with `cache-read-only: false` and `--build-cache` | By default only the default branch (`main`) writes the cache, so every build on this branch started cold |
| Parallel | Phone APK split into two parallel jobs (arm64 for phones, x86_64 for the emulator check); the watch app in its own parallel job | Each job compiles native code for one CPU type only |
| Docs only | Pushes that only change `docs/` or `.md` files don't build | |
| Publish | After the phone APK passes the emulator check; the watch APK is added if its job worked | |
| Not done | Over-the-air updates (expo-updates / EAS Update): JS-only changes would reach the phone in a couple of minutes without installing an APK. Needs an expo.dev account and a token in GitHub secrets | Owner's call |

## 2026-11-22: guided strength session on the phone too

| Topic | Decision | Why / how to change |
|---|---|---|
| Start | Today → Strength & mobility → "▶ Start guided session" (the old button becomes "Already did it: mark done") | `src/app/strength.tsx` |
| Flow | Same as the watch: one exercise per screen with set and side, reps ("✓ Listo") or a countdown for holds ("▶ Empezar"), 30 s rests that count down and move on by themselves, "Saltar ejercicio". Vibrates at the end of each timer; the screen stays on | `sessionSteps` in `src/domain/strengthSession.ts` |
| Help on screen | The main safety cue always; "Cómo se hace" opens the steps, the rest of the cues, the easier version and the video search | |
| Finish | Ticks today off (+5 XP) | |

## 2026-11-22: unrecorded walking counts for time goals; duplicate sessions count once

From the owner's screenshots (22 Nov): Samsung showed 2.04 km and 15 active minutes, Daily Spark's 20-minute recovery goal showed 0 min; the week showed 22.6 km but today's goal note said "41.2 done so far".

| Topic | Decision | Why / how to change |
|---|---|---|
| Time goals | The day's distance outside recorded workouts now also counts as time, at your walking pace (≈12 min/km until known) | Weekly km (and so time goals) already include that distance; the time should count too. `withAllDayWalking` |
| Duplicates | Sessions of the same sport that overlap for more than half of the shorter one count once (the one with more distance) | Most likely cause of 41.2 km: Samsung's parts of a walk and the merged walk present at the same time while it re-syncs. `withoutOverlaps` |
| Your pace | Ignores that estimated time (and habits ignore it too) | Otherwise the estimate would feed itself |
| Wording | "5.8× a regular day of your plan (2.6 km)" instead of "a usual day" | It's the plan's share for a regular day, not your history |
| Stored notes | Today's "Why this goal" note keeps the 41.2 km it was made with (goals are never rewritten); the numbers on the cards are recomputed every sync | |

## 2026-11-22: guided strength session on the watch

| Topic | Decision | Why / how to change |
|---|---|---|
| Flow | Watch app → "🦵 Fuerza guiada": one exercise at a time with sets and sides (derecha / izquierda), the main safety cue and the easier version on screen. Reps: tap "✓ Listo". Holds (balance, plank, stretches): a countdown. 30 s rest after each set, with a countdown that moves on by itself. A buzz at the end of every timer; "Saltar ejercicio" skips the rest of one | `StrengthActivity`, `StrengthPlan` in `wear/` |
| Content | The same routine as the phone (sent with the Tile data), in Spanish | `watchRoutine()` |
| Marked done | Finishing marks it done for today on the phone (+5 XP) at its next sync: the watch keeps the days in the Data Layer (`/strength-done`), the phone reads them before each sync. A day you untick on the phone isn't ticked again | `importWatchStrength` |
| Health Connect | Not written yet (step 3 of the plan) | Next, if wanted |

## 2026-11-22: how to do each strength exercise

| Topic | Decision | Why / how to change |
|---|---|---|
| Content | Each exercise (tap it on the Strength & mobility card): what it's for, steps, "Cuidado" cues, an easier version to start, and "▶ Ver cómo se hace" | The owner doesn't know some exercises and wants to avoid injury. `STRENGTH_ROUTINE` in `src/domain/strength.ts` |
| Language | Spanish for the instructions (the rest of the app stays English) | Technique cues are about safety |
| Videos | A YouTube search for the exercise, not a fixed video | Fixed links break or can't be checked from here; a search always works and lets the owner pick a teacher (ideally a physio or certified trainer) |
| Easier versions | Sit-to-stand on a chair, low step with the rail, lunges holding a wall, calf raises on flat ground, balance with a finger on the wall, side plank on the knees | Start safe, progress later |
| Safety | Stop with sharp, joint or next-day pain; see a physio with a previous injury; the coach can explain technique | |
| Illustrations | Not drawn: a wrong drawing teaches wrong form | Videos instead |

## 2026-11-22: pace guide on the watch

| Topic | Decision | Why / how to change |
|---|---|---|
| What | Watch app → "⚡ Pace guide": your pace over the last minute against today's brisk-walk target (sent by the phone with the Tile data), distance and time; works with the screen off | `PaceActivity`, `PaceGuideService`, `PaceCoach` in `wear/` |
| Cues | Two long buzzes: slower than the target by more than 5%. One short: back on pace after a nudge. Three short: target distance done. No cues in the first 2 minutes, at most one every 45 s | Over the last minute, so a red light doesn't trigger it. Faster than the target is fine (the goal is "or faster") |
| GPS | The watch's own GPS (fixes worse than 25 m and jumps faster than ~25 km/h are ignored). Needs location permission on the watch | |
| Recording | It does **not** record a workout: record the walk with Samsung Health as usual, so it reaches Health Connect and counts for the goal. The guide runs alongside | Health Services workouts from our app wouldn't reach Samsung Health, so the walk wouldn't count |
| No brisk walk today | The guide still shows your pace, without cues | |

## 2026-11-22: watch complication

| Topic | Decision | Why / how to change |
|---|---|---|
| Types | Ranged value (progress ring 0–100% with "62%" or "✓" and 🔥streak), short text ("62%" / "✓" with 🔥streak), long text (goal · progress, streak) | The common slots on Galaxy Watch faces. `SparkComplicationService.kt` |
| Data | The same state the Tile uses (sent by the phone after every sync); refreshed when it arrives, and every 30 minutes by the system. From another day: shows "—" / "New day: sync on the phone" instead of old numbers | |
| Tap | Opens the watch app's detail screen | |
| Live pace | Not in a complication: it can't follow a walk in real time. That's the pace guide (next) | |

## 2026-11-22: coach request fixes and debug info

| Topic | Decision | Why / how to change |
|---|---|---|
| 400 from the API | The answer schemas used `type: ["string","null"]` for optional fields; now `anyOf`. If a request is still rejected with a 400, it's retried once without schema enforcement or fallback, with the schema in the instructions, and the JSON is read leniently | First real chat message failed with a 400. `askClaude` in `src/services/coach.ts` |
| Errors | The error bubble shows the API's own message, and has "↻ Try again" | |
| Debug | Tap the Coach title (🐞), or Settings → Diagnostics: build, model, key saved (last 4 chars), coach switches, and the last 30 requests with purpose, strict/lenient, status, time, model, stop reason, tokens, error and request id. Selectable text | `src/ui/CoachDebug.tsx` |

## 2026-11-22: backup without remembering anything

The owner will forget manual backups.

| Topic | Decision | Why / how to change |
|---|---|---|
| Main backup | **Android Auto Backup** to the owner's Google account: automatic, about daily (charging, Wi-Fi), restored when the app is installed again on any phone with the same account (also for installed APKs) | No sign-in or server needed |
| Bug fixed | expo-secure-store's backup rules list only shared preferences, which silently left the SQLite history **out** of the backup since the coach was added. Our own rules (`plugins/withBackupRules.js`) include `files/SQLite/` and keep the key store excluded | Keys can't be restored on another phone anyway |
| Not included | The Claude API key (encrypted on the device); added again after a restore | |
| Folder copy | Stays as an optional extra (weekly, last 8) | |
| Check | Samsung: Settings → Accounts and backup → Back up data (Google Drive) must be on | |

## 2026-11-22: automatic weekly backup

| Topic | Decision | Why / how to change |
|---|---|---|
| Where | A folder you pick once with Android's folder picker (Settings → Backup → Automatic weekly backup) | Writing straight to Google Drive would need a Google sign-in and a Google Cloud app; Android's picker doesn't offer Drive folders. A phone folder you copy or sync to Drive is the honest option |
| When | Once a week, after a sync (background or app); after a failure, tries again the next day. "Back up now" any time | `backupDue` / `runAutoBackup` in `src/services/autoBackup.ts` |
| What | The same JSON as "Export history" (goals, how it felt, strength sessions, preferences); the newest 8 files are kept | Import works with any of them |
| Status | Settings shows the folder, the last backup, or the last error | |

## 2026-11-22: weather

| Topic | Decision | Why / how to change |
|---|---|---|
| Source | Open-Meteo (free, no account or key). You set your town in Settings → Weather (search by name); only its coordinates (rounded to ~1 km) are sent. Forecast cached 3 hours | No location permission needed. `src/services/weather.ts` |
| Bad weather | 70%+ chance of rain with 2+ mm, 33 °C or more, or 50+ km/h wind | `weatherIssue` |
| Suggestion | A long or brisk walk on a bad-weather day (from today, within the 10-day forecast): move it to the nearest free day of the same week with fine weather, not a work day, 2+ days from the other sessions if possible. "Move to …" or "Not now" (remembered). Back-to-back weeks and trek days are left alone | It's a suggestion, not automatic: forecasts change. `weatherSuggestions` |
| Week tab | A weather emoji next to each forecast day | |
| Coach | Sees the next 8 days' forecast | |

## 2026-11-22: work shifts from the phone's calendar

| Topic | Decision | Why / how to change |
|---|---|---|
| Source | The calendars you pick in Settings → Work shifts (read-only; write permission blocked in `app.json`) | expo-calendar. `src/services/calendar.ts` |
| Work day | 6+ hours of events that day in those calendars (an overnight shift counts its hours on each day), or an all-day event | `busyDaysFrom` in `src/domain/shifts.ts` |
| Key sessions | New plans avoid work days. Sessions already planned on a day that becomes a work day move to a free non-work day of the same week: 2+ days from the other sessions if possible, else the nearest. Sessions you moved yourself (or the coach did, with your OK) are pinned and stay. No better day: it stays | `planWeek`, `avoidBusyDays` |
| Regular goals | 30% lighter on a work day; the rest of the week rebalances | `WORK_DAY` in `sync.ts` |
| Week tab | 💼 next to work days; "Moved from Sat (work day)" | |
| Coach | Sees upcoming work days (chat, check-in, Sunday review) | |

## 2026-11-22: how it felt (1–10) and strength & mobility

| Topic | Decision | Why / how to change |
|---|---|---|
| When it asks | On Today, after a key session (long walk, brisk walk, back-to-back day, trek day) is done, today or yesterday: one tap, 1–10. Only key sessions, so it doesn't nag every day | `sessionToRate` in `src/domain/effort.ts` |
| What 9–10 changes | Next week's km **hold** instead of growing ("A key walk last week felt 9/10: holding steady"); the next brisk walk keeps the same pace. The morning check-in fires the day after a 9–10 | `planVolume`, `generateKeySession`, `checkinReasons`. Rules version 10 |
| The coach | Sees each day's rating and the strength sessions this week | |
| Strength & mobility | 10 minutes, any 2 days a week, ticked off on Today (the watch can't see it). Routine for trail legs: squats, step-ups, reverse lunges, calf raises, single-leg balance, side plank, stretches. +5 XP each; never affects the streak or goals. The card hides once 2 are done that week | `src/domain/strength.ts` |
| Storage | New tables `feelings` and `extras` (DB v6), included in the history export/import | |
| Watch | Rating from the watch: later, with the next watch update | |

## 2026-11-22: smaller APK

| Topic | Decision | Why / how to change |
|---|---|---|
| One APK per CPU type | ABI splits (config plugin `plugins/withAbiSplits.js`): the release has an arm64 APK for phones; an x86_64 APK is built only for the emulator smoke test and isn't published | The universal APK carried both sets of native libraries (66 MB) |
| Not done | R8 minification stays off | It stripped WorkManager's database class and crashed the app at launch |

## 2026-11-22: AI coach, step 3: morning check-in

| Topic | Decision | Why / how to change |
|---|---|---|
| When | Once a day, from your morning reminder until noon, **only if something stands out**: today is a recovery day; readiness is low; the last 2 days went without the goal (a rested recovery day doesn't count); from Thursday, under 60% of where the week should be; no rest days left with a 3+ day streak; or you wrote to the coach in the last 36 hours. Ordinary days: no request at all. Not when today's goal is already done | `checkinReasons` / `checkinDue` in `src/domain/checkin.ts` |
| Worth sending | The coach can still decide there's nothing useful to say (`worth_sending: false`): then nothing is sent | Keeps it from becoming noise |
| What you get | A notification ("☀️ A note from your coach" / "…has a suggestion for today") and a card on Today; the note is saved in the chat with Apply buttons, same changes and rules as the chat | `runDailyCheckin` in `src/services/coachChat.ts` |
| Background vs app | Runs in the background sync, or when you open the app in that window (without holding up the sync) | `afterSync` |
| Switch | Settings → AI coach → Morning check-in (on by default; needs the coach on and a key) | |
| Cost | Only on days with a reason: a few cents a month | |

## 2026-11-22: CI builds only the last of quick pushes

The owner asked: when builds are less than 5 minutes apart, cancel all but the last.

| Topic | Decision | Why / how to change |
|---|---|---|
| Rule | Each run first cancels this branch's unfinished runs that started less than 5 minutes before it. Older runs keep going | Quick fix-ups don't queue a build each; a build that's been running a while (maybe about to publish) isn't lost. `supersede` job in `.github/workflows/build-apk.yml` |
| Queue | Builds of a branch still run one at a time (job-level concurrency on `build`) | Same as before |

## 2026-11-22: AI coach, step 2: the chat

The owner chose rules as the base and AI for judgement and context ("hybrid"). The chat is where you tell the coach what the data can't show.

| Topic | Decision | Why / how to change |
|---|---|---|
| Where | "💬 Talk to the coach" on Today (with the coach on) and "💬 Chat" on the weekly review card. Starter chips for common situations | `src/app/coach.tsx` |
| What it can propose | Up to 2 per answer: **rest today**, **switch today's goal type**, **move a key session** (this week from today on, or next week from Sunday evening), **scale a week** (this week: only lighter; next week: Sunday-review rules) | `checkChatAction` in `src/domain/coachChat.ts`. Rest-day counts, aim and trek goal stay manual |
| Rest today | Today becomes a "🛌 Rest day, agreed with the coach", like a recovery day: resting doesn't use a rest day; a key session on today moves to the next free day. Stored as `settings.coachRestDay` (today only), so a later sync (e.g. sleep arriving) keeps it. Undo brings a normal goal back | `coachRestNotes`, sync |
| Contradictions | Rest today + another goal type today, or two changes to the same thing, in one answer: only the first is kept | `chatReplyFrom` |
| Context | Each message carries fresh data: now (day and time), today's goal and progress, this week so far, both plans with session ids and free days, recent weeks, streak and rest days left, aim, trek goal, cycle only if shared | `buildChatContext` |
| Memory | The conversation is kept on the phone; the last 20 messages go back to the model, with what happened to each proposal ("applied", "skipped"). Failed requests show as a red bubble and aren't sent back. "Clear" forgets the conversation (applied changes stay) | `historyText`, DB v5 `coach_chat` |
| Undo | Moves and week changes undo as in the review; rest today undoes; a goal-type switch is undone by picking another type on Today | |
| Model, key, language | Same as the Sunday review (Claude Opus 5.5, medium effort, your key in encrypted storage, Rioplatense Spanish, gender-neutral) | `src/services/coachChat.ts` |

## 2026-11-22: recovery day after a very big day

The owner expected the app to say "rest" the day after a huge walk.

| Topic | Decision | Why / how to change |
|---|---|---|
| When | The day after a day with at least 1.75× a regular day's share of the week **and** at least 6 km (all walking of the day, workouts or not). Only on regular days: a key session planned for today stays | `recoveryAfter` in `src/domain/recovery.ts` |
| What it says | "🛌 Recovery day": rest, or an easy 20-minute stroll if you feel like moving. The goal shown is the 20 minutes | |
| Streak | Resting on a recovery day is a rest day that **doesn't use** one of the week's rest days | Rest after a big effort is part of training, not a skip. `computeStreak` |
| Picking a goal type | If you pick Distance / Time / Heart rate on a recovery day, you get a normal goal | You want to move |
| A session that slid onto today | A missed key session that slid onto a recovery day slides on to the next free day (or is dropped on Sunday) | A brisk walk the day after a huge walk isn't wise |
| Rules version | `PLAN_VERSION` 9: today's goal is redone on update unless already completed | |

## 2026-11-21: cycle details on the Week tab

| Topic | Decision | Why / how to change |
|---|---|---|
| What's shown | Cycle length and where it comes from (the median of your last cycles, listed, or your setting), period length (from records or the 5-day default), the last recorded period and how many are known, and the next predicted period with "in N days" | The owner asked to see what the app reads and predicts. `CycleSummary` in `src/app/(tabs)/week.tsx` |
| Day-by-day flow | Health Connect "menstruation flow" days are read too and grouped into periods (days up to 2 apart = one period), alongside "menstruation period" records | Some apps (e.g. Samsung Health) log flow per day instead of whole periods. Same Android permission. `periodsFromDays` |

## 2026-11-21: AI coach, step 1: the Sunday review

The owner agreed: the AI only *proposes*, as concrete changes the plan's rules check, and nothing changes until they tap Apply. First step: the weekly review on Sunday evening; a chat comes later.

| Topic | Decision | Why / how to change |
|---|---|---|
| What it can propose | Up to 2 per week: **move a key session** of next week to a free day, or **scale next week's km** (one per week). Plus a summary of the week and one tip | The same changes you can make by hand. Rest days, aim and the trek goal stay your decisions: changing rest days would also re-judge past days. `CoachAction` in `src/domain/coach.ts` |
| Safety rules | Lighter: down to 60% at most. Harder: never in a light, pre-event or event week, and never past +10% of what you actually walked this week (usually that leaves no room, since the plan already grows). Changes under ±3% are dropped. Invalid ideas (taken day, trek day, other week) are dropped silently; a capped one says so ("⚖️ Capped at …") | `checkAction` |
| Applying | Apply / Not now per suggestion; Undo afterwards (moves back if that day is still free, km restored). A week change you applied **survives Monday's recompute** (stored as `plan.coach.factor`) | `applyProposal` / `undoProposal` / `withCoachFactor` |
| When | In the background, once next week's plan appears (Sunday from 18:00), with a notification "🧠 Your weekly review…"; or with "Get my weekly review" on the Week tab. A failed try is retried up to 3 times, 2 hours apart | `shouldAutoReview` |
| What it sees | A summary: this week's days (goal, result, done, key session, how rested you were), km this week and the 4 before, next week's plan (km, type, sessions, free days, the most it may grow to), streak, rest days, aim, trek goal. **No** raw workouts, heart rate or sleep times | `buildReviewInput` |
| Your cycle | Off by default: the coach only sees "light week". With **Share my cycle with the coach** on, it also sees that it's for your period and the next predicted start | Settings → AI coach |
| Model | Claude Opus 5.5 at medium effort, JSON answer checked against a schema. The server-side fallback is on: if the model declines, another model answers in the same call | `src/services/coach.ts`. About 2–4 US cents per review |
| API key | Your own Anthropic key, in Android's encrypted storage (expo-secure-store). Not in the database, not in backups. No server | Settings → AI coach |
| Language | The coach writes in Rioplatense Spanish (voseo), gender-neutral; the rest of the app stays English | Change the prompt in `src/services/coach.ts` |
| App start | The Claude SDK loads only when the coach runs | So the coach can never break or slow app start |

## 2026-11-21: watch Tile (Galaxy Watch5 Pro, Wear OS)

| Topic | Decision | Why / how to change |
|---|---|---|
| Content | Exactly the widget's content (`WidgetState` JSON), so phone widget and Tile always agree | `src/widget/state.ts` ↔ `wear/.../SparkState.kt` |
| Transport | Wear OS Data Layer: after every sync the phone puts the JSON at `/widget-state` (local Expo module `modules/wear-sync`); the watch's listener stores it and refreshes the Tile | No server, works over Bluetooth |
| Watch app | Separate native Kotlin project in `wear/` (Tiles + ProtoLayout Material): progress ring on the edge, streak/level, goal, "X of Y", climb, week dots; tap opens a small detail screen | Tiles are native-only; React Native doesn't run on the Tile |
| Same app id + key | `com.dailyspark.app`, signed with the phone app's key (from `expo prebuild`) | Required for the Data Layer to pair phone and watch apps |
| CI | Watch APK built after the phone APK (Gradle 8.11.1, AGP 8.7.3) and published in the same release; a watch build failure only warns | Phone updates keep flowing while the watch app is tuned |
| Not yet | Complication, interval guidance, recording workouts on the watch | Next steps once the Tile looks right |

## 2026-11-21: home-screen widget (before the watch Tile)

The owner wants a phone widget equivalent to a watch Tile first; once it works as wanted, the same content goes to the Galaxy Watch.

| Topic | Decision | Why / how to change |
|---|---|---|
| Library | `react-native-android-widget` (JSX → RemoteViews, Expo config plugin, headless task handler) | Keeps the widget in TypeScript; supports Expo SDK 54+ |
| Content | Streak, level, today's goal (emoji + title), progress bar, "X of Y" / done, climb if any, week km done/left, 7 day dots. Tap opens the app | `src/widget/state.ts` (`widgetStateFrom`) is the single source; the watch Tile will reuse it |
| Size | 4×2 cells (min 250×110 dp), resizable | Fits the goal title and the week row |
| Updates | After every sync (app open or background task) the state is saved and widgets redrawn; Android also asks every 30 min and the handler redraws the saved state | No sync inside the widget handler: the background task already syncs |
| Stale day | If the saved state is from an earlier day: "New day! Tap for today's goal" | Avoids showing yesterday's goal |
| Testing | Diagnostics shows a live preview (same native renderer); the CI walkthrough opens it and fails on a crash | Adding a real widget to a home screen can't be automated on the emulator |

## 2026-11-21: real numbers (all-day distance, split walks)

From the owner's screenshots: Samsung Health showed 13.97 km for the day and a recorded 13.01 km walk, but the app saw a 7.7 km long walk, a 1.4 km/day average and 19 km for November.

| Topic | Decision | Why / how to change |
|---|---|---|
| All-day distance | Read Health Connect's daily Distance total; what's beyond recorded workouts becomes one synthetic "other walking" activity per day | `src/domain/allday.ts`; Samsung counts all walking, not only workouts |
| Where it counts | Distance goals, weekly km, typical week/day, aim average, monthly challenge, weekday scores for planning | Matches what the owner sees in Samsung Health |
| Where it doesn't | Long walk, brisk walk, climb, walking pace, usual start time, time and heart-rate goals | Those need a real recorded outing / duration |
| Active day | A day counts for your typical day with 15+ min of exercise **or 1.5+ km of walking** | All-day distance has no duration |
| Session distance | max(distance from the session's own app, distance from all apps) in its time window | Watch and phone can write a workout's distance under different origins |
| Split recordings | Recorded walks **up to 30 min** apart are one outing for the long walk (distance and climb add up) | Confirmed from the owner's data: a 13 km Samsung workout reached Health Connect as 3.4 + 1.7 + 0.5 + 7.7 km with 19–24 min gaps. 30 min also covers a meal stop on a trek |
| Rules version | `PLAN_VERSION` 8; this week's km is recomputed on update | |

**Confirmed (owner's screenshot, 21 Nov):** the walk was split into 4 sessions in Health Connect. The all-day distance part is still unconfirmed on the real phone.

## 2026-11-21: aerobic base for altitude

The owner chose option 1 (a stronger aerobic base) over acclimatisation days and altitude monitoring. Altitude itself can't be trained from the app (adaptation needs low-oxygen exposure); a better aerobic base makes the same effort cheaper, which offsets part of the missing oxygen.

| Topic | Decision | Why / how to change |
|---|---|---|
| Trigger | Optional "highest altitude (m)" on the dated goal; 1500 m or more turns the phase on | `ALTITUDE_M` in `src/domain/aerobic.ts` |
| When | The 16 weeks before the pre-event week | `AEROBIC_WEEKS` |
| Regular days | Mix weighted to Zone 2: hr_zone, distance, hr_zone, duration (≈ half the days). Without heart rate data: more time goals instead | `kindForDay(…, aerobic)` |
| Heart rate goals | Always Zone 2 (no Zone 3 alternation) and 70% of the day's time in zone instead of 50% | `AEROBIC_ZONE_SHARE` |
| Weekly view | "Zone 2: X of Y min", target ≈ 35% of the week's walking time (shown all the time, not only in the phase) | `WEEKLY_ZONE2_SHARE` |
| Unchanged | Weekly km, long/brisk walks, climb, light weeks | The phase only changes how regular days are spent |
| Later, if wanted | Acclimatisation days on arrival; monitoring resting HR / SpO2 during the trip | Offered, not chosen yet |

## 2026-11-21: climb (elevation gain)

| Topic | Decision | Why / how to change |
|---|---|---|
| Data | Health Connect ElevationGained per walk, from the same app as the session (optional permission). No data shows as "unknown", never as 0 m | `src/sources/healthConnect.ts` |
| Goal | Optional "climb per day (m)" on the dated goal (the hardest day) | Week → 🎯 |
| Long walks | Long walk and back-to-back day get a climb target in the **same walk**: metres per km move from your usual (median of your walks) toward the trek's, as the long walk's distance approaches the trek's. Unknown usual → half the trek's | `longWalkClimb` in `src/domain/elevation.ts` |
| Trek days | The full daily climb | |
| Counting | An outing counts as far as its weaker side (12 km with half the climb = half done) | `bestLongWalk` in `progress.ts` |
| No elevation data | No climb targets (so goals stay achievable); the Week tab says why | |
| Readiness | Also scales the climb (not on trek days) | |

## 2026-11-21: one weekly-volume engine, period-aware light weeks, multi-day treks

The owner asked to merge the two planning mechanisms (recent activity vs. dated goal), to have the light week during her period, and to support her goal: **multi-day village-to-village treks in Oaxaca's Sierra Norte** in the Argentine winter (Jun–Aug 2027).

| Topic | Decision | Why / how to change |
|---|---|---|
| One engine | Everything comes from **km per week** (walk-equivalent). Recent activity = starting point; aim and/or dated goal = destination. Replaces the aim's +10%-per-goal ramp, the long walk's own progression and the event ramp | `src/domain/volume.ts` |
| Starting point | Median km of the last 4 complete weeks that have any watch data (weeks without the watch are skipped). With <2 such weeks: daily mode × training days | Days off the watch don't drag it down |
| Destination | Aim N km/day → 7N/week. Event of X km → X / 0.33 (a long walk is ~1/3 of a peak week); multi-day trek → ×1.15. No goal → +25% over the start | `destinationKm` |
| Growth | Max +10% a week (the classic safe rule). With an event, just enough to peak 2 weeks before it. If last week you did <80% of the plan: hold; <60%: −10%. The first planned week doesn't grow | `planVolume` |
| Light week | **The Mon–Sun week holding most of your (predicted) period**: −25% km and no pace push on the brisk walk; heart-rate goals stay in Zone 2; no boss day. Without cycle data: every 4th week, as before. Events win over periods (pre-event and event weeks aren't "light" weeks) | `src/domain/cycle.ts` |
| Cycle data | Health Connect MenstruationPeriod (optional permission, requested only from the Week tab, never at onboarding) + "My period started today" taps. Cycle length = median of 2+ recorded gaps (18–45 days), else your setting (28). Data stays on the phone | Week tab → 🌸 card |
| Before an event | The week before the event week: −25%. The event week: the event (km × days) + 30% of a normal week | |
| Multi-day trek | `days` on the goal; date = first trek day. In the last 8 weeks before the pre-event week, the long walk is a **back-to-back pair** (30% + 20% of the week, consecutive days). In the trek week every trek day is a fixed long walk of the daily km | Owner's goal: Sierra Norte |
| Reachability | If growing at ≤10%/week can't get the long walk to ~95% of the goal distance by then, the plan says what's reachable (and suggests a later date or shorter goal) | Honesty over pressure |
| Weekly split | Long walk 30%, brisk walk 15%, back-to-back day 20%, the rest spread over your other training days (7 − rest days − key sessions) | `weekSplit` |
| Mid-week rebalancing | A regular day's km = (week km − done so far − key sessions still ahead) / (days left − key days left − rest days left), kept within 70–130% of the plan. Set when the day's goal is made, in the morning | Big kayak day → lighter days after |
| Time and heart-rate goals | Converted from the day's km with your walking pace (time) and half that time in the zone (heart rate) | Everything adds up to the week |
| Removed | The "lighter after a big day" tweak and the 80–150% clamp around your typical day (the weekly engine covers both); the fixed every-4th recovery week when cycle data exists | |
| Not trained | Altitude (can't be trained from the app). Elevation gain: added the same day, see below | |
| Rules version | `PLAN_VERSION` 7 | |

## 2026-11-20: weekly plan (Runna-style)

The owner chose **long walk + brisk walk** as key sessions, **move missed sessions forward**, **next week's plan on Sunday evening**, and **no dated goal yet**, but asked for the feature to be built. Intervals wait for the watch app. Decisions made without asking:

| Topic | Decision | Why / how to change |
|---|---|---|
| Sessions per week | 1 long walk + 1 brisk walk; all other days keep the daily goal (any sport) | Two key sessions fit a variable schedule. `planWeek` in `src/domain/plan.ts` |
| Which days | Long walk on the weekday with the most walking km over the last 90 days (Saturday with no history); brisk walk on the next-best weekday at least 2 days away; ties prefer Sat → Sun → Wed | Uses your real habits; you can move both. `planWeek` |
| Plan made mid-week | Only the days left are used; the brisk walk is skipped if it can't be 2 days from the long walk | Avoids back-to-back hard days |
| Moving | Any day this week from today (today only if not done yet), not onto the other key session | `freeDays` / `moveSession` |
| Missed key session | Slides to the next free day this week (today if not done yet); dropped when the week runs out. The skipped day counts as a flexible rest day as before | Owner's choice. `forwardMissed` |
| Picking another goal type on a key-session day | The key session moves to the next free day | Keeps the session instead of losing it |
| Long walk size | First: max(75th percentile of your single walks, 1.3 × a training day's distance). Then +10% after a completed long walk, same after one miss, −10% after two misses in a row. Recovery weeks −20%. 3–42 km | `generateKeySession` in `src/domain/sessions.ts` |
| Long walk counting | The single longest walk/hike/run of the day (not several added up) | That's what a long walk is |
| Brisk walk | 60% of a training day's distance (2–10 km) at 8% faster than your usual pace (median pace of 15+ min walks). After a completed one: +5% distance and 2% faster. Never more than 20% faster than usual. Unknown pace → 11:00 min/km starter | Walks at that pace or faster add up |
| Dated goal | One "long walk / hike" goal: name, km, date. The long walk ramps evenly to the event distance by the week before, never goes over it, is 60% in the taper week, and is the full distance on the day | Edit in the Week tab |
| Targets | Fixed on the day from your latest data (Week tab shows an "about" estimate for upcoming ones) | Same as daily goals: never rewritten once set |
| Boss days | Only on regular days (a key session that week takes precedence) | Avoids stacking two hard tweaks |
| Rules version | `PLAN_VERSION` 6: today's goal is redone on update unless already completed | |

## Earlier (decided with the owner)

- Health Connect instead of Strava; Android only; React Native + Expo.
- Flexible rest days per week instead of fixed weekdays.
- Baseline = mode of total exercise per day (all sports added up; days with 15+ min).
- Optional aim (average km/day over every day); goals step up 10% per completed goal until reaching it; Today offers to raise the aim once reached.
- Every sport counts for time and heart-rate goals; running counts as walking distance.
- Intervals: later, together with the watch app.
