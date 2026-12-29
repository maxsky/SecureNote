plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "cc.maxsky.securenote"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "cc.maxsky.securenote"
        // 最低 Android 10（docs/15-mobile-client.md 第 1 节；2026-12-06 从 Android 8 提上来，D44）
        minSdk = 29
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // 发布版的签名（M12 阶段 7，docs/16-deployment.md「发布 App」）。tool/release.py 从钥匙串取出密码，经环境变量交给
    // Gradle，密码不写进文件、不出现在命令行上。没设 SN_RELEASE_KEYSTORE 时照旧用调试密钥签名，本机能直接跑发布模式
    // （flutter run --release）；这样签出来的不能发布，release.py 签完会核对证书指纹，对不上就停
    val releaseKeystore = System.getenv("SN_RELEASE_KEYSTORE")?.takeIf { it.isNotBlank() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                val password = System.getenv("SN_RELEASE_KEYSTORE_PASSWORD")?.takeIf { it.isNotEmpty() }
                    ?: throw GradleException("SN_RELEASE_KEYSTORE is set but SN_RELEASE_KEYSTORE_PASSWORD is empty")
                storeFile = file(releaseKeystore)
                // PKCS12 的密钥库里，密钥和密钥库是同一个密码
                storeType = "PKCS12"
                storePassword = password
                keyAlias = System.getenv("SN_RELEASE_KEY_ALIAS")?.takeIf { it.isNotBlank() } ?: "securenote"
                keyPassword = password
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
        }
    }

    // 不往 APK、AAB 的签名块里放依赖清单（AGP 默认放一份用 Google Play 的公钥加密的，只有 Play 解得开）：App 不上 Play
    // （官网下载、以后第三方分发），这一块没有用处，F-Droid 一类的渠道还会把它当问题（安全审查 S10）
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
}

// 发布版里原生库压缩存放（M12 阶段 7，D44「APK 的形式」）：不压缩时一个架构的 APK 有 28 MiB，超过官网静态文件
// 25 MiB 的上限；压缩后约 16 MiB，安装时系统把原生库解压出来。调试版不压缩，装得快
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.jniLibs.useLegacyPackaging.set(true)
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    // 复制验证码器的敏感内容后定时清空剪贴板（M13，ClipboardClear.kt）：进程被结束也照样执行
    implementation("androidx.work:work-runtime:2.12.0")
    // 验证码器的相机扫码（M13 阶段 7，OtpScanner.kt）：预览画在 PreviewView 上，分析用的亮度平面原地交给 OTPWard。
    // 不用 ML Kit（会向 Google 发使用数据，docs/20 第 10 节）
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    constraints {
        // CameraX 经 media3 带进来的 Guava 是 33.3.1：Java 反序列化时按流里的数字预分配内存（GHSA-xxph-c9ww-hj94，
        // 33.7.2 修）。App 里没有 Java 反序列化，但按依赖升级的规矩提到新版，不留在忽略清单里
        implementation("com.google.guava:guava:33.8.0-android") {
            because("GHSA-xxph-c9ww-hj94 is fixed in 33.7.2")
        }
    }
}
