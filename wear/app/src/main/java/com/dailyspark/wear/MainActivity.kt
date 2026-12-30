package com.dailyspark.wear

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** Opened from the Tile: today's goal in more detail. */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        render()
    }

    override fun onResume() {
        super.onResume()
        StateStore.refreshFromPhone(this) { runOnUiThread { render() } }
    }

    private fun render() {
        val state = StateStore.load(this)
        val (scroll, column) = WatchUi.screen(this)
        fun line(text: String, size: Float, color: String, bold: Boolean = false) {
            WatchUi.text(this, column, size, color, bold).text = text
        }
        if (state == null) {
            line("🔥 Daily Spark", 17f, WatchUi.TEXT, bold = true)
            line("Open Daily Spark on your phone: your goal shows up here after its next sync.", 13f, WatchUi.MUTED)
        } else {
            line("🔥 ${state.streak} · ⭐ ${state.level}", 13f, WatchUi.MUTED)
            line("${state.emoji} ${state.title}", 17f, WatchUi.TEXT, bold = true)
            line(if (state.done) "✅ ${state.detail}" else state.detail, 15f, if (state.done) WatchUi.DONE else WatchUi.TEXT)
            state.climb?.let { line(it, 13f, WatchUi.MUTED) }
            line(state.weekLine, 12f, WatchUi.MUTED)
            if (state.isStale) line("From ${state.date}: open the phone app to update.", 12f, WatchUi.WARN)
        }
        WatchUi.gap(this, column, 4f)
        // The guides, today's first (and highlighted): intervals, the brisk walk's pace, or a zone goal.
        val today = state?.takeIf { !it.isStale }
        val zone = today?.zoneGuide
        val guides = mutableListOf<Triple<Int, String, Class<*>>>()
        if (today != null && today.strengthIsGoal && today.routine.isNotEmpty()) {
            guides += Triple(-1, "💪 Fuerza: tu meta de hoy", StrengthActivity::class.java)
        }
        today?.intervals?.let { guides += Triple(0, "💓 Intervalos · zona ${it.zone}", IntervalActivity::class.java) }
        guides += Triple(
            if (today?.paceTarget != null) 1 else 5,
            if (today?.paceTarget != null) "⚡ Pace guide" else "📍 Pace guide (GPS)",
            PaceActivity::class.java,
        )
        // The zone guide (heart rate only, walking or riding), on zone and heart-minute days.
        zone?.let {
            guides += Triple(2, if (it.kind == "heart") "🫀 ${it.target} min de corazón" else "❤️ Zona ${it.zone}+ · ${it.target / 60} min", ZoneActivity::class.java)
        }
        guides.sortedBy { it.first }.forEachIndexed { i, (rank, label, activity) ->
            WatchUi.pill(this, column, primary = i == 0 && rank < 4).apply {
                text = label
                setOnClickListener { startActivity(Intent(this@MainActivity, activity)) }
            }
        }
        // Guided strength & mobility (the routine comes from the phone).
        if (state != null && state.routine.isNotEmpty() && today?.strengthIsGoal != true) {
            WatchUi.pill(this, column, primary = false).apply {
                text = if (state.strengthDone) "🦵 Fuerza ✓" else "🦵 Fuerza · ${state.strengthThisWeek} de 2"
                setOnClickListener { startActivity(Intent(this@MainActivity, StrengthActivity::class.java)) }
            }
        }
        WatchUi.pill(this, column, primary = false).apply {
            text = "🔧 Diagnostics"
            setOnClickListener { startActivity(Intent(this@MainActivity, DiagnosticsActivity::class.java)) }
        }
        setContentView(scroll)
    }
}
