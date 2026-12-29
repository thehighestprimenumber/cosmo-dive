package com.dailyspark.wear

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What the pace guide did on its last runs (GPS fixes, skipped readings, every
 * cue and whether the voice spoke it), kept on the watch so the Diagnostics
 * screen can show it after a walk. Last 120 lines.
 */
object PaceLog {
    private const val PREFS = "pace_log"
    private const val KEY = "lines"
    private const val MAX = 120
    private val time = SimpleDateFormat("dd/MM HH:mm:ss", Locale.US)

    @Synchronized
    fun add(context: Context, line: String) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val lines = (prefs.getString(KEY, "") ?: "").split('\n').filter { it.isNotEmpty() }.toMutableList()
        lines += "${time.format(Date())} $line"
        while (lines.size > MAX) lines.removeAt(0)
        prefs.edit().putString(KEY, lines.joinToString("\n")).apply()
    }

    /** Newest first. */
    fun lines(context: Context): List<String> =
        (context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "") ?: "")
            .split('\n').filter { it.isNotEmpty() }.reversed()

    fun clear(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
}
