package com.aiosnis.app

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.WindowManager
import android.view.animation.OvershootInterpolator
import android.widget.TextView

/** The small note that slides up at the bottom of whatever app is open. */
class BottomNote(private val ctx: Context) {

    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val main = Handler(Looper.getMainLooper())
    private var view: View? = null
    private var pulse: ObjectAnimator? = null
    private val autoHide = Runnable { hide() }

    fun show(verdict: Verdict) {
        if (verdict is Verdict.AllFine || !Settings.canDrawOverlays(ctx)) return
        hide()

        val themed = ContextThemeWrapper(ctx, R.style.Theme_Aiosnis)
        val root = LayoutInflater.from(themed).inflate(R.layout.bottom_note, null)
        bind(root, verdict)

        val density = ctx.resources.displayMetrics.density
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.BOTTOM
            y = (40 * density).toInt()
        }

        try {
            wm.addView(root, lp)
        } catch (e: Exception) {
            return
        }
        view = root

        // Slides up with a slight tilt, then settles.
        root.alpha = 0f
        root.translationY = 70 * density
        root.rotation = -1.5f
        root.animate()
            .alpha(1f)
            .translationY(0f)
            .rotation(0f)
            .setDuration(480)
            .setInterpolator(OvershootInterpolator(1.1f))
            .start()

        // The status dot blinks like a warning light.
        pulse = ObjectAnimator.ofFloat(root.findViewById(R.id.noteDot), View.ALPHA, 1f, 0.25f).apply {
            duration = 650
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            start()
        }
        main.postDelayed(autoHide, SHOW_MS)
    }

    fun hide() {
        main.removeCallbacks(autoHide)
        pulse?.cancel()
        pulse = null
        view?.let { v -> runCatching { wm.removeView(v) } }
        view = null
    }

    private fun bind(root: View, verdict: Verdict) {
        val res = ctx.resources
        val dot = root.findViewById<View>(R.id.noteDot)
        val label = root.findViewById<TextView>(R.id.noteLabel)
        val title = root.findViewById<TextView>(R.id.noteTitle)
        val body = root.findViewById<TextView>(R.id.noteBody)
        val readings = root.findViewById<TextView>(R.id.noteReadings)
        val action = root.findViewById<TextView>(R.id.noteAction)
        root.findViewById<View>(R.id.noteClose).setOnClickListener { hide() }

        when (verdict) {
            is Verdict.NoInternet -> {
                dot.background.mutate().setTint(res.getColor(R.color.amber, null))
                label.text = ctx.getString(R.string.note_label_network)
                title.text = ctx.getString(R.string.note_title_network, verdict.appName)
                body.text = ctx.getString(R.string.note_body_network)
                readings.text = row("internet", null)
                action.text = ctx.getString(R.string.note_action_network)
                action.setOnClickListener {
                    launch(Intent(Settings.ACTION_WIRELESS_SETTINGS))
                }
            }

            is Verdict.AppTrouble -> {
                val app = verdict.app
                val isSlow = verdict.appReading.slow
                dot.background.mutate().setTint(
                    res.getColor(if (isSlow) R.color.amber else R.color.accent, null)
                )
                label.text = "${app.name}  ·  ${app.category}".uppercase()
                title.text = ctx.getString(
                    if (isSlow) R.string.note_title_slow else R.string.note_title_down, app.name
                )

                val alt = verdict.alternative
                body.text = if (alt != null) {
                    ctx.getString(R.string.note_body_with_alt, app.name, alt.name)
                } else {
                    ctx.getString(R.string.note_body_no_alt, app.name)
                }

                readings.text = buildString {
                    append(row("internet", verdict.baseline.ms))
                    append('\n').append(row(app.name, verdict.appReading.ms, isSlow))
                    if (alt != null) append('\n').append(row(alt.name, verdict.alternativeReading?.ms))
                }

                if (alt != null && verdict.alternativeInstalled) {
                    action.text = ctx.getString(R.string.note_action_open, alt.name)
                    action.setOnClickListener {
                        ctx.packageManager.getLaunchIntentForPackage(alt.pkg)?.let { launch(it) }
                    }
                } else {
                    action.visibility = View.GONE
                }
            }

            is Verdict.Simulated -> {
                dot.background.mutate().setTint(res.getColor(R.color.amber, null))
                label.text = "${verdict.appName}  ·  NETWORK".uppercase()
                title.text = ctx.getString(R.string.note_title_low)
                body.text = ctx.getString(R.string.note_body_low, verdict.appName, verdict.altName)
                readings.visibility = View.GONE
                val altPkg = verdict.altPkg
                if (altPkg != null) {
                    action.text = ctx.getString(R.string.note_action_open, verdict.altName)
                    action.setOnClickListener {
                        ctx.packageManager.getLaunchIntentForPackage(altPkg)?.let { launch(it) }
                    }
                } else {
                    action.visibility = View.GONE
                }
            }

            is Verdict.Remote -> {
                dot.background.mutate().setTint(res.getColor(if (verdict.good) R.color.lime else R.color.coral, null))
                label.text = ctx.getString(R.string.remote_label)
                title.text = verdict.title
                body.text = verdict.body
                readings.visibility = View.GONE
                action.visibility = View.GONE
            }

            Verdict.AllFine -> Unit
        }
    }

    private fun row(name: String, ms: Long?, slow: Boolean = false): String {
        val value = when {
            ms == null -> "no reply"
            slow -> "%,d ms  slow".format(ms)
            else -> "%,d ms".format(ms)
        }
        return name.lowercase().padEnd(12) + value
    }

    private fun launch(intent: Intent) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(intent) }
        hide()
    }

    companion object {
        private const val SHOW_MS = 12_000L
    }
}
