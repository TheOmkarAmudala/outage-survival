package com.aiosnis.app

/**
 * The apps we keep an eye on. `host` is the public address we time to see
 * whether that company's servers are answering. Apps in the same category
 * stand in for each other when one is down.
 */
data class WatchedApp(
    val pkg: String,
    val name: String,
    val category: String,
    val host: String,
)

object Catalog {

    val apps = listOf(
        WatchedApp("com.phonepe.app", "PhonePe", "UPI", "www.phonepe.com"),
        WatchedApp("com.google.android.apps.nbu.paisa.user", "Google Pay", "UPI", "pay.google.com"),
        WatchedApp("net.one97.paytm", "Paytm", "UPI", "paytm.com"),
        WatchedApp("in.org.npci.upiapp", "BHIM", "UPI", "www.bhimupi.org.in"),
        WatchedApp("money.super.payments", "super.money", "UPI", "super.money"),
        WatchedApp("com.naviapp", "Navi", "UPI", "navi.com"),

        WatchedApp("in.goindigo.android", "IndiGo", "Travel", "www.goindigo.in"),
        WatchedApp("com.makemytrip", "MakeMyTrip", "Travel", "www.makemytrip.com"),

        WatchedApp("in.swiggy.android", "Swiggy", "Food", "www.swiggy.com"),
        WatchedApp("com.application.zomato", "Zomato", "Food", "www.zomato.com"),
    )

    private val byPkg = apps.associateBy { it.pkg }

    fun find(pkg: String): WatchedApp? = byPkg[pkg]

    fun byName(name: String): WatchedApp = apps.first { it.name == name }

    fun alternativesTo(app: WatchedApp): List<WatchedApp> =
        apps.filter { it.category == app.category && it.pkg != app.pkg }
}
