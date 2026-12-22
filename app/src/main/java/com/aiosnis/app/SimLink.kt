package com.aiosnis.app

import android.content.Context
import android.os.Build
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Link to the web simulator through the relay. Once a second the phone sends
 * its live speed and delay, and gets back anything the simulator sent:
 * outage alerts for its area, or Focus mode on/off.
 */
object SimLink {

    data class Event(val type: String, val title: String, val body: String, val on: Boolean)

    @Volatile var lastOkAt = 0L
        private set
    @Volatile var lastError: String? = null
        private set
    @Volatile var alertsReceived = 0
        private set

    private var lastSeq = 0
    private var lastLatency: Double? = null
    private var latencyAt = 0L
    private var linkedTo = ""

    fun linked(ctx: Context): Boolean = Prefs.linkCode(ctx).isNotEmpty() && Prefs.linkServer(ctx).isNotEmpty()

    /** Called once a second on a background thread. Returns new events for the main thread. */
    fun poll(ctx: Context): List<Event> {
        val server = Prefs.linkServer(ctx).trimEnd('/')
        val code = Prefs.linkCode(ctx)
        if (server.isEmpty() || code.isEmpty()) return emptyList()

        // A new room starts from its first event.
        val key = "$server|$code"
        if (key != linkedTo) { linkedTo = key; lastSeq = 0; alertsReceived = 0 }

        // Measure delay to the internet every 5 seconds.
        val now = SystemClock.elapsedRealtime()
        if (now - latencyAt > 5000) {
            latencyAt = now
            lastLatency = Probe.hit("www.gstatic.com", "/generate_204").ms?.toDouble()
        }

        val body = JSONObject()
            .put("down", SpeedMeter.downBps.toDouble())
            .put("up", SpeedMeter.upBps.toDouble())
            .put("name", Build.MODEL ?: "Android phone")
            .put("focus", Prefs.focus(ctx))
        lastLatency?.let { body.put("lat", it) }
        FocusVpnService.activeApp?.let { body.put("active", Apps.label(ctx.packageManager, it)) }

        return try {
            val conn = URL("$server/api/room/$code/phone?since=$lastSeq").openConnection() as HttpURLConnection
            conn.connectTimeout = 4000
            conn.readTimeout = 4000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = conn.responseCode
            if (status == 404) {
                conn.disconnect()
                lastError = "Room $code wasn't found. Check the code on the simulator."
                return emptyList()
            }
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val json = JSONObject(text)
            val events = json.optJSONArray("events")
            val out = mutableListOf<Event>()
            if (events != null) for (i in 0 until events.length()) {
                val e = events.getJSONObject(i)
                out += Event(
                    type = e.optString("type"),
                    title = e.optString("title"),
                    body = e.optString("body"),
                    on = e.optBoolean("on"),
                )
            }
            lastSeq = json.optInt("last", lastSeq)
            lastOkAt = System.currentTimeMillis()
            lastError = null
            alertsReceived += out.count { it.type == "alert" }
            out
        } catch (e: Exception) {
            lastError = "Can't reach the relay right now."
            emptyList()
        }
    }

    fun reset() {
        linkedTo = ""
        lastOkAt = 0L
        lastError = null
    }
}
