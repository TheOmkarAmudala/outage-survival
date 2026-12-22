package com.aiosnis.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

/** Focus mode: pick important apps, switch it on, and see what's happening right now. */
class FocusActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())

    private lateinit var focusSwitch: Switch
    private lateinit var focusState: TextView
    private lateinit var focusLive: TextView
    private lateinit var focusPaused: TextView
    private lateinit var focusSpeed: TextView
    private lateinit var importantState: TextView
    private lateinit var importantBtn: TextView
    private lateinit var usageList: LinearLayout
    private lateinit var usageTotal: TextView

    private var settingSwitch = false

    private val liveTick = object : Runnable {
        override fun run() {
            showLive()
            main.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_focus)

        focusSwitch = findViewById(R.id.focusSwitch)
        focusState = findViewById(R.id.focusState)
        focusLive = findViewById(R.id.focusLive)
        focusPaused = findViewById(R.id.focusPaused)
        focusSpeed = findViewById(R.id.focusSpeed)
        importantState = findViewById(R.id.importantState)
        importantBtn = findViewById(R.id.importantBtn)
        usageList = findViewById(R.id.usageList)
        usageTotal = findViewById(R.id.usageTotal)

        importantBtn.setOnClickListener {
            startActivity(
                Intent(this, PickerActivity::class.java)
                    .putExtra(PickerActivity.EXTRA_MODE, PickerActivity.MODE_IMPORTANT)
            )
        }
        focusSwitch.setOnCheckedChangeListener { _, on ->
            if (settingSwitch) return@setOnCheckedChangeListener
            if (on) turnOn() else turnOff()
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
        showUsage()
        main.post(liveTick)
    }

    override fun onPause() {
        main.removeCallbacks(liveTick)
        super.onPause()
    }

    @Deprecated("Uses the platform result callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_VPN) return
        if (resultCode == RESULT_OK) {
            enable()
        } else {
            setSwitch(false)
            Toast.makeText(this, R.string.focus_needs_vpn, Toast.LENGTH_LONG).show()
        }
    }

    private fun turnOn() {
        if (Prefs.important(this).isEmpty()) {
            setSwitch(false)
            Toast.makeText(this, R.string.focus_needs_important, Toast.LENGTH_LONG).show()
            return
        }
        if (!Perms.hasUsageAccess(this)) {
            setSwitch(false)
            Toast.makeText(this, R.string.focus_needs_usage, Toast.LENGTH_LONG).show()
            startActivity(Perms.usageAccessScreen())
            return
        }
        // Android shows its own "allow this VPN?" dialog the first time.
        val consent = VpnService.prepare(this)
        if (consent != null) {
            @Suppress("DEPRECATION")
            startActivityForResult(consent, REQ_VPN)
            return
        }
        enable()
    }

    private fun enable() {
        Prefs.setFocus(this, true)
        // The live speed shows in the notification bar.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFY)
        }
        // The watcher notices when an important app opens.
        if (!WatchService.running) startForegroundService(Intent(this, WatchService::class.java))
        refresh()
    }

    private fun turnOff() {
        Prefs.setFocus(this, false)
        FocusVpnService.apply(this, null)
        refresh()
    }

    private fun setSwitch(on: Boolean) {
        settingSwitch = true
        focusSwitch.isChecked = on
        settingSwitch = false
    }

    private fun refresh() {
        val on = Prefs.focus(this)
        setSwitch(on)
        focusState.text = getString(if (on) R.string.focus_on else R.string.focus_off)
        focusState.setTextColor(getColor(if (on) R.color.lime else R.color.muted))

        val important = Prefs.important(this)
        if (important.isEmpty()) {
            importantState.text = getString(R.string.apps_none)
            importantState.setTextColor(getColor(R.color.accent))
            importantBtn.text = getString(R.string.choose)
        } else {
            val names = important.map { Apps.label(packageManager, it) }.sorted().joinToString(", ")
            importantState.text = getString(R.string.apps_some, important.size, names)
            importantState.setTextColor(getColor(R.color.muted))
            importantBtn.text = getString(R.string.change)
        }
        showLive()
    }

    private fun showLive() {
        val active = FocusVpnService.activeApp
        val paused = FocusVpnService.pausedLabels
        showSpeed(active)
        when {
            !Prefs.focus(this) -> {
                focusLive.text = getString(R.string.focus_live_off)
                focusLive.setTextColor(getColor(R.color.muted))
                focusPaused.text = getString(R.string.focus_paused_off)
            }
            active == null -> {
                focusLive.text = getString(R.string.focus_live_waiting)
                focusLive.setTextColor(getColor(R.color.paper))
                focusPaused.text = getString(R.string.focus_paused_waiting)
            }
            else -> {
                focusLive.text = getString(R.string.focus_live_active, Apps.label(packageManager, active))
                focusLive.setTextColor(getColor(R.color.lime))
                val shown = paused.take(6).joinToString(", ")
                val more = if (paused.size > 6) getString(R.string.focus_and_more, paused.size - 6) else ""
                focusPaused.text = getString(R.string.focus_paused_list, paused.size, shown + more)
            }
        }
    }

    private fun showSpeed(active: String?) {
        if (!WatchService.running) {
            focusSpeed.visibility = View.GONE
            return
        }
        focusSpeed.visibility = View.VISIBLE
        val now = SpeedMeter.human(SpeedMeter.downBps)
        focusSpeed.text = if (active != null) {
            getString(R.string.focus_speed_active, now, SpeedMeter.human(SpeedMeter.beforeBps))
        } else {
            getString(R.string.focus_speed_idle, now)
        }
    }

    private fun showUsage() {
        Thread {
            val today = Usage.today(this)
            runOnUiThread { renderUsage(today) }
        }.start()
    }

    private fun renderUsage(today: Usage.Today?) {
        usageList.removeAllViews()
        if (today == null || today.rows.isEmpty()) {
            usageTotal.text = getString(R.string.usage_none)
            return
        }
        usageTotal.text = getString(R.string.usage_total, Usage.human(today.mobile), Usage.human(today.wifi))

        val max = today.rows.maxOf { it.bytes }.coerceAtLeast(1L)
        val dp = resources.displayMetrics.density
        for (row in today.rows) {
            val item = layoutInflater.inflate(R.layout.row_usage, usageList, false)
            item.findViewById<TextView>(R.id.usageLabel).text = row.label
            item.findViewById<TextView>(R.id.usageAmount).text = Usage.human(row.bytes)

            // The bar is two weighted halves: filled lime, then empty track.
            val fill = item.findViewById<View>(R.id.usageFill)
            val rest = item.findViewById<View>(R.id.usageRest)
            val share = (row.bytes.toFloat() / max).coerceIn(0.03f, 1f)
            (fill.layoutParams as LinearLayout.LayoutParams).weight = share
            (rest.layoutParams as LinearLayout.LayoutParams).weight = 1f - share
            item.minimumHeight = (44 * dp).toInt()
            usageList.addView(item)
        }
    }

    companion object {
        private const val REQ_VPN = 41
        private const val REQ_NOTIFY = 42
    }
}
