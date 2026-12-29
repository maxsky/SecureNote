plugins {
    id("com.android.application")
}

android {
    namespace = "dev.securenote.probe"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.securenote.probe"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
