package com.aiosnis.app

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import java.io.FileInputStream

/**
 * Focus mode. A VPN that lives only on the phone: every app we route into it
 * loses its internet, because we read its packets and throw them away.
 * The important app, this app and Google's system services are never routed
 * in, so they keep the whole connection to themselves.
 *
 * Closing the interface gives every app its internet back at once.
 */
class FocusVpnService : VpnService() {

    private var iface: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val important = intent?.getStringExtra(EXTRA_APP)
        if (important == null) {
            close()
            stopSelf()
        } else {
            pauseOthers(important)
        }
        return START_NOT_STICKY
    }

    private fun pauseOthers(important: String) {
        val keep = Prefs.important(this) + packageName + ALWAYS_ONLINE
        val targets = launcherApps(this).filter { it !in keep }

        val builder = Builder()
            .setSession(getString(R.string.vpn_session))
            .addAddress("10.111.0.1", 32)
            .addRoute("0.0.0.0", 0)
            .addAddress("fd00:111::1", 128)
            .addRoute("::", 0)

        // Only the apps added here go through the VPN. Everyone else is untouched.
        val paused = targets.filter { pkg -> runCatching { builder.addAllowedApplication(pkg) }.isSuccess }
        if (paused.isEmpty()) {
            close()
            return
        }

        val fresh = try {
            builder.establish()
        } catch (e: Exception) {
            null
        } ?: run {
            close()
            return
        }

        val old = iface
        iface = fresh
        runCatching { old?.close() }
        drain(fresh)

        activeApp = important
        pausedLabels = paused.map { Apps.label(packageManager, it) }.sorted()
    }

    /** Reads and drops every packet the paused apps send, until this interface is closed. */
    private fun drain(fd: ParcelFileDescriptor) {
        Thread {
            val input = FileInputStream(fd.fileDescriptor)
            val buf = ByteArray(32_767)
            try {
                while (iface === fd) {
                    if (input.read(buf) <= 0) Thread.sleep(100)
                }
            } catch (e: Exception) {
                // Interface closed: nothing left to drop.
            }
        }.apply { isDaemon = true; name = "focus-drain" }.start()
    }

    private fun close() {
        val old = iface
        iface = null
        runCatching { old?.close() }
        activeApp = null
        pausedLabels = emptyList()
    }

    /** The person turned the VPN off in Settings, or another VPN took over. */
    override fun onRevoke() {
        close()
        Prefs.setFocus(this, false)
        stopSelf()
        super.onRevoke()
    }

    override fun onDestroy() {
        close()
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_APP = "important_app"

        /** Kept online so calls, notifications and the Play Store keep working. */
        private val ALWAYS_ONLINE = setOf(
            "com.google.android.gms",
            "com.google.android.gsf",
            "com.android.vending",
            "com.android.phone",
            "com.android.systemui",
        )

        /** The important app that has the internet to itself right now, if any. */
        @Volatile
        var activeApp: String? = null
            private set

        /** Names of the apps whose internet is paused right now. */
        @Volatile
        var pausedLabels: List<String> = emptyList()
            private set

        /** Give [important] the internet alone, or pass null to give every app its internet back. */
        fun apply(ctx: Context, important: String?) {
            if (important == activeApp) return
            // Without the person's VPN consent we can't do anything.
            if (important != null && prepare(ctx) != null) return
            runCatching {
                ctx.startService(Intent(ctx, FocusVpnService::class.java).putExtra(EXTRA_APP, important))
            }
        }

        fun launcherApps(ctx: Context): List<String> {
            val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            return ctx.packageManager.queryIntentActivities(launcher, 0)
                .map { it.activityInfo.packageName }
                .distinct()
        }
    }
}
