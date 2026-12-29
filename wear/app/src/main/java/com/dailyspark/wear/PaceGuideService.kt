package com.dailyspark.wear

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator

/**
 * Runs the pace guide while you walk, also with the screen off: reads GPS
 * from the watch, keeps the pace over the last minute and tells you (spoken in
 * Spanish when voice is on, else vibrations: two long buzzes = speed up, one
 * short = back on pace, three short = distance done), plus each km by voice.
 * It says when it starts and when the GPS is ready, and logs what it does
 * (PaceLog, shown on the Diagnostics screen).
 * It doesn't record a workout: record your walk with Samsung Health as usual,
 * so it reaches Health Connect and counts for your goal.
 */
class PaceGuideService : Service(), LocationListener {

    private var last: Location? = null
    private lateinit var coach: PaceCoach
    private var voice: Voice? = null
    private var spokenKm = 0
    private var halfSaid = false
    private var paceSaid = false
    private val handler = android.os.Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val target = intent?.getIntExtra(EXTRA_TARGET, 0)?.takeIf { it > 0 }
        val meters = intent?.getIntExtra(EXTRA_METERS, 0)?.takeIf { it > 0 }
        val today = intent?.getStringExtra(EXTRA_SPOKEN)
        halfSaid = false
        paceSaid = false
        section = if (target != null) "Getting going" else "Your pace"
        coach = PaceCoach(target, meters)
        spokenKm = 0
        last = null
        fixes = 0
        skippedFuzzy = 0
        skippedJumps = 0
        lastAccuracy = null
        cues = 0
        PaceLog.add(this, "start: target ${PaceCoach.format(target)} min/km, ${meters ?: 0} m, voice ${if (Voice.enabled(this)) "on" else "off"}")
        voice?.shutdown()
        voice = if (Voice.enabled(this)) {
            Voice(this) {
                PaceLog.add(this, "voice: ${voice?.status}")
                // Something on start, so silence never means "is it working?": what's today, then the plan.
                cue(startText(today, target, meters), longArrayOf(0, 150))
            }
        } else {
            buzz(longArrayOf(0, 150))
            null
        }
        startedAt = SystemClock.elapsedRealtime()
        targetPace = target
        targetMeters = meters
        running = true
        startInForeground()
        try {
            val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
            if (!lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) PaceLog.add(this, "⚠️ GPS (location) is off on the watch")
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, Looper.getMainLooper())
        } catch (e: SecurityException) {
            PaceLog.add(this, "❌ no location permission: stopped")
            stopSelf()
        }
        handler.removeCallbacks(watchdog)
        handler.postDelayed(watchdog, NO_FIX_MS)
        return START_NOT_STICKY
    }

    /** No GPS after a minute and a half: say so (once), and log it. */
    private val watchdog = Runnable {
        if (fixes == 0) {
            PaceLog.add(this, "⚠️ no usable GPS fix after ${NO_FIX_MS / 1000} s (${skippedFuzzy} too fuzzy, last ±${lastAccuracy ?: "-"} m)")
            cue("Todavía no tengo señal de GPS. Probá al aire libre, lejos de edificios.", longArrayOf(0, 500, 250, 500))
        }
    }

    override fun onLocationChanged(location: Location) {
        lastAccuracy = if (location.hasAccuracy()) location.accuracy.toInt() else null
        if (location.hasAccuracy() && location.accuracy > 25f) {
            // Too fuzzy to count.
            skippedFuzzy++
            if (skippedFuzzy == 1 || skippedFuzzy % 30 == 0) PaceLog.add(this, "GPS too fuzzy (±${location.accuracy.toInt()} m), skipped ×$skippedFuzzy")
            return
        }
        fixes++
        if (fixes == 1) {
            PaceLog.add(this, "GPS ready (±${lastAccuracy ?: "?"} m)")
            voice?.say("GPS listo.", queue = true)
        }
        val now = SystemClock.elapsedRealtime()
        val prev = last
        last = location
        val delta = if (prev == null) 0.0 else prev.distanceTo(location).toDouble()
        // GPS jumps (more than ~25 km/h on foot) are ignored.
        if (prev != null && delta > 7.0 * ((location.elapsedRealtimeNanos - prev.elapsedRealtimeNanos) / 1e9).coerceAtLeast(1.0)) {
            skippedJumps++
            PaceLog.add(this, "GPS jump of ${delta.toInt()} m skipped")
            return
        }
        val cue = coach.add(delta, now)
        val current = coach.currentPace(now)
        sections(now)
        when (cue) {
            PaceCoach.Cue.SPEED_UP -> cue(speedUpText(current, targetPace), longArrayOf(0, 500, 250, 500))
            PaceCoach.Cue.ON_PACE -> cue(ON_PACE_TEXT, longArrayOf(0, 150))
            PaceCoach.Cue.DISTANCE_DONE -> {
                section = "Done: cool down"
                cue(distanceDoneText(coach.meters), longArrayOf(0, 150, 120, 150, 120, 150))
            }
            null -> {
                // Each kilometre: distance and pace, spoken only (no buzz).
                val km = (coach.meters / 1000).toInt()
                if (km > spokenKm) {
                    spokenKm = km
                    val spoke = voice?.say("Kilómetro $km.${current?.let { " Ritmo ${Voice.pace(it)}." } ?: ""}", queue = true) == true
                    PaceLog.add(this, "km $km, pace ${PaceCoach.format(current)}: ${if (spoke) "spoken" else "silent (no voice)"}")
                }
            }
        }
        meters = coach.meters
        pace = current
        slow = coach.isSlow(now)
    }

    /** Each part of the walk, announced when it starts: on pace after the first 2 minutes, halfway. */
    private fun sections(now: Long) {
        val target = targetPace
        if (target != null && !paceSaid && coach.elapsedMs(now) >= PaceCoach.WARMUP_MS) {
            paceSaid = true
            section = "On pace"
            cue(
                "Ahora a ritmo: ${Voice.pace(target)} por kilómetro${targetMeters?.let { ", durante ${Voice.km(it - coach.meters)}" } ?: ""}. Te aviso si te quedás atrás.",
                longArrayOf(0, 150, 120, 150),
            )
        }
        val goal = targetMeters ?: return
        if (!halfSaid && coach.meters >= goal / 2.0) {
            halfSaid = true
            if (target == null) section = "Second half"
            cue("Mitad del camino. Te quedan ${Voice.km(goal - coach.meters)}.", longArrayOf(0, 150))
        }
    }

    /** Spoken when voice is on and works; otherwise the buzz pattern. */
    private fun cue(text: String, pattern: LongArray) {
        cues++
        val spoke = voice?.say(text, queue = true) == true
        if (!spoke) buzz(pattern)
        PaceLog.add(this, "cue \"$text\": ${if (spoke) "spoken" else "vibrated"}")
    }

    @Suppress("DEPRECATION")
    private fun buzz(pattern: LongArray) {
        val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
        v.vibrate(VibrationEffect.createWaveform(pattern, -1))
    }

    private fun startInForeground() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Pace guide", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, PaceActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n: Notification = Notification.Builder(this, CHANNEL)
            .setContentTitle("Pace guide")
            .setContentText(targetPace?.let { "Target ${PaceCoach.format(it)} min/km" } ?: "Showing your pace")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(true)
            .setContentIntent(open)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else startForeground(NOTIFICATION_ID, n)
    }

    override fun onDestroy() {
        handler.removeCallbacks(watchdog)
        (getSystemService(Context.LOCATION_SERVICE) as LocationManager).removeUpdates(this)
        PaceLog.add(this, "stop: %.2f km, $fixes GPS fixes, $skippedFuzzy fuzzy, $skippedJumps jumps, $cues cues".format(meters / 1000))
        running = false
        voice?.shutdown()
        voice = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_TARGET = "target"
        const val EXTRA_METERS = "meters"
        const val EXTRA_SPOKEN = "spoken"
        private const val CHANNEL = "pace"
        private const val NOTIFICATION_ID = 7

        // Read by the screen once a second.
        @Volatile var running = false
        @Volatile var startedAt = 0L
        @Volatile var meters = 0.0
        @Volatile var pace: Int? = null
        @Volatile var slow = false
        @Volatile var targetPace: Int? = null
        @Volatile var targetMeters: Int? = null
        // For the Diagnostics screen.
        @Volatile var fixes = 0
        @Volatile var skippedFuzzy = 0
        @Volatile var skippedJumps = 0
        @Volatile var lastAccuracy: Int? = null
        @Volatile var cues = 0
        /** The part of the walk you're in, for the screen. */
        @Volatile var section = ""

        private const val NO_FIX_MS = 90_000L
        /** What's today and how the guide goes, said when it starts. */
        fun startText(today: String?, target: Int?, meters: Int?): String {
            val plan = if (target != null) {
                "Primero 2 minutos para entrar en calor; después ${Voice.pace(target)} por kilómetro${meters?.let { " hasta completar ${Voice.km(it.toDouble())}" } ?: ""}. Te aviso cada parte."
            } else {
                "Hoy no hay ritmo objetivo: te digo cada kilómetro${meters?.let { " y la mitad del camino" } ?: ""}."
            }
            return "Guía de ritmo en marcha. ${today ?: ""} $plan Buscando GPS."
        }
        const val ON_PACE_TEXT = "Bien, volviste al ritmo."
        fun speedUpText(current: Int?, target: Int?) =
            "Más rápido. Vas a ${current?.let { Voice.pace(it) } ?: "menos"} por kilómetro; la meta es ${target?.let { Voice.pace(it) } ?: ""}."
        fun distanceDoneText(meters: Double) =
            "¡Distancia cumplida! ${Voice.km(meters)}. Cortá la grabación en Samsung Health, y después caminá suave unos minutos para enfriar."

        fun start(context: Context, target: Int?, meters: Int?, spoken: String? = null) {
            this.meters = 0.0
            pace = null
            slow = false
            val i = Intent(context, PaceGuideService::class.java)
                .putExtra(EXTRA_TARGET, target ?: 0)
                .putExtra(EXTRA_METERS, meters ?: 0)
                .putExtra(EXTRA_SPOKEN, spoken)
            context.startForegroundService(i)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, PaceGuideService::class.java))
        }
    }
}
