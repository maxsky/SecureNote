// 本地插件的 Android 部分（照 pub 上插件的写法）。只在 App 的构建里用，不单独构建
group = "cc.maxsky.securenote.device"
version = "1.0"

// 不自己套 Kotlin Gradle 插件（内置 Kotlin，Flutter 3.44 起的插件写法）：App 开着 android.builtInKotlin 时 AGP 自带
// Kotlin，关着时（现在这样，workmanager_android 还没跟上）由 Flutter 给插件加上；下面的 kotlin.compilerOptions 两种都认
plugins {
    id("com.android.library")
}

android {
    namespace = "cc.maxsky.securenote.device"
    compileSdk = flutter.compileSdkVersion

    defaultConfig {
        minSdk = 29
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

// 单元测试在电脑的 JVM 上跑（M13 阶段 1：KeyAttestationTest，证书链用自己造的根）。
// 在 apps/mobile/android 里：./gradlew :sn_device:testDebugUnitTest
dependencies {
    testImplementation("junit:junit:4.13.2")
}
