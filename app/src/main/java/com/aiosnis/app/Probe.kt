package com.aiosnis.app

import android.content.pm.PackageManager
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** One timed request. `ms` is null when nothing came back. */
data class Reading(val host: String, val ms: Long?, val code: Int?) {
    val answered: Boolean get() = ms != null && code != null && code < 500
    val slow: Boolean get() = answered && (ms ?: 0) > Probe.SLOW_MS
    val healthy: Boolean get() = answered && !slow
}

sealed class Verdict {
    /** The phone itself can't reach the internet. */
    data class NoInternet(val appName: String) : Verdict()

    /** The internet works, but this app's servers are slow or silent. */
    data class AppTrouble(
        val app: WatchedApp,
        val appReading: Reading,
        val baseline: Reading,
        val alternative: WatchedApp?,
        val alternativeReading: Reading?,
        val alternativeInstalled: Boolean,
    ) : Verdict()

    /** Simulator mode: always says the connection is low and suggests another app. */
    data class Simulated(val appName: String, val altName: String, val altPkg: String?) : Verdict()

    /** A message from the linked web simulator. */
    data class Remote(val title: String, val body: String, val good: Boolean) : Verdict()

    object AllFine : Verdict()

    companion object {
        /** The sample note for the demo button. */
        fun demo(): Verdict = Simulated("PhonePe", "super.money", null)
    }
}

object Probe {

    /** Above this many milliseconds we call a server slow. */
    const val SLOW_MS = 1500L
    private const val TIMEOUT_MS = 3000

    /** Neutral servers that are almost never down. If both fail, it's the phone's network. */
    private val baselines = listOf(
        "www.gstatic.com" to "/generate_204",
        "one.one.one.one" to "/",
    )

    private val pool = Executors.newFixedThreadPool(4)

    fun hit(host: String, path: String = "/"): Reading {
        val start = SystemClock.elapsedRealtime()
        return try {
            val conn = URL("https://$host$path").openConnection() as HttpURLConnection
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            conn.requestMethod = "HEAD"
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) OutageSurvival/0.1")
            val code = conn.responseCode
            conn.disconnect()
            Reading(host, SystemClock.elapsedRealtime() - start, code)
        } catch (e: Exception) {
            Reading(host, null, null)
        }
    }

    private fun baseline(): Reading? {
        for ((host, path) in baselines) {
            val r = hit(host, path)
            if (r.answered) return r
        }
        return null
    }

    /** Runs on a background thread. Never call it from the main thread. */
    fun check(app: WatchedApp, pm: PackageManager): Verdict {
        val base = baseline() ?: return Verdict.NoInternet(app.name)

        // Ask twice before blaming the app: one slow answer can be bad luck.
        var reading = hit(app.host)
        if (!reading.healthy) reading = hit(app.host)
        if (reading.healthy) return Verdict.AllFine

        val alternatives = Catalog.alternativesTo(app)
        val readings = pool
            .invokeAll(alternatives.map { alt -> Callable { alt to hit(alt.host) } }, 8, TimeUnit.SECONDS)
            .mapNotNull { f -> runCatching { f.get() }.getOrNull() }
            .filter { (_, r) -> r.healthy }

        // Prefer an app the person already has, then the fastest one.
        val best = readings.sortedWith(
            compareBy<Pair<WatchedApp, Reading>>({ (alt, _) -> if (isInstalled(pm, alt.pkg)) 0 else 1 })
                .thenBy { (_, r) -> r.ms ?: Long.MAX_VALUE }
        ).firstOrNull()

        return Verdict.AppTrouble(
            app = app,
            appReading = reading,
            baseline = base,
            alternative = best?.first,
            alternativeReading = best?.second,
            alternativeInstalled = best?.let { isInstalled(pm, it.first.pkg) } ?: false,
        )
    }

    /** For apps we don't know the servers of: we can only tell whether the phone is online. */
    fun checkInternetOnly(appName: String): Verdict =
        if (baseline() == null) Verdict.NoInternet(appName) else Verdict.AllFine

    fun isInstalled(pm: PackageManager, pkg: String): Boolean =
        pm.getLaunchIntentForPackage(pkg) != null
}
