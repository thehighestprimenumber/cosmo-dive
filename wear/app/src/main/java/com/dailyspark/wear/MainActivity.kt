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
        // The pace guide: today's brisk walk target, or just your pace.
        WatchUi.pill(this, column, primary = state?.paceTarget != null && !state.isStale).apply {
            text = if (state?.paceTarget != null && !state.isStale) "⚡ Pace guide" else "Pace guide"
            setOnClickListener { startActivity(Intent(this@MainActivity, PaceActivity::class.java)) }
        }
        // Heart-health intervals: the zone guide, when today is an intervals day.
        if (state?.intervals != null && !state.isStale) {
            WatchUi.pill(this, column, primary = state.paceTarget == null).apply {
                text = "💓 Intervalos · zona ${state.intervals.zone}"
                setOnClickListener { startActivity(Intent(this@MainActivity, IntervalActivity::class.java)) }
            }
        }
        // Guided strength & mobility (the routine comes from the phone).
        if (state != null && state.routine.isNotEmpty()) {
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
