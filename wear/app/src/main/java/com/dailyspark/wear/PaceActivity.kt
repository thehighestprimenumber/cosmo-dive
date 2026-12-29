package com.dailyspark.wear

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView

/** The pace guide screen: your pace over the last minute against today's brisk-walk target. */
class PaceActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var paceView: TextView
    private lateinit var targetView: TextView
    private lateinit var distanceView: TextView
    private lateinit var timeView: TextView
    private lateinit var button: Button

    private val tick = object : Runnable {
        override fun run() {
            update()
            handler.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val (scroll, column) = WatchUi.screen(this)
        fun text(size: Float, color: String, bold: Boolean = false) = WatchUi.text(this, column, size, color, bold)
        targetView = text(13f, WatchUi.MUTED)
        paceView = text(40f, WatchUi.TEXT, bold = true)
        distanceView = text(15f, WatchUi.TEXT)
        timeView = text(13f, WatchUi.MUTED)
        button = WatchUi.pill(this, column).apply { setOnClickListener { toggle() } }
        val voiceButton = WatchUi.pill(this, column, primary = false)
        WatchUi.gap(this, column, 6f)
        val help = text(11f, WatchUi.MUTED)
        fun showVoice() {
            val on = Voice.enabled(this)
            voiceButton.text = if (on) "🔊 Voice: on" else "📳 Voice: off"
            help.text = (if (on) {
                "It says (in Spanish) when it starts and when the GPS is ready, then when to speed up, when you're back on pace, each km and when the distance is done. " +
                    "Watch speaker or your earbuds; music goes quieter while it talks. Without a Spanish voice on the watch it vibrates instead."
            } else {
                "Two long buzzes: speed up. One short: back on pace. Three: distance done."
            }) + " Record the walk in Samsung Health as usual."
        }
        voiceButton.setOnClickListener {
            Voice.setEnabled(this, !Voice.enabled(this))
            showVoice()
            // A running guide picks the change up from its next start.
        }
        showVoice()
        setContentView(scroll)
    }

    override fun onResume() {
        super.onResume()
        handler.post(tick)
    }

    override fun onPause() {
        handler.removeCallbacks(tick)
        super.onPause()
    }

    private fun toggle() {
        if (PaceGuideService.running) {
            PaceGuideService.stop(this)
            update()
            return
        }
        val missing = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            missing += Manifest.permission.ACCESS_FINE_LOCATION
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            missing += Manifest.permission.POST_NOTIFICATIONS
        }
        if (missing.isNotEmpty()) {
            requestPermissions(missing.toTypedArray(), 1)
            return
        }
        val state = StateStore.load(this)
        PaceGuideService.start(
            this,
            state?.paceTarget?.takeIf { state?.isStale == false },
            state?.paceMeters?.takeIf { state?.isStale == false },
            state?.spoken?.takeIf { state?.isStale == false },
        )
        update()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) toggle()
        else targetView.text = "The pace guide needs location (GPS) to measure your pace."
    }

    private fun update() {
        val running = PaceGuideService.running
        val state = StateStore.load(this)
        val target = if (running) PaceGuideService.targetPace else state?.paceTarget?.takeIf { state?.isStale == false }
        val goalMeters = if (running) PaceGuideService.targetMeters else state?.paceMeters?.takeIf { state?.isStale == false }
        targetView.text = target?.let { "⚡ Target ${PaceCoach.format(it)} min/km or faster" } ?: "No brisk walk today: just your pace"
        if (running) {
            val pace = PaceGuideService.pace
            paceView.text = PaceCoach.format(pace)
            paceView.setTextColor(Color.parseColor(if (pace == null) WatchUi.TEXT else if (PaceGuideService.slow) WatchUi.WARN else WatchUi.DONE))
            val km = PaceGuideService.meters / 1000
            distanceView.text = goalMeters?.let { "%.2f of %.1f km".format(km, it / 1000.0) } ?: "%.2f km".format(km)
            val s = (SystemClock.elapsedRealtime() - PaceGuideService.startedAt) / 1000
            timeView.text = "%d:%02d · %s".format(s / 60, s % 60, PaceGuideService.section)
            button.text = "■ Stop"
        } else {
            paceView.text = "--:--"
            paceView.setTextColor(Color.parseColor(WatchUi.TEXT))
            distanceView.text = goalMeters?.let { "%.1f km at that pace".format(it / 1000.0) } ?: ""
            timeView.text = "Start when you start walking"
            button.text = "▶ Start"
        }
    }
}
