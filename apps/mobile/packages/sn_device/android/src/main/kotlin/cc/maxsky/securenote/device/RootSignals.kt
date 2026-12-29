package cc.maxsky.securenote.device

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Log
import java.io.File
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.TimeUnit

/**
 * root 的信号（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）：只收集原始结果交给 Dart，不在这里下结论。
 * 哪些算强信号、要不要提示，在 Dart 的 lib/domain/device/root_check.dart 里判断（照 AccessibilityChannel 的分工）。
 *
 * - su：常见位置和 PATH 里找到的 su，带「本 App 能不能执行」。调试版系统（模拟器的 google_apis 镜像）自带的 su 只有
 *   root 和 shell 组能执行（04750），普通 App 用不了；Magisk 这类给 App 用的 su 是 0755。
 * - managers：装着的 root 管理器；frameworks：装着的注入框架的管理器（Xposed、LSPosed、改名后的 Vector）；hiders：装着的
 *   隐藏工具（Hide My Applist 和它的分支 HMA-OSS）。清单里的 <queries> 让这些包看得见，名单要和清单一致。
 *   这一层能被绕过：Magisk 可以把自己改成随机的包名；HMA 在系统进程里拦下包名的查询，本 App 里看不出来。
 * - debuggable（ro.debuggable）、buildType、buildTags（test-keys）：调试版、测试密钥签名的系统。
 * - hooks：本进程的内存映射（/proc/self/maps）里注入框架的痕迹，只给命中的是哪一类（INJECTION_MARKERS 的键），不给路径。
 *   /data/adb 只有 root 能写，本进程映射了那里的文件，就是 root 的模块注入进来了。
 * - attestation：Keystore 里新建一把带随机 challenge 的 EC 密钥，拿它的证书链交给 KeyAttestation 核对（逐级验签到
 *   内置的 Google 根公钥、吊销列表快照和吊销原因、challenge、RootOfTrust），用完删掉。失败时只给异常的类型（error）。
 *   millis 是这一步的耗时（真机上要多久，计划里待查的一项）。
 *
 * 在插件的后台线程里跑（生成密钥要几十到几百毫秒）。
 */
internal class RootSignals(private val context: Context) {
    companion object {
        private const val TAG = "SNDevice"
        private const val KEYSTORE = "AndroidKeyStore"
        private const val ALIAS = "securenote.attestation"

        // 各种 root 方案放 su 的地方（PATH 里的目录另外加）
        private val SU_PATHS = listOf(
            "/system/bin/su",
            "/system/xbin/su",
            "/sbin/su",
            "/su/bin/su",
            "/system/su",
            "/system/bin/.ext/su",
            "/system/bin/failsafe/su",
            "/system/sd/xbin/su",
            "/system/usr/we-need-root/su",
            "/system_ext/bin/su",
            "/vendor/bin/su",
            "/product/bin/su",
            "/odm/bin/su",
            "/data/local/su",
            "/data/local/bin/su",
            "/data/local/xbin/su",
            "/debug_ramdisk/su",
            "/cache/su",
            "/data/su",
            "/dev/su",
        )

        // root 管理器（和清单的 <queries> 一致）：Magisk 及其分支、KernelSU 及其分支、APatch、早年的 SuperSU 一类
        val ROOT_MANAGERS = listOf(
            "com.topjohnwu.magisk",
            "io.github.vvb2060.magisk",
            "io.github.huskydg.magisk",
            "me.weishu.kernelsu",
            "com.rifsxd.ksunext",
            // SukiSU：2025 年起是 com.sukisu.ultra，2026-11 改名 SukiSU Nova 后换成 com.sukisu.nova
            "com.sukisu.ultra",
            "com.sukisu.nova",
            "me.bmax.apatch",
            "eu.chainfire.supersu",
            "com.noshufou.android.su",
            "com.noshufou.android.su.elite",
            "com.koushikdutta.superuser",
            "com.thirdparty.superuser",
            "com.yellowes.su",
            "com.kingroot.kinguser",
            "com.kingo.root",
            "com.smedialink.oneclickroot",
            "com.zhiqupk.root.global",
            "com.alephzain.framaroot",
        )

        // 注入框架的管理器（和清单的 <queries> 一致）：LSPosed 2026 年改名 Vector，管理器换了包名
        val FRAMEWORKS = listOf(
            "de.robv.android.xposed.installer",
            "org.meowcat.edxposed.manager",
            "org.lsposed.manager",
            "org.matrix.vector.manager",
            "com.saurik.substrate",
        )

        // 隐藏工具（和清单的 <queries> 一致）：Hide My Applist、HMA-OSS
        val HIDERS = listOf("com.tsng.hidemyapplist", "org.frknkrc44.hma_oss")

        // 内存映射里注入框架的痕迹：类别 → 关键词（映射的路径转小写后找）。Dart 按类别显示名字
        private val INJECTION_MARKERS = linkedMapOf(
            "frida" to listOf("frida"),
            // LSPosed，和改名后的 Vector（Zygisk 模块的 id 是 zygisk_vector）
            "lsposed" to listOf("lspd", "lsposed", "zygisk_vector", "org.matrix.vector"),
            "xposed" to listOf("xposed"),
            "zygisk" to listOf("zygisk"),
            "riru" to listOf("libriru", "/riru"),
            "kernelsu" to listOf("kernelsu", "ksunext", "/data/adb/ksu"),
            "apatch" to listOf("apatch", "/data/adb/ap/"),
            "magisk" to listOf("magisk", "/debug_ramdisk"),
            "substrate" to listOf("substrate"),
            "adb" to listOf("/data/adb/"),
        )
    }

    fun collect(): Map<String, Any?> = mapOf(
        "su" to su(),
        "managers" to installed(ROOT_MANAGERS),
        "frameworks" to installed(FRAMEWORKS),
        "hiders" to installed(HIDERS),
        "debuggable" to property("ro.debuggable"),
        "buildType" to Build.TYPE,
        "buildTags" to Build.TAGS,
        "hooks" to hooks(),
        "attestation" to attestation(),
    )

    private fun su(): List<Map<String, Any>> {
        val dirs = System.getenv("PATH").orEmpty().split(':').filter { it.startsWith("/") }
        val candidates = (SU_PATHS + dirs.map { "${it.trimEnd('/')}/su" }).distinct()
        return candidates.mapNotNull { path ->
            try {
                val file = File(path)
                // canExecute 按本 App 的身份查（access 的 X_OK）
                if (file.exists()) mapOf("path" to path, "executable" to file.canExecute()) else null
            } catch (e: SecurityException) {
                null
            }
        }
    }

    private fun installed(packages: List<String>): List<Map<String, String?>> {
        val pm = context.packageManager
        return packages.mapNotNull { pkg ->
            try {
                val info = pm.getApplicationInfo(pkg, 0)
                mapOf("package" to pkg, "label" to pm.getApplicationLabel(info).toString())
            } catch (e: Exception) {
                null
            }
        }
    }

    /** 系统属性（getprop）；读不到时 null */
    private fun property(name: String): String? = try {
        val process = ProcessBuilder("/system/bin/getprop", name).redirectErrorStream(true).start()
        try {
            if (process.waitFor(2, TimeUnit.SECONDS)) process.inputStream.bufferedReader().readText().trim() else null
        } finally {
            process.destroy()
        }
    } catch (e: Exception) {
        null
    }

    private fun hooks(): List<String> = try {
        val found = mutableSetOf<String>()
        File("/proc/self/maps").useLines { lines ->
            for (line in lines) {
                // 第 6 列是映射的文件（从第一个 / 起）；没有文件的匿名映射跳过
                val start = line.indexOf('/')
                if (start < 0) continue
                val path = line.substring(start).lowercase()
                for ((kind, markers) in INJECTION_MARKERS) {
                    if (kind !in found && markers.any { path.contains(it) }) found.add(kind)
                }
            }
        }
        // 按 INJECTION_MARKERS 的顺序
        INJECTION_MARKERS.keys.filter { it in found }
    } catch (e: Exception) {
        emptyList()
    }

    private fun attestation(): Map<String, Any?> {
        val started = SystemClock.elapsedRealtime()
        val challenge = ByteArray(32).also { SecureRandom().nextBytes(it) }
        var keyStore: KeyStore? = null
        val facts: Map<String, Any?> = try {
            keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE)
            generator.initialize(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(challenge)
                    .build(),
            )
            generator.generateKeyPair()
            val chain = keyStore.getCertificateChain(ALIAS)?.map { it as X509Certificate }.orEmpty()
            KeyAttestation.check(chain, challenge, roots(), revoked())
        } catch (e: Exception) {
            // 只记异常的类型（排查各机型的表现用）
            Log.w(TAG, "attestation failed: ${e.javaClass.simpleName}")
            mapOf("error" to e.javaClass.simpleName)
        } finally {
            try {
                keyStore?.deleteEntry(ALIAS)
            } catch (e: Exception) {
                Log.w(TAG, "attestation key not deleted: ${e.javaClass.simpleName}")
            }
        }
        return facts + ("millis" to (SystemClock.elapsedRealtime() - started).toInt())
    }

    private fun roots(): List<ByteArray> = KeyAttestation.parseRoots(raw(R.raw.attestation_roots))

    private fun revoked(): Map<String, String> = KeyAttestation.parseRevoked(raw(R.raw.attestation_revoked))

    private fun raw(id: Int): String = context.resources.openRawResource(id).bufferedReader().use { it.readText() }
}
