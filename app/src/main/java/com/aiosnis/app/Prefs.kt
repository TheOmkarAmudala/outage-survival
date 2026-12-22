package com.aiosnis.app

import android.content.Context
import android.content.pm.PackageManager

/** The person's choices: which apps to watch, and whether to simulate or really check. */
object Prefs {
    private const val FILE = "aiosnis"
    private const val KEY_CHOSEN = "chosen"
    private const val KEY_SIMULATOR = "simulator"
    private const val KEY_IMPORTANT = "important"
    private const val KEY_FOCUS = "focus"
    private const val KEY_LINK_SERVER = "link_server"
    private const val KEY_LINK_CODE = "link_code"

    private fun sp(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun chosen(ctx: Context): Set<String> = sp(ctx).getStringSet(KEY_CHOSEN, emptySet()) ?: emptySet()

    fun setChosen(ctx: Context, pkgs: Set<String>) {
        // Always store a fresh copy: Android doesn't save changes made to the returned set.
        sp(ctx).edit().putStringSet(KEY_CHOSEN, HashSet(pkgs)).apply()
    }

    /** On by default: show the note every time a chosen app opens. */
    fun simulator(ctx: Context): Boolean = sp(ctx).getBoolean(KEY_SIMULATOR, true)

    fun setSimulator(ctx: Context, on: Boolean) {
        sp(ctx).edit().putBoolean(KEY_SIMULATOR, on).apply()
    }

    /** Focus mode: apps that get the whole internet while they're open. */
    fun important(ctx: Context): Set<String> = sp(ctx).getStringSet(KEY_IMPORTANT, emptySet()) ?: emptySet()

    fun setImportant(ctx: Context, pkgs: Set<String>) {
        sp(ctx).edit().putStringSet(KEY_IMPORTANT, HashSet(pkgs)).apply()
    }

    fun focus(ctx: Context): Boolean = sp(ctx).getBoolean(KEY_FOCUS, false)

    fun setFocus(ctx: Context, on: Boolean) {
        sp(ctx).edit().putBoolean(KEY_FOCUS, on).apply()
    }

    /** Simulator link: the relay's address and the room code (empty when not linked). */
    fun linkServer(ctx: Context): String = sp(ctx).getString(KEY_LINK_SERVER, "") ?: ""
    fun linkCode(ctx: Context): String = sp(ctx).getString(KEY_LINK_CODE, "") ?: ""

    fun setLink(ctx: Context, server: String, code: String) {
        sp(ctx).edit().putString(KEY_LINK_SERVER, server).putString(KEY_LINK_CODE, code).apply()
    }
}

object Apps {
    fun label(pm: PackageManager, pkg: String): String =
        runCatching { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() }
            .getOrDefault(pkg)
}

/** Builds the "low internet" note shown in simulator mode. */
object Simulator {

    fun verdictFor(ctx: Context, pkg: String, name: String): Verdict.Simulated {
        val pm = ctx.packageManager
        val known = Catalog.find(pkg)
        val sameKind = known?.let { Catalog.alternativesTo(it) }.orEmpty()

        // 1. A similar app they already have (PhonePe -> Google Pay).
        sameKind.filter { Probe.isInstalled(pm, it.pkg) }.randomOrNull()?.let {
            return Verdict.Simulated(name, it.name, it.pkg)
        }

        // 2. Another app they chose to watch.
        Prefs.chosen(ctx).filter { it != pkg && Probe.isInstalled(pm, it) }.randomOrNull()?.let {
            return Verdict.Simulated(name, Apps.label(pm, it), it)
        }

        // 3. Any name from the catalog, just to fill the sentence.
        val any = sameKind.randomOrNull() ?: Catalog.apps.filter { it.pkg != pkg }.random()
        return Verdict.Simulated(name, any.name, if (Probe.isInstalled(pm, any.pkg)) any.pkg else null)
    }
}
