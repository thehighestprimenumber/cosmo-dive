package com.dailyspark.wear

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * Shared look for the watch screens, sized from the screen itself: on a round
 * watch (e.g. Galaxy Watch5 Pro, 450×450) content keeps clear of the curved
 * edges, text scales with the screen, and buttons are full-width pills.
 */
object WatchUi {
    const val BG = "#14110F"
    const val TEXT = "#F7F1EC"
    const val MUTED = "#A89C93"
    const val ACCENT = "#FF7A1A"
    const val DONE = "#3DBE6E"
    const val WARN = "#FFB547"
    private const val CARD = "#332B26"

    fun dp(ctx: Context, v: Float): Int = (v * ctx.resources.displayMetrics.density).roundToInt()

    /** 1.0 on a ~192 dp watch; bigger screens (the 45 mm Watch5 Pro) get slightly bigger text. */
    fun scale(ctx: Context): Float = (ctx.resources.configuration.screenWidthDp / 192f).coerceIn(0.9f, 1.2f)

    /** A scrolling column inset for the screen shape: on round screens, the square that fits in the circle. */
    fun screen(ctx: Context): Pair<ScrollView, LinearLayout> {
        val w = ctx.resources.displayMetrics.widthPixels
        val h = ctx.resources.displayMetrics.heightPixels
        val round = ctx.resources.configuration.isScreenRound
        val side = if (round) (w * 0.146f).roundToInt() else dp(ctx, 10f)
        val column = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            // Extra space at the bottom so the last line can scroll above the curve.
            setPadding(side, (h * if (round) 0.12f else 0.05f).roundToInt(), side, (h * if (round) 0.25f else 0.08f).roundToInt())
        }
        val scroll = ScrollView(ctx).apply {
            setBackgroundColor(Color.parseColor(BG))
            isVerticalScrollBarEnabled = true
            isFillViewport = true
            // The rotating bezel / crown scrolls the screen.
            isFocusable = true
            isFocusableInTouchMode = true
            addView(column)
        }
        scroll.post { scroll.requestFocus() }
        return scroll to column
    }

    fun text(ctx: Context, column: LinearLayout, size: Float, color: String, bold: Boolean = false): TextView =
        TextView(ctx).apply {
            textSize = size * scale(ctx)
            setTextColor(Color.parseColor(color))
            gravity = Gravity.CENTER
            if (bold) typeface = Typeface.DEFAULT_BOLD
            setPadding(0, dp(ctx, 2f), 0, dp(ctx, 2f))
            column.addView(this, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

    /** A full-width pill button: orange for the main action, dark for the others. */
    fun pill(ctx: Context, column: LinearLayout, primary: Boolean = true): Button =
        Button(ctx).apply {
            isAllCaps = false
            textSize = 15f * scale(ctx)
            stateListAnimator = null
            setTextColor(Color.parseColor(if (primary) BG else TEXT))
            if (primary) typeface = Typeface.DEFAULT_BOLD
            background = GradientDrawable().apply {
                cornerRadius = dp(ctx, 26f).toFloat()
                setColor(Color.parseColor(if (primary) ACCENT else CARD))
            }
            minHeight = dp(ctx, 48f)
            minimumHeight = dp(ctx, 48f)
            setPadding(dp(ctx, 12f), dp(ctx, 8f), dp(ctx, 12f), dp(ctx, 8f))
            column.addView(
                this,
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = dp(ctx, 6f)
                    bottomMargin = dp(ctx, 2f)
                },
            )
        }

    fun gap(ctx: Context, column: LinearLayout, v: Float) {
        column.addView(View(ctx), LinearLayout.LayoutParams(1, dp(ctx, v)))
    }
}
