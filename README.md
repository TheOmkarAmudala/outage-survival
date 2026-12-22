# Outage Survival
Autonomous Internet Outage Survival and Network Intelligence Simulator (AIOSNIS)

A small Android app. You pick apps from your phone. When you open one of them,
a short note slides up at the bottom of the screen:

> Low internet connection.
> PhonePe may not work properly right now. Please use another option like Google Pay.

## Get the APK
Every push to `main` builds a fresh test APK on GitHub. Download it from the
**Releases** page (the "Latest test build" release, file `outage-survival.apk`).
It's signed with the test key in `app/debug.keystore`, so each new build installs
over the previous one. Don't use that key for a Play Store release.

## Open and run
1. Open this folder in Android Studio (File > Open > `outage-survival`).
2. Let Gradle sync, then press Run with your phone connected (USB debugging on).
3. In the app: tap **Choose** and tick a few apps, allow **Usage access** and
   **Display over other apps**, then tap **Start watching**.
4. Open one of the apps you ticked. The note should appear within about 2 seconds.

**Show me a sample note** shows the note straight away, without starting anything.

## Screens
- **Main screen** (`MainActivity`): Start watching at the top, why the app exists, then setup.
- **Focus mode** (`FocusActivity`): important apps, the on/off switch, live status and today's data.
- **Choose apps** (`PickerActivity`): every app on the phone, with search and tick boxes.
- **Bottom note** (`BottomNote`): drawn over other apps, closes by itself after 12 seconds.

## Focus mode (v0.4)
Open **Focus mode** from the main screen. Mark the apps that matter (for example PhonePe
or IndiGo) and switch it on. Android asks once whether to allow the VPN.

When you open an important app, every other app's internet pauses, so nothing in the
background competes with it. Leave the app and everything comes back.

How: `FocusVpnService` is a VPN that never leaves the phone. Paused apps are routed into
it and their packets are dropped. The important apps, this app and Google's system
services (Play services, Play Store, phone, system UI) are never routed in.
`WatchService` notices which app is open and switches Focus on or off.

The Focus screen also shows today's data use per app (needs Usage access).

To turn it off: switch it off in the app, or Settings > VPN. Every app gets its
internet back at once.

Not included: exact per-app speed limits. That needs the app to forward every
packet itself, which is a much bigger job.

## Simulator link (v0.6)
The web outage simulator lives in `simulator/` and the relay that links it to phones in
`relay/`. On the simulator, create a room. In the app, open **Join the outage simulator**,
type the 4-digit room code (the address is filled in: https://aiosnis-simulator.onrender.com). Then:
- when a service in the phone's area breaks or comes back, the phone shows a note with the reason
- the simulator can give the phone priority, which switches Focus mode on
- the phone sends its live download and upload speed and its delay to the simulator

## Live speed (v0.5)
While the app is watching, its notification shows the phone's download speed, and the
status bar icon shows the number itself (for example "2.4 MB/s"). When Focus mode gives an
important app the internet, the notification shows that app's speed, what background apps
were using in the 10 seconds before, and the peak speed so far.

Android only shares per-app traffic for the app's own traffic, so this is the whole
phone's speed. While Focus mode is active, that's effectively the important app's speed,
because every other app is paused.

## Two modes
- **Simulator mode (on by default):** the note shows every time a chosen app opens.
  The suggested app is a similar one the person has installed (PhonePe -> Google Pay),
  otherwise another app they chose, otherwise a name from `Catalog.kt`.
- **Real check (simulator off):** first checks whether the phone can reach the internet,
  then times the app's server in milliseconds. No answer, or more than 1.5 seconds,
  counts as trouble. It then checks similar apps and suggests the fastest healthy one.
  Server addresses are known only for the apps in `Catalog.kt`; for other apps it can
  only tell whether your own connection is down.

## Files
| File | What it does |
|---|---|
| `MainActivity.kt` | Main screen and setup |
| `PickerActivity.kt` | App picker |
| `WatchService.kt` | Background service; checks the open app every 1.5 s |
| `BottomNote.kt` | The note over other apps |
| `Probe.kt` | Network timing and the decision (verdict) |
| `Catalog.kt` | Known apps, their categories and public addresses |
| `Prefs.kt` | Saved choices and the simulator note |

## Limits to know
- **Packet sniffing:** Android doesn't let one app read other apps' traffic. The only
  way is to run the app as a local VPN (`VpnService`), which is a bigger step.
  This version times requests to public addresses instead.
- **"Down for many users":** knowing that PhonePe is failing for lots of people needs a
  small server that collects reports from every phone. Not included yet.
- **What the real check measures:** the timing hits each company's public website,
  which can be up while its payment system is down.
- **Protected screens:** some banking and payment apps hide overlays on their own screens.
- **Play Store:** apps that use Usage access and overlays get a closer review.
- **iOS:** none of this is possible on iOS.

Not yet run on a real phone.
