package com.aiosnis.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.util.concurrent.Executors

/**
 * Runs in the background. Every 1.5 seconds it looks at which app is open.
 * When one of the chosen apps comes to the front, it shows the bottom note:
 * always in simulator mode, or only after a real check finds trouble.
 */
class WatchService : Service() {

    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var note: BottomNote

    private var lastPkg: String? = null
    private val lastWarned = HashMap<String, Long>()

    private lateinit var nm: NotificationManager
    private lateinit var openApp: PendingIntent

    /** Once a second: measure the speed and refresh the notification. */
    private val speedTick = object : Runnable {
        override fun run() {
            SpeedMeter.sample(FocusVpnService.activeApp)
            runCatching { nm.notify(NOTE_ID, speedNotification()) }
            main.postDelayed(this, 1000)
        }
    }

    private val linkWorker = Executors.newSingleThreadExecutor()
    @Volatile private var linkBusy = false

    /** Once a second: trade readings and events with the web simulator, if linked. */
    private val linkTick = object : Runnable {
        override fun run() {
            if (!linkBusy && SimLink.linked(this@WatchService)) {
                linkBusy = true
                linkWorker.execute {
                    val events = try { SimLink.poll(this@WatchService) } finally { linkBusy = false }
                    if (events.isNotEmpty()) main.post { events.forEach(::onSimEvent) }
                }
            }
            main.postDelayed(this, 1000)
        }
    }

    private fun onSimEvent(e: SimLink.Event) {
        when (e.type) {
            "alert" -> note.show(Verdict.Remote(e.title, e.body, e.title.contains(" back ")))
            "focus" -> {
                val ready = Prefs.important(this).isNotEmpty() && android.net.VpnService.prepare(this) == null
                if (e.on && !ready) {
                    note.show(Verdict.Remote(e.title, getString(R.string.focus_remote_setup), false))
                    return
                }
                Prefs.setFocus(this, e.on)
                if (!e.on) FocusVpnService.apply(this, null)
                note.show(Verdict.Remote(e.title, e.body, e.on))
            }
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            poll()
            main.postDelayed(this, POLL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        running = true
        note = BottomNote(applicationContext)
        goForeground()
        main.post(tick)
        main.post(speedTick)
        main.post(linkTick)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() {
        running = false
        main.removeCallbacks(tick)
        main.removeCallbacks(speedTick)
        main.removeCallbacks(linkTick)
        linkWorker.shutdownNow()
        note.hide()
        FocusVpnService.apply(this, null)
        worker.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun poll() {
        val pkg = ForegroundApp.current(this) ?: return
        if (pkg == lastPkg) return
        lastPkg = pkg

        // The person left the app the note was about, so take the note away.
        note.hide()

        // Focus mode: an important app gets the internet alone; any other app gives it back.
        if (Prefs.focus(this) && pkg != packageName) {
            FocusVpnService.apply(this, if (pkg in Prefs.important(this)) pkg else null)
        }

        if (pkg !in Prefs.chosen(this)) return
        val name = Apps.label(packageManager, pkg)

        // Simulator mode: show the note every time a chosen app opens.
        if (Prefs.simulator(this)) {
            note.show(Simulator.verdictFor(this, pkg, name))
            return
        }

        // Real check: at most one warning per app every few minutes.
        val now = System.currentTimeMillis()
        if (now - (lastWarned[pkg] ?: 0L) < QUIET_MS) return

        worker.execute {
            val known = Catalog.find(pkg)
            val verdict = if (known != null) Probe.check(known, packageManager) else Probe.checkInternetOnly(name)
            if (verdict is Verdict.AllFine) return@execute
            main.post {
                // Only speak up if they're still in that app.
                if (lastPkg == pkg) {
                    lastWarned[pkg] = System.currentTimeMillis()
                    note.show(verdict)
                }
            }
        }
    }

    private fun goForeground() {
        nm = getSystemService(NotificationManager::class.java)
        nm.deleteNotificationChannel(OLD_CHANNEL)
        // Low importance: shows in the status bar, never makes a sound.
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)
        )
        openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val n = speedNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTE_ID, n)
        }
    }

    /** The always-on notification: live speed, and in Focus mode what it freed up. */
    private fun speedNotification(): Notification {
        val down = SpeedMeter.downBps
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(Icon.createWithBitmap(SpeedMeter.icon(down)))
            .setContentIntent(openApp)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_STATUS)

        val active = FocusVpnService.activeApp
        if (active != null) {
            val name = Apps.label(packageManager, active)
            val paused = FocusVpnService.pausedLabels.size
            val before = SpeedMeter.human(SpeedMeter.beforeBps)
            builder
                .setContentTitle(getString(R.string.speed_title_focus, name, SpeedMeter.human(down)))
                .setContentText(getString(R.string.speed_text_focus, before, paused))
                .setStyle(
                    Notification.BigTextStyle().bigText(
                        getString(R.string.speed_big_focus, before, name, paused, SpeedMeter.human(SpeedMeter.peakBps))
                    )
                )
        } else {
            builder
                .setContentTitle(getString(R.string.speed_title, SpeedMeter.human(down), SpeedMeter.human(SpeedMeter.upBps)))
                .setContentText(
                    getString(if (Prefs.focus(this)) R.string.speed_text_waiting else R.string.watching_text)
                )
        }
        return builder.build()
    }

    companion object {
        @Volatile
        var running = false
            private set

        private const val CHANNEL = "speed"
        private const val OLD_CHANNEL = "watch"
        private const val NOTE_ID = 1
        private const val POLL_MS = 1500L

        /** Don't warn about the same app more than once in 3 minutes. */
        private const val QUIET_MS = 3 * 60_000L
    }
}
