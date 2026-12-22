package com.aiosnis.app

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

/** The main screen: why the app exists, what it does, and the setup at the end. */
class MainActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private var demoNote: BottomNote? = null

    private lateinit var appsState: TextView
    private lateinit var appsBtn: TextView
    private lateinit var usageState: TextView
    private lateinit var usageBtn: TextView
    private lateinit var overlayState: TextView
    private lateinit var overlayBtn: TextView
    private lateinit var simSwitch: Switch
    private lateinit var simState: TextView
    private lateinit var startBtn: TextView
    private lateinit var statusLine: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        appsState = findViewById(R.id.appsState)
        appsBtn = findViewById(R.id.appsBtn)
        usageState = findViewById(R.id.usageState)
        usageBtn = findViewById(R.id.usageBtn)
        overlayState = findViewById(R.id.overlayState)
        overlayBtn = findViewById(R.id.overlayBtn)
        simSwitch = findViewById(R.id.simSwitch)
        simState = findViewById(R.id.simState)
        startBtn = findViewById(R.id.startBtn)
        statusLine = findViewById(R.id.statusLine)

        findViewById<TextView>(R.id.headline).text = headline()
        findViewById<View>(R.id.ticker).isSelected = true // starts the marquee
        if (savedInstanceState == null) reveal(findViewById(R.id.content))

        findViewById<TextView>(R.id.watchList).text =
            getString(R.string.watch_list, Catalog.apps.joinToString(", ") { it.name })

        appsBtn.setOnClickListener { startActivity(Intent(this, PickerActivity::class.java)) }
        usageBtn.setOnClickListener { open(Perms.usageAccessScreen()) }
        overlayBtn.setOnClickListener { open(Perms.overlayScreen(this)) }
        simSwitch.setOnCheckedChangeListener { _, on ->
            Prefs.setSimulator(this, on)
            simState.text = getString(if (on) R.string.sim_on else R.string.sim_off)
        }
        startBtn.setOnClickListener { toggleWatching() }
        findViewById<View>(R.id.demoBtn).setOnClickListener { showDemo() }
        findViewById<View>(R.id.focusCard).setOnClickListener {
            startActivity(Intent(this, FocusActivity::class.java))
        }
        findViewById<View>(R.id.linkCard).setOnClickListener {
            startActivity(Intent(this, LinkActivity::class.java))
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun onDestroy() {
        demoNote?.hide()
        super.onDestroy()
    }

    /** "Is it me," in big condensed type, "or is it" small and lime, "them?" in coral serif. */
    private fun headline(): CharSequence {
        val sb = SpannableStringBuilder()
        fun add(text: String, vararg spans: Any) {
            val start = sb.length
            sb.append(text)
            spans.forEach { sb.setSpan(it, start, sb.length, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE) }
        }
        add(getString(R.string.headline_a))
        add(
            getString(R.string.headline_b),
            TypefaceSpan("monospace"), RelativeSizeSpan(0.4f), ForegroundColorSpan(getColor(R.color.lime)),
        )
        add(
            getString(R.string.headline_c),
            TypefaceSpan("serif"), StyleSpan(Typeface.BOLD_ITALIC),
            RelativeSizeSpan(1.1f), ForegroundColorSpan(getColor(R.color.coral)),
        )
        return sb
    }

    /** Blocks slide up one after another when the screen opens. */
    private fun reveal(group: ViewGroup) {
        val lift = 36 * resources.displayMetrics.density
        for (i in 0 until group.childCount) {
            val child = group.getChildAt(i)
            child.alpha = 0f
            child.translationY = lift
            child.animate()
                .alpha(1f)
                .translationY(0f)
                .setStartDelay(60L * i)
                .setDuration(420)
                .setInterpolator(DecelerateInterpolator(2f))
                .start()
        }
    }

    private fun refresh() {
        // Apps
        val chosen = Prefs.chosen(this)
        if (chosen.isEmpty()) {
            appsState.text = getString(R.string.apps_none)
            appsState.setTextColor(getColor(R.color.accent))
            appsBtn.text = getString(R.string.choose)
        } else {
            val names = chosen.map { Apps.label(packageManager, it) }.sorted().joinToString(", ")
            appsState.text = getString(R.string.apps_some, chosen.size, names)
            appsState.setTextColor(getColor(R.color.muted))
            appsBtn.text = getString(R.string.change)
        }

        // Permissions
        val usage = Perms.hasUsageAccess(this)
        val overlay = Perms.hasOverlay(this)
        setState(usageState, usageBtn, usage)
        setState(overlayState, overlayBtn, overlay)

        // Simulator
        val sim = Prefs.simulator(this)
        simSwitch.isChecked = sim
        simState.text = getString(if (sim) R.string.sim_on else R.string.sim_off)

        // Start button
        val ready = usage && overlay && chosen.isNotEmpty()
        startBtn.alpha = if (ready || WatchService.running) 1f else 0.6f
        startBtn.text = getString(if (WatchService.running) R.string.stop else R.string.start)

        findViewById<TextView>(R.id.focusCardState).text = getString(
            when {
                FocusVpnService.activeApp != null -> R.string.focus_card_active
                Prefs.focus(this) -> R.string.focus_card_on
                else -> R.string.focus_card_off
            }
        )

        findViewById<TextView>(R.id.linkCardState).text =
            if (SimLink.linked(this)) getString(R.string.link_card_on, Prefs.linkCode(this))
            else getString(R.string.link_card_off)

        statusLine.text = getString(
            when {
                WatchService.running -> R.string.status_running
                chosen.isEmpty() -> R.string.status_needs_apps
                !usage || !overlay -> R.string.status_needs_perms
                else -> R.string.status_ready
            }
        )
    }

    private fun setState(state: TextView, button: TextView, allowed: Boolean) {
        state.text = getString(if (allowed) R.string.allowed else R.string.not_allowed)
        state.setTextColor(getColor(if (allowed) R.color.ok else R.color.accent))
        button.visibility = if (allowed) View.GONE else View.VISIBLE
    }

    private fun toggleWatching() {
        val intent = Intent(this, WatchService::class.java)
        val ready = Perms.hasUsageAccess(this) && Perms.hasOverlay(this) && Prefs.chosen(this).isNotEmpty()
        if (!WatchService.running && !ready) {
            // The button sits at the top, so take them down to the setup steps.
            Toast.makeText(this, R.string.finish_setup_first, Toast.LENGTH_SHORT).show()
            val scroll = findViewById<ScrollView>(R.id.scroll)
            val setup = findViewById<View>(R.id.setup)
            scroll.smoothScrollTo(0, setup.top + (setup.parent as View).top)
            return
        }
        if (WatchService.running) {
            stopService(intent)
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7)
            }
            startForegroundService(intent)
        }
        main.postDelayed({ refresh() }, 300)
    }

    private fun showDemo() {
        if (!Perms.hasOverlay(this)) {
            Toast.makeText(this, R.string.demo_needs_overlay, Toast.LENGTH_LONG).show()
            open(Perms.overlayScreen(this))
            return
        }
        val note = demoNote ?: BottomNote(applicationContext).also { demoNote = it }
        note.show(Verdict.demo())
    }

    private fun open(intent: Intent) {
        try {
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_SETTINGS))
        }
    }
}
