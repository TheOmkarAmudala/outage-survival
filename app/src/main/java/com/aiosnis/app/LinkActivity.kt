package com.aiosnis.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast

/** Join a simulator room: type the relay address once, then the 4-digit room code. */
class LinkActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private lateinit var server: EditText
    private lateinit var code: EditText
    private lateinit var linkBtn: TextView
    private lateinit var linkState: TextView

    private val tick = object : Runnable {
        override fun run() {
            showState()
            main.postDelayed(this, 1000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_link)
        server = findViewById(R.id.linkServer)
        code = findViewById(R.id.linkCodeInput)
        linkBtn = findViewById(R.id.linkBtn)
        linkState = findViewById(R.id.linkState)

        server.setText(Prefs.linkServer(this).ifEmpty { getString(R.string.link_default_server) })
        code.setText(Prefs.linkCode(this))
        linkBtn.setOnClickListener { if (SimLink.linked(this)) disconnect() else connect() }
    }

    override fun onResume() {
        super.onResume()
        main.post(tick)
    }

    override fun onPause() {
        main.removeCallbacks(tick)
        super.onPause()
    }

    private fun connect() {
        var address = server.text.toString().trim().trimEnd('/')
        if (address.isNotEmpty() && !address.startsWith("http")) address = "https://$address"
        val room = code.text.toString().trim()
        if (address.isEmpty() || !Regex("\\d{4}").matches(room)) {
            Toast.makeText(this, R.string.link_bad_input, Toast.LENGTH_LONG).show()
            return
        }
        Prefs.setLink(this, address, room)
        SimLink.reset()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 9)
        }
        // The background service does the talking, once a second.
        if (!WatchService.running) startForegroundService(Intent(this, WatchService::class.java))
        showState()
    }

    private fun disconnect() {
        Prefs.setLink(this, Prefs.linkServer(this), "")
        SimLink.reset()
        showState()
    }

    private fun showState() {
        val linked = SimLink.linked(this)
        linkBtn.text = getString(if (linked) R.string.link_disconnect else R.string.link_connect)
        val err = SimLink.lastError
        val ago = (System.currentTimeMillis() - SimLink.lastOkAt) / 1000
        when {
            !linked -> {
                linkState.text = getString(R.string.link_state_off)
                linkState.setTextColor(getColor(R.color.muted))
            }
            err != null -> {
                linkState.text = err
                linkState.setTextColor(getColor(R.color.coral))
            }
            SimLink.lastOkAt == 0L -> {
                linkState.text = getString(R.string.link_state_joining)
                linkState.setTextColor(getColor(R.color.paper))
            }
            else -> {
                linkState.text = getString(
                    R.string.link_state_on, Prefs.linkCode(this), ago, SimLink.alertsReceived,
                    SpeedMeter.human(SpeedMeter.downBps),
                )
                linkState.setTextColor(getColor(R.color.lime))
            }
        }
    }
}
