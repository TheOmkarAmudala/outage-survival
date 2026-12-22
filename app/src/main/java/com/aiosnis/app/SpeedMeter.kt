package com.aiosnis.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.TrafficStats
import android.os.SystemClock

/**
 * Measures the phone's total internet speed once a second.
 *
 * Android only shares per-app traffic for our own app, so this is the whole
 * phone's speed. While Focus mode is active that's effectively the important
 * app's speed, because every other app is paused.
 */
object SpeedMeter {

    @Volatile var downBps = 0L
        private set
    @Volatile var upBps = 0L
        private set

    /** Average download speed of the background apps in the ~10 s before Focus kicked in. */
    @Volatile var beforeBps = 0L
        private set

    /** Fastest download speed seen since Focus kicked in. */
    @Volatile var peakBps = 0L
        private set

    private var focusApp: String? = null
    private val recent = ArrayDeque<Long>()
    private var lastRx = -1L
    private var lastTx = -1L
    private var lastAt = 0L

    /** Call once a second with the app that currently has Focus, or null. */
    @Synchronized
    fun sample(activeApp: String?) {
        val rx = TrafficStats.getTotalRxBytes()
        val tx = TrafficStats.getTotalTxBytes()
        val now = SystemClock.elapsedRealtime()
        if (rx < 0 || tx < 0) return // not supported on this phone

        if (lastRx >= 0) {
            val ms = (now - lastAt).coerceAtLeast(1L)
            downBps = (rx - lastRx).coerceAtLeast(0L) * 1000 / ms
            upBps = (tx - lastTx).coerceAtLeast(0L) * 1000 / ms
        }
        lastRx = rx
        lastTx = tx
        lastAt = now

        if (activeApp != focusApp) {
            if (activeApp != null) {
                // Focus just started: remember what everything else was using.
                beforeBps = if (recent.isEmpty()) 0L else recent.takeLast(10).average().toLong()
                peakBps = 0L
            }
            focusApp = activeApp
        }

        if (activeApp != null) {
            peakBps = maxOf(peakBps, downBps)
        } else {
            recent.addLast(downBps)
            while (recent.size > 15) recent.removeFirst()
        }
    }

    fun human(bps: Long): String = when {
        bps >= 1L shl 20 -> "%.1f MB/s".format(bps / (1L shl 20).toDouble())
        bps >= 1L shl 10 -> "%d KB/s".format(bps / (1L shl 10))
        else -> "$bps B/s"
    }

    /**
     * A status-bar icon with the speed written in it, like "2.4" over "MB/s".
     * Android tints status-bar icons itself, so we only draw white on clear.
     */
    fun icon(bps: Long): Bitmap {
        val (number, unit) = when {
            bps >= 10L shl 20 -> "%d".format(bps shr 20) to "MB/s"
            bps >= 1L shl 20 -> "%.1f".format(bps / (1L shl 20).toDouble()) to "MB/s"
            else -> "%d".format(bps shr 10) to "KB/s"
        }
        val size = 96
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create("sans-serif-condensed", Typeface.BOLD)
        }

        paint.textSize = 62f
        val w = paint.measureText(number)
        if (w > size - 4) paint.textSize = 62f * (size - 4) / w
        canvas.drawText(number, size / 2f, 58f, paint)

        paint.textSize = 30f
        paint.typeface = Typeface.create("sans-serif", Typeface.BOLD)
        canvas.drawText(unit, size / 2f, 90f, paint)
        return bmp
    }
}
