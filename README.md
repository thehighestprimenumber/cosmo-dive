# 🔥 Daily Spark

A new walking or riding goal every day. Hit it to keep your streak alive.

Daily Spark reads the walks and rides your Galaxy Watch records (Samsung Health → **Health Connect**) and turns them into a daily goal plus a streak. Everything stays on your phone: there is no account and no server.

## How it works

- **A goal every day.** Goal types rotate through the week:
  - 📏 **Distance**: "Walk 5 km (or ride 15 km)". Rides count at 1/3 of their distance by default.
  - ⏱️ **Time**: "Move for 40 min". Walks and rides both count.
  - ❤️ **Heart rate zone**: "20 min in Zone 2". Only used once you have heart rate data.
- **Your real distance**: besides recorded workouts, the app reads each day's total distance from Health Connect (Samsung's "distance while active"). It counts toward km goals, the weekly plan, the aim and the monthly challenge. Long and brisk walks still need a recorded walk, and parts of a walk up to 30 minutes apart count as one.
- **One weekly plan**: everything comes from **km per week**. It starts from your recent weeks (weeks without watch data don't count) and heads toward your goal: an aim of N km a day, or a dated goal like a 15 km hike or a **multi-day trek**. It grows at most 10% a week. The **light week falls on your period** (from Health Connect or a "started today" tap; the data stays on the phone), otherwise every 4th week. The week before an event is lighter. In the last 8 weeks before a multi-day trek, the long walk becomes two days in a row. Each session is a share of the week, and the remaining days rebalance to what you've already done ("X km left this week"). If a dated goal can't be reached safely, the plan says so. With a climb on the goal (e.g. 900 m a day), long walks become hill walks: the climb is measured in the same walk, from Health Connect elevation, and builds from your usual climb toward the trek's. With a high altitude on the goal (1500 m+), the 16 weeks before the trip are an **aerobic base phase**: about half the regular days are easy Zone 2, and the Week tab shows Zone 2 minutes against a weekly target.
- **Weekly plan (Week tab)**: each week has two key sessions, a 🥾 **long walk** (one outing: 10% over your usual longest walk; once a month it's the 🏆 **monthly challenge** (never in your period week; in your high-energy week when your cycle is known), 25% over your usual longest walk (at most 30% of the week), worth 30 XP; the Week tab lists the next 3 with day, km and time, and "📅 Block it" adds one to your calendar) and a ⚡ **brisk walk** (walking at a target pace). Other days keep the daily goal. Sessions are placed on your usual big days and can be moved to any free day. A missed one slides to the next free day. Next week's plan appears on Sunday evening. Optional 🎯 **goal with a date** (e.g. a 15 km hike): the long walk builds up to it and tapers the week before. Decisions behind the details: [`docs/decisions.md`](docs/decisions.md).
- **Home-screen widget**: today's goal, progress, streak and your week at a glance. To add it: long-press the home screen → Widgets → Daily Spark. It updates after every sync. Diagnostics shows a preview.
- **Watch Tile (Galaxy Watch / Wear OS)**: the same content on your watch, as a Tile with a progress ring. It needs the watch APK from the same release, sideloaded onto the watch (see below). There's also a **watch-face complication** (progress ring, "62%" or the goal as text): long-press the watch face → Customize → pick a complication slot → Daily Spark.
- **🧠 AI coach (optional)**: on Sunday evening, Claude reviews your week and suggests up to two changes to next week (move a key session, or fewer or a few more km). The plan's safety rules check each suggestion, and nothing changes until you tap **Apply** (you can undo it). It needs your own Claude API key (Settings → AI coach, stored encrypted on the phone) and sees only a summary of your weeks; sharing your cycle with it is off by default. **💬 Chat with the coach** any day: tell it what your watch can't know (a long shift, something sore, little time). It answers with advice and, when it helps, a change you can apply: rest today (without using a rest day), switch today's goal type, move a key session, or lighten the week. **☀️ Morning check-in**: on mornings when something stands out (after a very big day, a short night, two days without the goal, falling behind, no rest days left, or something you told the coach), it writes first, with a notification. Ordinary days: nothing. Details: [`docs/decisions.md`](docs/decisions.md).
- **🩺 Plan focus (one strategy each, with its own score unit)**: with a dated walk or trek the plan keeps score in **km** (the walking focus above). Without one, and with "Any sport" on (default), it's the **general-health (cardio) focus**, scored in **🫀 heart minutes** (a minute in Zone 2–3 counts 1, Zone 4–5 counts 2; a workout without heart rate counts half its time): the week's target starts from your typical week and grows at most 10% a week up to the WHO's 150, then at most 5% a week toward its upper end, 300 (light week on your period or every 4th), its two key sessions are 🌿 long cardio (time, any sport; once a month the 🏆 challenge) and ⚡ intensity (Zone 3+ minutes, or the intervals), and every regular day is a share of what's left of the week, in a goal type that rotates (heart minutes, time, Zone 2+, distance) but is always worth the same heart minutes. The month is the sum of its weeks. Week tab, Today, the widget and the coach show the score in the focus's unit. Code: `src/services/focus/` (one strategy per focus) and `src/domain/units.ts` (units).
- **💓 Heart-health intervals (optional, Settings)**: the weekly brisk walk becomes intervals that build very gradually from Zone 3 to Zone 4 (17 small steps, starting at 3 × 2 min in Zone 3; one step up after every 2 sessions done). The watch guides each session with your heart rate and a Spanish voice. The Week tab shows your **heart minutes** against the WHO's 150 a week (Zone 4+ minutes count double).
- **How did it feel? (1–10)**: after a long or brisk walk, one tap on Today. At 9–10, next week holds instead of growing and the brisk pace waits.
- **💼 Work shifts**: pick the calendars with your shifts (Settings). Days with 6+ hours of events are work days: key sessions move to a free day and regular goals ask for half a day (not made up on other days). Sessions you move yourself stay put.
- **🌦️ Weather**: set your town (Settings; Open-Meteo, no account). The Week tab shows the forecast and suggests moving a long or brisk walk away from heavy rain, 33 °C+ or strong wind.
- **💃 Dance and other workouts** without distance count their time as walking km at your pace.
- **🗺️ Long walk map**: circles for how far to go out and back (half) or on a loop (about a quarter) around a start you tap.
- **💪 Strength days**: twice a week (from Tuesday, then from Friday; never on a key session day or the day after one) the day's goal *is* strength: 30 min (20 on light days) of lower / upper / full body, in turns, no cardio needed; the week's cardio is shared among the other days. Build the routine in any app; a strength workout in Health Connect or a tick on Today completes it (or the watch's guided 10-minute trail routine). Not done, it moves on to the next days; pick another goal type on Today to do cardio instead. Off in Settings.
- **Every sport counts**: any exercise your watch records (kayak, swimming, gym…) counts for time and heart rate goals. Walks, hikes and runs count for distance 1:1, rides at 1/3. Doing something different today? Switch today's goal to **Distance**, **Time** or **Heart rate** on the Today screen (until you've completed it).
- **Flexible rest days**: no fixed days. Every day has a goal, and you choose how many rest days you get per week (2 by default). Any day you don't hit the goal uses one of them, without breaking your streak. Train on a day you meant to rest and the rest day stays available for later that week. Only days beyond your rest days break the streak.
- **Streak freezes**: you earn one 🧊 for every 7 days completed, up to 2. A missed day uses a freeze instead of resetting your streak.
- **Progression**: there's no AI, just plain rules in [`src/domain/generator.ts`](src/domain/generator.ts):
  - Your starting level is **your typical day**: the *mode* (most common value) of your **total exercise per day** over the last 90 days. All walks and rides of a day are added up (rides count at 1/3 for distance), and only days with 15+ minutes of exercise count. It's not an average of individual workouts. **Settings → Diagnostics** shows these numbers.
  - **Aim (optional, Settings)**: an average of N km a day over *every* day, rest days included. A training day then needs N × 7 ÷ training days (with 2 rest days, 5 km/day → 7 km). Goals start at 60% of that at least, go up 10% each time you complete one of the same type, and stop at the aim. Time goals use your walking pace. The monthly challenge becomes at least N × days in the month. Today shows your real 14-day average next to the aim. Once that average reaches the aim, Today offers to raise it (+10%, rounded to 0.5 km). "Not now" asks again in a week, and the background sync notifies you once per aim.
  - Each goal type goes up at most +7% a week, when you've been hitting it.
  - Missing two training days in a row (beyond your rest days) eases the next goal by 15%.
  - 🛌 **Recovery day**: the day after a very big day (1.75× a usual day and 6+ km), Today says to rest, or take an easy 20-minute stroll. Resting on it doesn't use one of your rest days.
  - Every 4th week is a recovery week at 80%.
  - Goals stay between 80% and 150% of your typical day.
  - **Readiness** (optional sleep permission): after a short night (under 5.5 h, or 20% below your usual) or a resting heart rate 5+ bpm above your 2-week usual, today's goal is 15% lighter. Well rested with a low resting heart rate: 5% harder. A goal made before you woke up is redone once last night's sleep syncs (unless you've already done it). These tweaks apply to today only and never lower the plan.
  - Each goal lists *why* it is what it is under **Why this goal**.
- **Game**:
  - ⚔️ **Boss day**: one random day each week, the goal is 25% harder and worth 30 XP.
  - **XP and levels**: 10 XP per goal plus a streak bonus (up to +10), and +25 for a perfect week. Levels at 100, 300, 600, 1000 XP…
  - **Monthly challenge**: walking km this month vs. last month + 10%. The target is fixed when the month starts.
  - 🏆 **Achievements** (streaks, bosses, perfect week, all-rounder, comeback, monthly champion, 100 km month, level 5). Once unlocked, they stay unlocked.
- **Reminders**: a morning reminder, an evening "save your streak" reminder, and (optional) a nudge 30 minutes before the time you usually start moving, learned from the last 4 weeks. The last two only fire while today's goal isn't done.
- **Background sync**: about every 30 minutes (Android decides exactly when), the app reads Health Connect, notifies you once when today's goal is done, and keeps the evening reminder up to date.
- **Backup**: **Settings → Export history** saves your goal history to a JSON file (e.g. to Google Drive). **Import history** merges it on a new phone and recalculates your streak. Besides, **Android backs the history up to your Google account automatically** (about daily) and restores it when you install the app again; keep Settings → Accounts and backup → Back up data on. An optional weekly copy can also go to a folder you pick.
- **History**: each day's goal is saved once, in SQLite, and never changed. The one exception is today's goal: it's recalculated when you change settings or the rules change in an update, unless you've already completed it. Completion, streaks and the calendar are always *recalculated* from those goals plus Health Connect. If you edit or delete a workout, use **Settings → Rebuild history**.

## Install on your phone

**From your phone (easiest):** every push is built by GitHub Actions ([`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml)) and published under **Releases**. Open the newest "Daily Spark build N", download the `.apk`, and allow "install unknown apps" when Android asks. Each build installs over the previous one and keeps your data. Pushes less than 5 minutes apart only build the last one.

Before a build is published, CI opens it on an Android 14 emulator. If the app crashes or the welcome screen doesn't show, the build is not published. CI then walks through onboarding with demo data, Today, Calendar, Settings and Diagnostics, taking a screenshot of each. A failed walkthrough only raises a warning. The logs and screenshots are in the run's `smoke-test-logs` artifact.

**Alternative: an EAS cloud build.** You need a free [expo.dev](https://expo.dev/signup) account. You don't need Android Studio.

```bash
npm install
npx eas-cli@latest login
npm run build:apk          # = eas build --platform android --profile preview
```

The first build asks to create an EAS project and an Android signing key. Answer **yes** to both. When it finishes (about 10–15 min), EAS shows a link and QR code. Open it on your phone, download the APK, and allow "install unknown apps" when Android asks.

### Before the first run
1. Open **Samsung Health → Settings → Health Connect** and turn on sharing for **exercise**, **heart rate** and **distance**.
2. Record a short walk with the watch, then check it appears in **Settings → Health Connect → Data and access**.
3. Open Daily Spark, tap **Connect Health Connect**, and allow every permission it asks for, including "Access past data".
4. In **Settings → Apps → Daily Spark → Battery**, choose **Unrestricted** so reminders and background sync run on time.

If a walk doesn't show up, open **Settings → Diagnostics**. It lists every exercise session Health Connect has from the last 14 days, whether it counts, its distance and heart rate samples, the granted permissions, and when the background sync last ran.

No watch data yet? Tap **Try with demo data** to explore the app. You can switch to Health Connect later in Settings.

## Install on your watch

The watch app comes in the same release as the phone app (`daily-spark-watch-N.apk`); use the watch APK from the **same build** as the phone app (both are signed with the same key, which the watch needs to receive data from the phone). Galaxy Watch 4 or newer (Wear OS 3+). Watches don't install APKs by tapping, so it goes over wireless debugging:

1. **Developer options on the watch:** Settings → About watch → Software information → tap **Software version** 5 times.
2. Settings → Developer options: turn on **ADB debugging** and **Wireless debugging**. The watch and the phone (or computer) must be on the **same Wi-Fi**. In Wireless debugging, tap **Pair new device**: it shows an IP:port and a pairing code.
3. **From the phone, no computer:** install an ADB installer app from the Play Store (e.g. *Wear Installer 2* or *Bugjaeger*), download `daily-spark-watch-N.apk` from the release on the phone, then pair with the watch's IP:port and code and install the APK. **From a computer:** `adb pair IP:port` (enter the code), `adb connect IP:port` (the port shown on the Wireless debugging screen, not the pairing one), then `adb install daily-spark-watch-N.apk`.
4. Turn **Wireless debugging off** afterwards (it drains the battery).
5. Add the **Tile**: swipe to the tiles, long-press one, tap **+**, pick Daily Spark. For the complication: long-press the watch face → Customize → a complication slot → Daily Spark.

The watch shows what the phone last sent: open the phone app once after installing. Later watch versions install the same way, over the old one.

## Develop

```bash
npm test             # unit tests for goals, streaks, zones, sync
npm run typecheck
npx expo start       # needs a development build, not Expo Go (Health Connect is a native module)
```

| Path | What |
|---|---|
| `src/domain/` | Pure TypeScript: goal generator, progress, heart rate zones, streaks, formatting |
| `src/sources/` | `ActivitySource` interface, the Health Connect source and the demo source |
| `src/data/db.ts` | SQLite schema and queries (`goals`, `day_results` cache, `settings`) |
| `src/services/sync.ts` | Fills in goals for days without one, re-checks recent days, replays the streak |
| `src/services/notifications.ts` | Morning reminder, evening "save your streak" reminder, goal-complete notification |
| `src/services/backgroundSync.ts` | Background task that syncs while the app is closed |
| `src/data/backup.ts` | Export and import of goal history |
| `src/app/` | Screens (Expo Router): onboarding, Today, Calendar, Settings, Diagnostics |

## Not in the MVP yet
- Watch complication
- More sports, more goal types, Strava as a second data source
