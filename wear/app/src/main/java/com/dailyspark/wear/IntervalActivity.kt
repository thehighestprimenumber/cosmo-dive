package com.dailyspark.wear

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView

/**
 * Heart-health intervals, guided: warm-up, the reps in the target zone with
 * easy walking between, cool-down. Live heart rate from the watch sensor, and
 * a Spanish voice (or vibrations) at each change and when you're off the zone.
 * The phone counts the session from the walk recorded in Samsung Health.
 */
class IntervalActivity : Activity(), SensorEventListener {
    private enum class Kind { WARM, WORK, REST, COOL }
    private data class Phase(val kind: Kind, val seconds: Int, val rep: Int = 0)

    private var spec: Intervals? = null
    private var phases: List<Phase> = emptyList()
    private var voice: Voice? = null
    private val handler = Handler(Looper.getMainLooper())

    /** Running time, paused time excluded. */
    private var startedAt = 0L
    private var pausedAt = 0L
    private var running = false
    private var current = -1
    private var bpm = 0
    private var lastZoneCue = 0L
    private var offZone = false
    private var warned = false

    private lateinit var top: TextView
    private lateinit var title: TextView
    private lateinit var clock: TextView
    private lateinit var heart: TextView
    private lateinit var hint: TextView
    private lateinit var main: Button
    private lateinit var stop: Button

    private val tick = object : Runnable {
        override fun run() {
            update()
            if (running) handler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        spec = StateStore.load(this)?.intervals
        if (Voice.enabled(this)) voice = Voice(this)

        val (scroll, column) = WatchUi.screen(this)
        fun text(size: Float, color: String, bold: Boolean = false) = WatchUi.text(this, column, size, color, bold)
        top = text(11f, WatchUi.MUTED)
        title = text(17f, WatchUi.TEXT, bold = true)
        clock = text(34f, WatchUi.ACCENT, bold = true)
        heart = text(15f, WatchUi.TEXT, bold = true)
        main = WatchUi.pill(this, column)
        stop = WatchUi.pill(this, column, primary = false)
        WatchUi.gap(this, column, 4f)
        hint = text(11f, WatchUi.MUTED)
        setContentView(scroll)

        val s = spec
        if (s == null) {
            title.text = "💓 Intervalos"
            clock.text = ""
            heart.text = ""
            hint.text = "Hoy no hay intervalos. Se activan en el celu: Settings → Heart-health intervals."
            main.text = "Cerrar"
            main.setOnClickListener { finish() }
            stop.visibility = Button.GONE
            return
        }
        phases = buildList {
            add(Phase(Kind.WARM, s.warmupS))
            for (r in 1..s.reps) {
                add(Phase(Kind.WORK, s.workS, r))
                if (r < s.reps) add(Phase(Kind.REST, s.restS, r))
            }
            add(Phase(Kind.COOL, s.cooldownS))
        }
        top.text = "Paso ${s.step} de 17"
        title.text = "💓 ${s.reps} × ${minutes(s.workS)} en zona ${s.zone}"
        clock.text = format(phases.sumOf { it.seconds })
        heart.text = "Zona ${s.zone}: ${s.lowBpm}–${s.highBpm} lpm"
        hint.text = "Empezá también una caminata en Samsung Health: el celu cuenta los intervalos con el pulso de ese entrenamiento."
        main.text = "▶ Empezar"
        main.setOnClickListener { start() }
        stop.text = "Cerrar"
        stop.setOnClickListener { finish() }

        if (checkSelfPermission(Manifest.permission.BODY_SENSORS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.BODY_SENSORS), 1)
        } else {
            listenHeart()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) listenHeart()
        else hint.text = "Sin permiso de sensores: te guío solo con el tiempo."
    }

    private fun listenHeart() {
        val sm = getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return
        val sensor = sm.getDefaultSensor(Sensor.TYPE_HEART_RATE) ?: return
        sm.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.accuracy == SensorManager.SENSOR_STATUS_NO_CONTACT || event.accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE) return
        val v = event.values.firstOrNull()?.toInt() ?: return
        if (v in 30..240) {
            bpm = v
            if (!running) showHeart(null)
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        (getSystemService(Context.SENSOR_SERVICE) as? SensorManager)?.unregisterListener(this)
        voice?.shutdown()
        super.onDestroy()
    }

    private fun start() {
        running = true
        startedAt = SystemClock.elapsedRealtime()
        current = -1
        main.text = "⏸ Pausa"
        main.setOnClickListener { pause() }
        stop.text = "Terminar"
        stop.setOnClickListener { finished(early = true) }
        handler.post(tick)
    }

    private fun pause() {
        if (running) {
            running = false
            pausedAt = SystemClock.elapsedRealtime()
            handler.removeCallbacks(tick)
            main.text = "▶ Seguir"
            say("Pausa.", longArrayOf(0, 200))
        } else {
            startedAt += SystemClock.elapsedRealtime() - pausedAt
            running = true
            main.text = "⏸ Pausa"
            say("Seguimos.", longArrayOf(0, 200))
            handler.post(tick)
        }
    }

    private fun update() {
        val s = spec ?: return
        val elapsed = ((SystemClock.elapsedRealtime() - startedAt) / 1000).toInt()
        var t = elapsed
        var i = 0
        while (i < phases.size && t >= phases[i].seconds) {
            t -= phases[i].seconds
            i++
        }
        if (i >= phases.size) return finished(early = false)
        val p = phases[i]
        val left = p.seconds - t
        if (i != current) {
            current = i
            offZone = false
            warned = false
            lastZoneCue = SystemClock.elapsedRealtime()
            announce(p, s)
        }
        // Heads-up before each rep.
        val next = phases.getOrNull(i + 1)
        if (next?.kind == Kind.WORK && left == 10 && !warned) {
            warned = true
            say("En 10 segundos, intervalo ${next.rep}.", longArrayOf(0, 120, 100, 120))
        }
        top.text = when (p.kind) {
            Kind.WARM -> "Calentamiento"
            Kind.WORK -> "Intervalo ${p.rep} de ${s.reps}"
            Kind.REST -> "Recuperación ${p.rep} de ${s.reps - 1}"
            Kind.COOL -> "Vuelta a la calma"
        }
        title.text = when (p.kind) {
            Kind.WORK -> "🔥 Zona ${s.zone}"
            else -> "🚶 Suave"
        }
        clock.text = format(left)
        showHeart(p)
        if (p.kind == Kind.WORK) zoneCues(t, s)
    }

    private fun announce(p: Phase, s: Intervals) {
        when (p.kind) {
            Kind.WARM -> say(
                "${StateStore.load(this)?.spoken?.let { "$it " } ?: ""}Calentamiento: ${minutes(p.seconds)} caminando suave.",
                longArrayOf(0, 200),
            )
            Kind.WORK -> say(
                (if (p.rep == s.reps && s.reps > 1) "Último intervalo" else "Intervalo ${p.rep} de ${s.reps}") +
                    ": subí a zona ${s.zone}, ${minutes(p.seconds)}. Entre ${s.lowBpm} y ${s.highBpm} pulsaciones.",
                longArrayOf(0, 400, 150, 400),
            )
            Kind.REST -> say("Recuperá: caminá suave ${minutes(p.seconds)}.", longArrayOf(0, 200, 150, 200))
            Kind.COOL -> say("Vuelta a la calma: ${minutes(p.seconds)} suave. ¡Muy bien!", longArrayOf(0, 200, 150, 200))
        }
    }

    /** Heart rate lags: no cues in the first minute of a rep, then at most every 40 s. */
    private fun zoneCues(intoRep: Int, s: Intervals) {
        if (bpm == 0 || intoRep < 60) return
        val now = SystemClock.elapsedRealtime()
        val low = bpm < s.lowBpm
        val high = bpm > s.highBpm + 5
        if (!low && !high) {
            if (offZone) {
                offZone = false
                say("Bien, en zona.", longArrayOf(0, 100))
            }
            return
        }
        if (now - lastZoneCue < 40_000) return
        lastZoneCue = now
        offZone = true
        if (low) say("Un poco más rápido. Vas a $bpm.", longArrayOf(0, 120, 100, 120, 100, 120))
        else say("Aflojá un poco. Vas a $bpm.", longArrayOf(0, 600))
    }

    private fun showHeart(p: Phase?) {
        val s = spec ?: return
        if (bpm == 0) {
            heart.text = "♥ — · zona ${s.zone}: ${s.lowBpm}–${s.highBpm}"
            heart.setTextColor(Color.parseColor(WatchUi.MUTED))
            return
        }
        val color = when {
            p?.kind != Kind.WORK -> WatchUi.TEXT
            bpm < s.lowBpm -> WatchUi.WARN
            bpm > s.highBpm + 5 -> WatchUi.WARN
            else -> WatchUi.DONE
        }
        heart.text = "♥ $bpm · zona ${s.zone}: ${s.lowBpm}–${s.highBpm}"
        heart.setTextColor(Color.parseColor(color))
    }

    private fun finished(early: Boolean) {
        running = false
        handler.removeCallbacks(tick)
        say(if (early) "Sesión terminada." else "¡Listo! Intervalos terminados.", longArrayOf(0, 150, 120, 150, 120, 150))
        top.text = ""
        title.text = if (early) "Sesión terminada" else "¡Listo! 💓"
        clock.text = ""
        hint.text = "Terminá la caminata en Samsung Health: el celu la cuenta en la próxima sincronización."
        main.text = "Cerrar"
        main.setOnClickListener { finish() }
        stop.visibility = Button.GONE
    }

    private fun say(text: String, pattern: LongArray) {
        if (voice?.say(text) != true) buzz(pattern)
    }

    @Suppress("DEPRECATION")
    private fun buzz(pattern: LongArray) {
        val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
        v.vibrate(VibrationEffect.createWaveform(pattern, -1))
    }

    private fun minutes(s: Int): String = when {
        s % 60 == 0 && s == 60 -> "1 minuto"
        s % 60 == 0 -> "${s / 60} minutos"
        s == 90 -> "1 minuto y medio"
        else -> "${s / 60} minutos ${s % 60}"
    }

    private fun format(s: Int) = "%d:%02d".format(s / 60, s % 60)
}
