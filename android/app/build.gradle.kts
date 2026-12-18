plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Push needs the Firebase project's file, which is not in the repo; without it the app builds, with no push.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")

android {
    namespace = "com.techomato.connect"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "com.techomato.connect"
        minSdk = 26
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        targetSdk = 37
        // The release workflow sets these from the tag and the run number; a local build keeps the defaults.
        versionCode = System.getenv("VERSION_CODE")?.toInt() ?: 1
        versionName = System.getenv("VERSION_NAME")?.removePrefix("v") ?: "0.1.0"
    }
    // Release signing comes from the environment, so no key or password is in the repo; without it the release build is unsigned.
    val keystore = System.getenv("RELEASE_KEYSTORE")
    if (keystore != null) signingConfigs.create("release") {
        storeFile = file(keystore)
        storePassword = System.getenv("RELEASE_STORE_PASSWORD")
        keyAlias = System.getenv("RELEASE_KEY_ALIAS")
        keyPassword = System.getenv("RELEASE_KEY_PASSWORD")
    }
    buildTypes { release { if (keystore != null) signingConfig = signingConfigs.getByName("release") } }
    buildFeatures { compose = true }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-messaging") // notifications while the app is closed
    implementation("androidx.fragment:fragment:1.8.9") // Firebase brings 1.1.0, which the release build rejects
    implementation("io.livekit:livekit-android:2.32.0") // huddle audio, camera and screen share
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1") // the Keystore only exists on a device or emulator
    androidTestImplementation("androidx.test:runner:1.6.2")
    testImplementation("org.json:json:20240303") // the JVM tests have only stubs of android.org.json
}
