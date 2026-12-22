package com.aiosnis.app

import android.app.usage.NetworkStats
import android.app.usage.NetworkStatsManager
import android.content.Context
import android.net.ConnectivityManager
import java.util.Calendar

/** Today's data use, per app, for the Focus dashboard. Needs Usage access. */
object Usage {

    data class Row(val label: String, val bytes: Long)
    data class Today(val rows: List<Row>, val mobile: Long, val wifi: Long)

    fun today(ctx: Context, top: Int = 6): Today? {
        val nsm = ctx.getSystemService(Context.NETWORK_STATS_SERVICE) as NetworkStatsManager
        val start = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val end = System.currentTimeMillis()

        val perUid = HashMap<Int, Long>()
        var mobile = 0L
        var wifi = 0L
        var anyRead = false

        @Suppress("DEPRECATION")
        val types = listOf(ConnectivityManager.TYPE_MOBILE, ConnectivityManager.TYPE_WIFI)
        for (type in types) {
            val stats = try {
                nsm.querySummary(type, null, start, end)
            } catch (e: Exception) {
                null
            } ?: continue
            anyRead = true
            val b = NetworkStats.Bucket()
            while (stats.hasNextBucket()) {
                stats.getNextBucket(b)
                val bytes = b.rxBytes + b.txBytes
                @Suppress("DEPRECATION")
                if (type == ConnectivityManager.TYPE_MOBILE) mobile += bytes else wifi += bytes
                if (b.uid >= 0) perUid[b.uid] = (perUid[b.uid] ?: 0L) + bytes
            }
            stats.close()
        }
        if (!anyRead) return null

        val pm = ctx.packageManager
        val rows = perUid.entries
            .sortedByDescending { it.value }
            .mapNotNull { (uid, bytes) ->
                val pkg = pm.getPackagesForUid(uid)?.firstOrNull() ?: return@mapNotNull null
                if (pkg == ctx.packageName || bytes <= 0) null else Row(Apps.label(pm, pkg), bytes)
            }
            .take(top)
        return Today(rows, mobile, wifi)
    }

    fun human(bytes: Long): String = when {
        bytes >= 1L shl 30 -> "%.1f GB".format(bytes / (1L shl 30).toDouble())
        bytes >= 1L shl 20 -> "%.1f MB".format(bytes / (1L shl 20).toDouble())
        bytes >= 1L shl 10 -> "%d KB".format(bytes / (1L shl 10))
        else -> "$bytes B"
    }
}
