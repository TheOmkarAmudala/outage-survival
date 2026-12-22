plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.aiosnis.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.aiosnis.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 7
        versionName = "0.6.1"
    }

    // Test key only (the standard Android debug password). Keeping it in the repo means
    // every build is signed the same way, so a new APK installs over the old one.
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

// No libraries on purpose: plain Android views keep the app small and the build simple.
dependencies {
}
