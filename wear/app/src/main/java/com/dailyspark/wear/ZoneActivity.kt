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
 * The zone guide: heart rate only, no GPS, so it works on foot, on a bike,
 * indoors. You pick walking or riding at the start; that changes how it asks
 * for more effort and which Samsung Health workout to record (the phone counts
 * the goal from that workout's heart rate). It counts what today's goal counts:
 * seconds in Zone N or higher, or heart minutes (Zone 2–3 ×1, Zone 4+ ×2);
 * and says each part: start, in zone, every 5 minutes, halfway, done.
 */
class ZoneActivity : Activity(), SensorEventListener {
    private enum class Sport(val label: String, val record: String, val push: String) {
        WALK("🚶 A pie", "Caminata", "caminá más rápido o buscá una subida"),
        RIDE("🚴 En bici", "Ciclismo", "pedaleá más fuerte o poné un cambio más duro"),
    }

    private var goal: ZoneGuide? = null
    private var spoken: String? = null
    private var voice: Voice? = null
    private val handler = Handler(Looper.getMainLooper())
    private var sport = Sport.WALK

    private var running = false
    private var startedAt = 0L
    private var bpm = 0
    private var lastBpmAt = 0L
    /** Counted this session: seconds in zone, or heart-minute seconds (×2 at Zone 4+). */
    private var counted = 0
    private var belowSince = 0L
    private var lastNudge = 0L
    private var inZone = false
    private var everInZone = false
    private var nextUpdateMin = 5
    private var halfSaid = false
    private var doneSaid = false

    private lateinit var title: TextView
    private lateinit var clock: TextView
    private lateinit var heart: TextView
    private lateinit var progress: TextView
    private lateinit var hint: TextView
    private lateinit var walk: Button
    private lateinit var ride: Button

    private val tick = object : Runnable {
        override fun run() {
            step()
            if (running) handler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val state = StateStore.load(this)?.takeIf { !it.isStale }
        goal = state?.zoneGuide
        spoken = state?.spoken
        if (Voice.enabled(this)) voice = Voice(this)

        val (scroll, column) = WatchUi.screen(this)
        fun text(size: Float, color: String, bold: Boolean = false) = WatchUi.text(this, column, size, color, bold)
        title = text(16f, WatchUi.TEXT, bold = true)
        clock = text(32f, WatchUi.ACCENT, bold = true)
        heart = text(15f, WatchUi.TEXT, bold = true)
        progress = text(13f, WatchUi.TEXT)
        val last = getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("sport", Sport.WALK.name)
        walk = WatchUi.pill(this, column, primary = last != Sport.RIDE.name)
        ride = WatchUi.pill(this, column, primary = last == Sport.RIDE.name)
        WatchUi.gap(this, column, 4f)
        hint = text(11f, WatchUi.MUTED)
        setContentView(scroll)

        val g = goal
        if (g == null) {
            title.text = "❤️ Guía de zona"
            hint.text = "Hoy no hay objetivo de zona. Abrí Daily Spark en el celu si debería haberlo."
            walk.text = "Cerrar"
            walk.setOnClickListener { finish() }
            ride.visibility = Button.GONE
            return
        }
        title.text = goalTitle(g)
        clock.text = "0:00"
        progress.text = progressText()
        heart.text = "Contás desde ${g.floorBpm} lpm"
        walk.text = Sport.WALK.label
        ride.text = Sport.RIDE.label
        walk.setOnClickListener { start(Sport.WALK) }
        ride.setOnClickListener { start(Sport.RIDE) }
        hint.text = "Sin GPS: solo el pulso. Elegí cómo vas, y grabá también la actividad en Samsung Health: el celu la cuenta desde ahí."

        if (checkSelfPermission(Manifest.permission.BODY_SENSORS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.BODY_SENSORS), 1)
        } else {
            listenHeart()
        }
    }

    private fun goalTitle(g: ZoneGuide) = when (g.kind) {
        "heart" -> "🫀 ${g.target} minutos de corazón"
        else -> "❤️ ${g.target / 60} min en zona ${g.zone}+"
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) listenHeart()
        else hint.text = "Sin permiso de sensores no puedo leer el pulso: activalo en los ajustes del reloj."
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
            lastBpmAt = SystemClock.elapsedRealtime()
            if (!running) showHeart()
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    private fun start(s: Sport) {
        val g = goal ?: return
        sport = s
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("sport", s.name).apply()
        running = true
        startedAt = SystemClock.elapsedRealtime()
        walk.text = "■ Terminar"
        walk.setOnClickListener { stop() }
        ride.visibility = Button.GONE
        hint.text = "Grabá una actividad de ${s.record} en Samsung Health, así cuenta para tu objetivo."
        val what = if (g.kind == "heart") {
            "Cada minuto por encima de ${g.floorBpm} pulsaciones suma uno, y por encima de ${g.vigorousBpm} suma doble."
        } else {
            "Contás desde ${g.floorBpm} pulsaciones, zona ${g.zone} o más."
        }
        say(
            "Guía de zona, ${if (s == Sport.RIDE) "en bici" else "a pie"}. ${spoken ?: ""} " +
                "${left()?.let { "Te faltan $it." } ?: ""} $what Empezá también una actividad de ${s.record} en Samsung Health.",
            longArrayOf(0, 150),
        )
        handler.post(tick)
    }

    /** One second: count it if the heart rate is up, then the cues. */
    private fun step() {
        val g = goal ?: return
        val now = SystemClock.elapsedRealtime()
        val fresh = bpm > 0 && now - lastBpmAt < 10_000
        val up = fresh && bpm >= g.floorBpm
        if (up) counted += if (g.kind == "heart" && bpm >= g.vigorousBpm) 2 else 1
        val elapsed = ((now - startedAt) / 1000).toInt()
        clock.text = format(elapsed)
        progress.text = progressText()
        showHeart()

        // In and out of the zone (heart rate lags: nudges only after the first 2 minutes, at most once a minute).
        if (up) {
            belowSince = 0L
            if (!inZone) {
                inZone = true
                say(if (everInZone) "Bien, de nuevo en zona." else "Entraste en zona. Mantenelo así.", longArrayOf(0, 100))
                everInZone = true
            }
        } else if (fresh) {
            if (belowSince == 0L) belowSince = now
            if (inZone && now - belowSince > 20_000) inZone = false
            if (elapsed > 120 && now - belowSince > 30_000 && now - lastNudge > 60_000) {
                lastNudge = now
                say("Subí un poco: ${sport.push}. Vas a $bpm, la zona empieza en ${g.floorBpm}.", longArrayOf(0, 120, 100, 120, 100, 120))
            }
        }

        // Each part: every 5 minutes counted, halfway, done.
        val total = if (g.kind == "heart") g.done + counted / 60 else g.done + counted
        val target = g.target
        if (!doneSaid && total >= target) {
            doneSaid = true
            say("¡Objetivo cumplido! Si querés seguí, o andá suave unos minutos para enfriar y después cortá la grabación.", longArrayOf(0, 150, 120, 150, 120, 150))
            return
        }
        if (!halfSaid && total >= target / 2 && g.done < target / 2) {
            halfSaid = true
            say("Mitad del objetivo. Te faltan ${left()}.", longArrayOf(0, 150))
            return
        }
        val minutes = counted / 60
        if (minutes >= nextUpdateMin) {
            nextUpdateMin += 5
            val unit = if (g.kind == "heart") "minutos de corazón" else "minutos en zona"
            say("Llevás $minutes $unit${left()?.let { ". Te faltan $it" } ?: ""}.", longArrayOf(0, 100))
        }
    }

    /** "12 minutos" left of today's goal, or null when done. */
    private fun left(): String? {
        val g = goal ?: return null
        val target = g.target
        return if (g.kind == "zone") {
            val s = target - g.done - counted
            if (s <= 0) null else "${(s + 59) / 60} minutos"
        } else {
            val m = target - g.done - counted / 60
            if (m <= 0) null else "$m minutos de corazón"
        }
    }

    private fun progressText(): String {
        val g = goal ?: return ""
        return if (g.kind == "heart") "${g.done + counted / 60} de ${g.target} min de corazón"
        else "${(g.done + counted) / 60} de ${g.target / 60} min en zona"
    }

    private fun showHeart() {
        val g = goal ?: return
        val fresh = bpm > 0 && SystemClock.elapsedRealtime() - lastBpmAt < 10_000
        if (!fresh) {
            heart.text = "♥ — · desde ${g.floorBpm}"
            heart.setTextColor(Color.parseColor(WatchUi.MUTED))
            return
        }
        heart.text = "♥ $bpm · desde ${g.floorBpm}"
        heart.setTextColor(Color.parseColor(if (bpm >= g.floorBpm) WatchUi.DONE else WatchUi.WARN))
    }

    private fun stop() {
        running = false
        handler.removeCallbacks(tick)
        say("Sesión terminada. ${progressText().replace("min", "minutos")}.", longArrayOf(0, 150, 120, 150))
        title.text = "Listo ❤️"
        hint.text = "Terminá la actividad en Samsung Health: el celu la cuenta en la próxima sincronización."
        walk.text = "Cerrar"
        walk.setOnClickListener { finish() }
    }

    private fun say(text: String, pattern: LongArray) {
        if (voice?.say(text.replace(Regex("\\s+"), " ").trim(), queue = true) != true) buzz(pattern)
    }

    @Suppress("DEPRECATION")
    private fun buzz(pattern: LongArray) {
        val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
        v.vibrate(VibrationEffect.createWaveform(pattern, -1))
    }

    private fun format(s: Int) = "%d:%02d".format(s / 60, s % 60)

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        (getSystemService(Context.SENSOR_SERVICE) as? SensorManager)?.unregisterListener(this)
        voice?.shutdown()
        super.onDestroy()
    }

    companion object {
        private const val PREFS = "zone_guide"
    }
}
