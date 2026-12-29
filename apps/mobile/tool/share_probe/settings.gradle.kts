// 分享探针：一个最小的 App，冒充「别的 App」把文件分享给 SecureNote（M12 阶段 6 的集成测试 integration_test/receive_test.dart 用）。
// 文件放在自己的私有目录里，经自己的 ContentProvider 给出、带临时的读权限，和相册、文件管理器分享时一样。不随 App 发布。
// 用 App 的 Gradle 包装器构建（版本、插件和 App 的一样，不用另外下载）：
//   apps/mobile/android/gradlew -p apps/mobile/tool/share_probe assembleDebug
//   adb install -r apps/mobile/tool/share_probe/app/build/outputs/apk/debug/app-debug.apk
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

rootProject.name = "share_probe"
include(":app")
