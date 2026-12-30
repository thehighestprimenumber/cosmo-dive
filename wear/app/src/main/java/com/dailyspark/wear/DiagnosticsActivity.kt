package com.dailyspark.wear

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.widget.TextView

/**
 * Diagnostics for the guides: is there a Spanish voice, the volume, the
 * permissions, the GPS; buttons to hear the voice, feel the vibration and run
 * a simulated walk through the pace guide's rules; and the pace guide's log
 * from its last runs.
 */
class DiagnosticsActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private var voice: Voice? = null
    private lateinit var checks: TextView
    private lateinit var result: TextView
    private lateinit var log: TextView

    private val tick = object : Runnable {
        override fun run() {
            render()
            handler.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        voice = Voice(this)
        val (scroll, column) = WatchUi.screen(this)
        WatchUi.text(this, column, 16f, WatchUi.TEXT, bold = true).text = "🔧 Diagnostics"
        checks = WatchUi.text(this, column, 12f, WatchUi.TEXT)
        WatchUi.pill(this, column).apply {
            text = "🔊 Test voice"
            setOnClickListener {
                val v = voice
                val ok = v?.say("Hola. Así suena la guía de ritmo. Más rápido: vas a 11 minutos por kilómetro.") == true
                result.text = if (ok) "Speaking now. Heard nothing? Check the media volume and the earbuds." else "Couldn't speak: ${v?.status}"
                PaceLog.add(this@DiagnosticsActivity, "diagnostics: voice test ${if (ok) "spoken" else "failed (${v?.status})"}")
            }
        }
        WatchUi.pill(this, column, primary = false).apply {
            text = "📳 Test vibration"
            setOnClickListener {
                @Suppress("DEPRECATION")
                (getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator)?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 500, 250, 500), -1))
                result.text = "Two long buzzes = speed up."
            }
        }
        WatchUi.pill(this, column, primary = false).apply {
            text = "🧪 Simulate a walk"
            setOnClickListener { simulate() }
        }
        result = WatchUi.text(this, column, 12f, WatchUi.WARN)
        WatchUi.gap(this, column, 8f)
        WatchUi.text(this, column, 13f, WatchUi.TEXT, bold = true).text = "Pace guide log (newest first)"
        log = WatchUi.text(this, column, 10f, WatchUi.MUTED).apply { gravity = android.view.Gravity.START }
        WatchUi.pill(this, column, primary = false).apply {
            text = "Clear log"
            setOnClickListener { PaceLog.clear(this@DiagnosticsActivity); render() }
        }
        setContentView(scroll)
    }

    /**
     * Runs the pace guide's rules on a made-up walk (3 min slow, then 3 min on
     * pace, then to the distance) at full speed, lists the cues it would give
     * and speaks the first one: the same path as a real walk, minus the GPS.
     */
    private fun simulate() {
        val state = StateStore.load(this)
        val target = state?.paceTarget?.takeIf { !state.isStale } ?: 600
        val distance = 1000
        val coach = PaceCoach(target, distance)
        val lines = mutableListOf<String>()
        var t = 0L
        var firstSpeech: String? = null
        while (coach.meters < distance && t < 60 * 60_000L) {
            t += 1000
            val pace = if (t <= 180_000) target * 1.3 else target * 0.95 // slow at first, then on pace
            val cue = coach.add(1000.0 / pace, t)
            val text = when (cue) {
                PaceCoach.Cue.SPEED_UP -> PaceGuideService.speedUpText(coach.currentPace(t), target)
                PaceCoach.Cue.ON_PACE -> PaceGuideService.ON_PACE_TEXT
                PaceCoach.Cue.DISTANCE_DONE -> PaceGuideService.distanceDoneText(coach.meters)
                null -> null
            }
            if (text != null) {
                lines += "%d:%02d %s".format(t / 60000, t / 1000 % 60, text)
                if (firstSpeech == null) firstSpeech = text
            }
        }
        val spoke = firstSpeech?.let { voice?.say(it) } == true
        result.text = "Target ${PaceCoach.format(target)} min/km, ${distance / 1000} km:\n" +
            (if (lines.isEmpty()) "no cues (that's a bug)" else lines.joinToString("\n")) +
            "\n" + (if (spoke) "🔊 Speaking the first one." else "🔇 Not spoken: ${voice?.status}")
        PaceLog.add(this, "diagnostics: simulated walk, ${lines.size} cues")
    }

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    private fun render() {
        val v = voice
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val vol = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gpsOn = try { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) } catch (e: Exception) { false }
        val state = StateStore.load(this)
        val running = PaceGuideService.running
        checks.text = listOfNotNull(
            "Voice cues: ${if (Voice.enabled(this)) "on" else "off (Pace guide screen)"}",
            v?.status,
            "Engines: ${v?.engines()?.joinToString().orEmpty().ifEmpty { "none found" }}",
            "Media volume: $vol of $maxVol${if (vol == 0) " ⚠️ muted" else ""}",
            "Location permission: ${if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) "✅" else "❌"}",
            if (Build.VERSION.SDK_INT >= 33) "Notifications: ${if (granted(Manifest.permission.POST_NOTIFICATIONS)) "✅" else "❌"}" else null,
            "Heart rate sensor: ${if (granted(Manifest.permission.BODY_SENSORS)) "✅" else "not granted yet"}",
            "GPS: ${if (gpsOn) "on" else "❌ off"}",
            "From the phone: ${state?.let { "${it.date}${if (it.isStale) " ⚠️ old (open the phone app)" else ""}" } ?: "nothing yet"}",
            "Today's guide: ${when {
                state == null || state.isStale -> "unknown"
                state.intervals != null -> "intervals (zone ${state.intervals.zone})"
                state.paceTarget != null -> "pace guide (brisk walk)"
                state.zoneGuide != null -> "zone guide (${state.zoneGuide.kind}, walking or riding)"
                else -> "none: ${state.title}"
            }}",
            "Today's target: ${state?.paceTarget?.takeIf { !state.isStale }?.let { "${PaceCoach.format(it)} min/km" } ?: "none (no brisk walk today): only km cues"}",
            if (running) "Running: ${PaceGuideService.fixes} fixes, ${PaceGuideService.skippedFuzzy} fuzzy (last ±${PaceGuideService.lastAccuracy ?: "-"} m), ${PaceGuideService.cues} cues" else "Pace guide: not running",
            "Watch app build ${packageManager.getPackageInfo(packageName, 0).let { @Suppress("DEPRECATION") it.versionCode }}",
        ).joinToString("\n")
        val lines = PaceLog.lines(this)
        log.text = if (lines.isEmpty()) "Empty: start the pace guide and it logs here." else lines.joinToString("\n")
    }

    override fun onResume() {
        super.onResume()
        handler.post(tick)
    }

    override fun onPause() {
        handler.removeCallbacks(tick)
        super.onPause()
    }

    override fun onDestroy() {
        voice?.shutdown()
        super.onDestroy()
    }
}
