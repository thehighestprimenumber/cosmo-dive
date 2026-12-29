package com.dailyspark.wear

import android.content.Context
import android.media.AudioAttributes
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/**
 * Spoken cues (in Spanish) instead of vibrations, through the watch speaker or
 * connected earbuds; music ducks while it speaks. If the watch has no Spanish
 * voice (or voice is off), `say` returns false and the caller vibrates instead.
 * `onReady` runs once the voice can speak (the engine takes a moment to start).
 */
class Voice(context: Context, private val onReady: (() -> Unit)? = null) : TextToSpeech.OnInitListener {
    private val app = context.applicationContext
    private val tts = TextToSpeech(app, this)
    @Volatile private var ready = false

    /** Why the voice works or doesn't, for the Diagnostics screen and the log. */
    @Volatile var status: String = "Starting the text-to-speech engine…"
        private set

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) {
            this.status = "❌ No text-to-speech engine started (code $status). Install or enable one in the watch's settings."
            PaceLog.add(app, "voice: engine failed to start ($status)")
            return
        }
        val tried = listOf(Locale("es", "AR"), Locale("es", "US"), Locale("es", "ES"), Locale("es"))
        val es = tried.firstOrNull { tts.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE }
        val engine = tts.defaultEngine ?: "?"
        if (es == null) {
            this.status = "❌ Engine $engine has no Spanish voice installed: cues vibrate instead."
            PaceLog.add(app, "voice: no Spanish in $engine")
            return
        }
        tts.language = es
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) {}
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                PaceLog.add(app, "voice: error while speaking")
            }
            override fun onError(utteranceId: String?, errorCode: Int) {
                PaceLog.add(app, "voice: error while speaking ($errorCode)")
            }
        })
        ready = true
        this.status = "✅ Spanish voice ready ($engine, ${es.toLanguageTag()})."
        onReady?.invoke()
    }

    /** A Spanish voice is set up and voice cues will play. */
    val available: Boolean get() = ready

    /**
     * Speaks if it can; false means "vibrate instead". `queue` waits for what's
     * being said (the pace guide's cues can come together); otherwise it cuts in.
     */
    fun say(text: String, queue: Boolean = false): Boolean {
        if (!ready) return false
        return tts.speak(text, if (queue) TextToSpeech.QUEUE_ADD else TextToSpeech.QUEUE_FLUSH, null, text.hashCode().toString()) == TextToSpeech.SUCCESS
    }

    /** Installed text-to-speech engines (package names). */
    fun engines(): List<String> = try { tts.engines.map { it.name } } catch (e: Exception) { emptyList() }

    fun shutdown() = tts.shutdown()

    companion object {
        private const val PREFS = "voice"

        /** On by default; the pace guide screen has the switch. */
        fun enabled(context: Context): Boolean =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", true)

        fun setEnabled(context: Context, on: Boolean) =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply()

        /** "11 minutos 30" for 690 s/km. */
        fun pace(sPerKm: Int): String {
            val m = sPerKm / 60
            val s = sPerKm % 60
            return if (s == 0) "$m minutos" else "$m minutos $s"
        }

        fun km(meters: Double): String {
            val tenths = (meters / 100).toInt()
            return if (tenths % 10 == 0) "${tenths / 10} kilómetros" else "${tenths / 10} coma ${tenths % 10} kilómetros"
        }
    }
}
