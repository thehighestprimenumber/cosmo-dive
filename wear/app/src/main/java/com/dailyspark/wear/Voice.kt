package com.dailyspark.wear

import android.content.Context
import android.media.AudioAttributes
import android.speech.tts.TextToSpeech
import java.util.Locale

/**
 * Spoken cues (in Spanish) instead of vibrations, through the watch speaker or
 * connected earbuds; music ducks while it speaks. If the watch has no Spanish
 * voice (or voice is off), `say` returns false and the caller vibrates instead.
 */
class Voice(context: Context) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    @Volatile private var ready = false

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) return
        val es = listOf(Locale("es", "AR"), Locale("es", "US"), Locale("es", "ES"), Locale("es"))
            .firstOrNull { tts.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE } ?: return
        tts.language = es
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        ready = true
    }

    /** A Spanish voice is set up and voice cues will play. */
    val available: Boolean get() = ready

    /** Speaks if it can; false means "vibrate instead". */
    fun say(text: String): Boolean {
        if (!ready) return false
        return tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, text.hashCode().toString()) == TextToSpeech.SUCCESS
    }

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
