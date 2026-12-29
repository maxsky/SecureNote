// 无障碍探针：一个最小的无障碍服务 App，冒充「别的 App」，看它能从私密页面读到什么（M9 验证时写的；
// M11 阶段 7 的集成测试 integration_test/vault_guard_test.dart 用）。不随 App 发布。
// 用 App 的 Gradle 包装器构建（版本、插件和 App 的一样，不用另外下载）：
//   apps/mobile/android/gradlew -p apps/mobile/tool/a11y_probe assembleDebug
//   adb install -r apps/mobile/tool/a11y_probe/app/build/outputs/apk/debug/app-debug.apk
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

plugins {
    id("com.android.application") version "9.3.1" apply false
}

rootProject.name = "a11y_probe"
include(":app")
