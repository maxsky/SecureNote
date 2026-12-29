package cc.maxsky.securenote.device

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 密钥证明的证书链核对（KeyAttestation.kt，M13 阶段 1）。证书都在测试里现场造：自己写的 DER 编码器拼 TBSCertificate，
 * 用 java.security 签名，再交给 CertificateFactory 解析，不用 BouncyCastle、不放二进制夹具。
 * 根、中间、叶的结构照真机的证书链：叶证书带证明的扩展（KeyDescription），根是自签的。
 */
class KeyAttestationTest {
    // ---- 正常的链 ----

    @Test
    fun ecRootChainVerifies() {
        val pki = Pki(Keys.rootEc)
        val result = check(pki.chain(keyDescription()), pki)
        assertEquals(3, result["chainLength"])
        assertEquals(true, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
        assertEquals(false, result["revoked"])
        assertEquals(true, result["challengeMatches"])
        assertEquals(300, result["attestationVersion"])
        assertEquals(1, result["securityLevel"])
        assertEquals(300, result["keymasterVersion"])
        assertEquals(true, result["deviceLocked"])
        assertEquals(0, result["verifiedBootState"])
        assertNull(result["parseError"])
    }

    @Test
    fun rsaRootChainVerifies() {
        val pki = Pki(Keys.rootRsa)
        val result = check(pki.chain(keyDescription()), pki)
        assertEquals(true, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
        assertEquals(true, result["deviceLocked"])
        assertNull(result["parseError"])
    }

    @Test
    fun returnsTheAgreedKeysOnly() {
        val pki = Pki(Keys.rootEc)
        val expected = listOf(
            "chainLength", "signaturesValid", "googleRoot", "revoked", "revokedReason", "challengeMatches", "attestationVersion",
            "securityLevel", "keymasterVersion", "deviceLocked", "verifiedBootState", "parseError",
        )
        assertEquals(expected, check(pki.chain(keyDescription()), pki).keys.toList())
        assertEquals(expected, KeyAttestation.check(emptyList(), CHALLENGE, emptyList(), emptyMap()).keys.toList())
    }

    @Test
    fun readsLockStateBootStateAndSecurityLevel() {
        val pki = Pki(Keys.rootEc)
        for (locked in listOf(true, false)) {
            for (state in 0..3) {
                for (level in 0..2) {
                    val description = keyDescription(securityLevel = level, hardware = Der.seq(rootOfTrust(locked, state)))
                    val result = check(pki.chain(description), pki)
                    assertEquals(locked, result["deviceLocked"])
                    assertEquals(state, result["verifiedBootState"])
                    assertEquals(level, result["securityLevel"])
                    assertEquals(true, result["signaturesValid"])
                }
            }
        }
    }

    @Test
    fun challengeMismatchIsReported() {
        val pki = Pki(Keys.rootEc)
        val result = check(pki.chain(keyDescription(challenge = "another challenge".toByteArray())), pki)
        assertEquals(false, result["challengeMatches"])
        assertEquals(true, result["deviceLocked"])
        assertNull(result["parseError"])
    }

    @Test
    fun singleSelfSignedCertificate() {
        val key = Keys.rootEc
        val cert = certificate(BigInteger.TEN, "Self", "Self", key.public, key.private, keyDescription())
        val result = KeyAttestation.check(listOf(cert), CHALLENGE, listOf(key.public.encoded), emptyMap())
        assertEquals(1, result["chainLength"])
        assertEquals(true, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
        assertNull(result["parseError"])
    }

    // ---- 链本身的问题 ----

    @Test
    fun rootNotPinned() {
        val pki = Pki(Keys.rootEc)
        val result = KeyAttestation.check(pki.chain(keyDescription()), CHALLENGE, listOf(Keys.rootRsa.public.encoded), emptyMap())
        assertEquals(true, result["signaturesValid"])
        assertEquals(false, result["googleRoot"])
        // 证书里的字段照样给，信不信由 Dart 判断
        assertEquals(true, result["deviceLocked"])
    }

    @Test
    fun replacedIntermediateBreaksSignatures() {
        val pki = Pki(Keys.rootEc)
        // 同名的中间证书，但由另一把根签的：上下都对不上
        val forged = certificate(INTERMEDIATE_SERIAL, "Test Root", "Test Intermediate", Keys.intermediate.public, Keys.other.private)
        val result = check(listOf(pki.leaf(keyDescription()), forged, pki.root), pki)
        assertEquals(false, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
    }

    @Test
    fun leafSignedByAnotherKeyBreaksSignatures() {
        val pki = Pki(Keys.rootEc)
        val leaf = certificate(BigInteger.ONE, "Test Intermediate", "Android Keystore Key", Keys.leaf.public, Keys.other.private, keyDescription())
        assertEquals(false, check(listOf(leaf, pki.intermediate, pki.root), pki)["signaturesValid"])
    }

    @Test
    fun rootThatIsNotSelfSignedFails() {
        val pki = Pki(Keys.rootEc)
        val root = certificate(ROOT_SERIAL, "Somebody Else", "Test Root", Keys.rootEc.public, Keys.other.private)
        val result = check(listOf(pki.leaf(keyDescription()), pki.intermediate, root), pki)
        assertEquals(false, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
    }

    @Test
    fun emptyChain() {
        val result = KeyAttestation.check(emptyList(), CHALLENGE, listOf(Keys.rootEc.public.encoded), mapOf("1" to KEY))
        assertEquals(0, result["chainLength"])
        assertEquals(false, result["signaturesValid"])
        assertEquals(false, result["googleRoot"])
        assertEquals(false, result["revoked"])
        assertNull(result["revokedReason"])
        assertNotNull(result["parseError"])
    }

    @Test
    fun revokedSerialInHexOrDecimalCarriesItsReason() {
        val pki = Pki(Keys.rootEc)
        val chain = pki.chain(keyDescription())
        fun result(list: Map<String, String>) = KeyAttestation.check(chain, CHALLENGE, pki.roots, list)
        // 中间证书的序列号带字母（十六进制），根的用十进制写
        result(mapOf(INTERMEDIATE_SERIAL.toString(16) to "SOFTWARE_FLAW")).let {
            assertEquals(true, it["revoked"])
            assertEquals("SOFTWARE_FLAW", it["revokedReason"])
        }
        result(mapOf(ROOT_SERIAL.toString(10) to KEY)).let {
            assertEquals(true, it["revoked"])
            assertEquals(KEY, it["revokedReason"])
        }
        // 快照的写法：序列号大写、原因小写也认，读进来统一成小写序列号、大写原因
        result(KeyAttestation.parseRevoked("# comment\n${INTERMEDIATE_SERIAL.toString(16).uppercase()} key_compromise\n")).let {
            assertEquals(true, it["revoked"])
            assertEquals(KEY, it["revokedReason"])
        }
        result(mapOf("deadbeef" to KEY, "12345" to KEY)).let {
            assertEquals(false, it["revoked"])
            assertNull(it["revokedReason"])
        }
        // 吊销只是事实，签名、根、证书里的字段照样给
        val revoked = result(mapOf(ROOT_SERIAL.toString(10) to KEY))
        assertEquals(true, revoked["signaturesValid"])
        assertEquals(true, revoked["googleRoot"])
        assertEquals(true, revoked["deviceLocked"])
    }

    @Test
    fun revokedReasonPriority() {
        val pki = Pki(Keys.rootEc)
        val chain = pki.chain(keyDescription())
        val leaf = BigInteger.ONE.toString(16)
        val middle = INTERMEDIATE_SERIAL.toString(16)
        val root = ROOT_SERIAL.toString(10)
        fun reason(list: Map<String, String>) = KeyAttestation.check(chain, CHALLENGE, pki.roots, list)["revokedReason"]
        // 多张都被吊销：KEY_COMPROMISE 优先，不管它在链上的哪一张
        assertEquals(KEY, reason(mapOf(leaf to "SOFTWARE_FLAW", middle to "CA_COMPROMISE", root to KEY)))
        assertEquals(KEY, reason(mapOf(leaf to KEY, middle to "CA_COMPROMISE")))
        // 其次 CA_COMPROMISE
        assertEquals("CA_COMPROMISE", reason(mapOf(leaf to "SOFTWARE_FLAW", middle to "SUPERSEDED", root to "CA_COMPROMISE")))
        // 都不是：链上第一个找到的（从叶往根）
        assertEquals("SUPERSEDED", reason(mapOf(middle to "SUPERSEDED", root to "SOFTWARE_FLAW")))
        assertEquals("SOFTWARE_FLAW", reason(mapOf(leaf to "SOFTWARE_FLAW", root to KeyAttestation.UNSPECIFIED)))
    }

    // ---- 扩展里的内容 ----

    @Test
    fun rootOfTrustOnlyInSoftwareEnforcedIsIgnored() {
        val pki = Pki(Keys.rootEc)
        val description = keyDescription(software = Der.seq(rootOfTrust(false, 2)), hardware = Der.seq(Der.explicit(2, Der.integer(3))))
        val result = check(pki.chain(description), pki)
        assertNull(result["deviceLocked"])
        assertNull(result["verifiedBootState"])
        assertEquals(true, result["challengeMatches"])
        assertEquals(1, result["securityLevel"])
        assertNull(result["parseError"])
    }

    @Test
    fun hardwareRootOfTrustWinsOverSoftware() {
        val pki = Pki(Keys.rootEc)
        val description = keyDescription(software = Der.seq(rootOfTrust(false, 3)), hardware = Der.seq(rootOfTrust(true, 0)))
        val result = check(pki.chain(description), pki)
        assertEquals(true, result["deviceLocked"])
        assertEquals(0, result["verifiedBootState"])
    }

    @Test
    fun missingExtension() {
        val pki = Pki(Keys.rootEc)
        val result = check(pki.chain(null), pki)
        assertEquals(true, result["signaturesValid"])
        assertEquals(true, result["googleRoot"])
        assertParseError(result)
    }

    @Test
    fun extensionInIssuerCertificateIsRejected() {
        val pki = Pki(Keys.rootEc)
        // 另一台手机的证明证书被接在链中间，给伪造的叶证书签名
        val middle = certificate(BigInteger.TWO, "Test Intermediate", "Other Device Key", Keys.other.public, Keys.intermediate.private, keyDescription())
        val leaf = certificate(BigInteger.ONE, "Other Device Key", "Android Keystore Key", Keys.leaf.public, Keys.other.private, keyDescription())
        val result = check(listOf(leaf, middle, pki.intermediate, pki.root), pki)
        assertEquals(true, result["signaturesValid"])
        assertParseError(result)
    }

    @Test
    fun skipsUnknownAndHighTags() {
        val pki = Pki(Keys.rootEc)
        val hardware = Der.seq(
            Der.explicit(1, Der.set(Der.integer(2), Der.integer(3))),
            Der.explicit(2, Der.integer(3)),
            Der.explicit(503, Der.nul()),
            rootOfTrust(false, 2),
            Der.explicit(705, Der.integer(150000)),
            Der.explicit(718, Der.integer(20261205)),
            Der.explicit(100000, Der.octets(ByteArray(3))),
        )
        val software = Der.seq(Der.explicit(709, Der.octets("app id".toByteArray())), Der.explicit(701, Der.integer(1_700_000_000_000L)))
        val result = check(pki.chain(keyDescription(software = software, hardware = hardware)), pki)
        assertEquals(false, result["deviceLocked"])
        assertEquals(2, result["verifiedBootState"])
        assertNull(result["parseError"])
    }

    @Test
    fun booleanIsNonZeroMeansTrue() {
        // 有的 TEE 把 true 写成 0x01（BER 的写法）：内容是签过名的，照样读成 true；0x00 才是 false
        val pki = Pki(Keys.rootEc)
        fun locked(byte: Int) = check(
            pki.chain(keyDescription(hardware = Der.seq(Der.explicit(704, Der.seq(Der.octets(ByteArray(32)), Der.tlv(0x01, byteArrayOf(byte.toByte())), Der.enumerated(0)))))),
            pki,
        )
        for (byte in listOf(0x01, 0x7F, 0x80, 0xFF)) {
            val result = locked(byte)
            assertEquals("0x%02x".format(byte), true, result["deviceLocked"])
            assertNull(result["parseError"])
        }
        assertEquals(false, locked(0x00)["deviceLocked"])
    }

    @Test
    fun rootOfTrustWithoutBootHash() {
        // attestationVersion 2（Keymaster 3）的 RootOfTrust 还没有 verifiedBootHash
        val pki = Pki(Keys.rootEc)
        val description = keyDescription(version = 2, keymasterVersion = 3, hardware = Der.seq(rootOfTrust(true, 1, hash = null)))
        val result = check(pki.chain(description), pki)
        assertEquals(2, result["attestationVersion"])
        assertEquals(3, result["keymasterVersion"])
        assertEquals(true, result["deviceLocked"])
        assertEquals(1, result["verifiedBootState"])
        assertNull(result["parseError"])
    }

    @Test
    fun extraTrailingFieldsInsideSequencesAreSkipped() {
        // 以后的版本在 KeyDescription、RootOfTrust 末尾加的字段
        val pki = Pki(Keys.rootEc)
        val root = Der.explicit(704, Der.seq(Der.octets(ByteArray(32)), Der.bool(true), Der.enumerated(0), Der.octets(ByteArray(32)), Der.integer(9)))
        val description = keyDescription(hardware = Der.seq(root), extra = Der.integer(7))
        val result = check(pki.chain(description), pki)
        assertEquals(true, result["deviceLocked"])
        assertNull(result["parseError"])
    }

    @Test
    fun malformedDerIsAParseError() {
        val pki = Pki(Keys.rootEc)
        val good = keyDescription()
        val cases = mapOf(
            "truncated" to good.copyOf(good.size - 3),
            "trailing bytes" to good + byteArrayOf(0x05, 0x00),
            // 外层 SEQUENCE 改成不定长，末尾补 00 00
            "indefinite length" to byteArrayOf(0x30, 0x80.toByte()) + good.drop(headerLength(good)).toByteArray() + byteArrayOf(0, 0),
            // 外层长度多用一个字节（0x82 0x00 0xNN 或 0x81 0xNN，NN < 128 时也是非最短）
            "non-minimal length" to nonMinimalLength(good),
            "length beyond data" to byteArrayOf(0x30, 0x7F, 0x02, 0x01, 0x01),
            "not a sequence" to Der.octets(good),
            "non-minimal integer" to keyDescription(versionBytes = Der.tlv(0x02, byteArrayOf(0x00, 0x01))),
            "integer out of range" to keyDescription(versionBytes = Der.tlv(0x02, byteArrayOf(0x01, 0, 0, 0, 0))),
            "negative padding integer" to keyDescription(versionBytes = Der.tlv(0x02, byteArrayOf(0xFF.toByte(), 0x80.toByte()))),
            "empty integer" to keyDescription(versionBytes = Der.tlv(0x02, ByteArray(0))),
            "empty boolean" to keyDescription(hardware = Der.seq(Der.explicit(704, Der.seq(Der.octets(ByteArray(32)), Der.tlv(0x01, ByteArray(0)), Der.enumerated(0))))),
            "two-byte boolean" to keyDescription(hardware = Der.seq(Der.explicit(704, Der.seq(Der.octets(ByteArray(32)), Der.tlv(0x01, byteArrayOf(0, 0)), Der.enumerated(0))))),
            "duplicate rootOfTrust" to keyDescription(hardware = Der.seq(rootOfTrust(true, 0), rootOfTrust(false, 2))),
            "two values in explicit tag" to keyDescription(hardware = Der.seq(Der.explicit(705, Der.integer(1) + Der.integer(2)))),
            "universal element in list" to keyDescription(hardware = Der.seq(Der.integer(1))),
            "non-minimal high tag" to keyDescription(hardware = Der.seq(Der.tlv(byteArrayOf(0xBF.toByte(), 0x80.toByte(), 0x85.toByte(), 0x40), Der.integer(1)))),
            "high tag below 31" to keyDescription(hardware = Der.seq(Der.tlv(byteArrayOf(0xBF.toByte(), 0x05), Der.integer(1)))),
            "missing hardwareEnforced" to Der.seq(Der.integer(3), Der.enumerated(1), Der.integer(3), Der.enumerated(1), Der.octets(CHALLENGE), Der.octets(ByteArray(0)), Der.seq()),
            "rootOfTrust missing state" to keyDescription(hardware = Der.seq(Der.explicit(704, Der.seq(Der.octets(ByteArray(32)), Der.bool(true))))),
        )
        for ((name, extension) in cases) {
            val result = check(pki.chain(extension), pki)
            assertNotNull("$name should be a parse error", result["parseError"])
            assertNull(name, result["challengeMatches"])
            assertNull(name, result["deviceLocked"])
            assertNull(name, result["verifiedBootState"])
            assertNull(name, result["securityLevel"])
            assertEquals(name, true, result["signaturesValid"])
            assertEquals(name, true, result["googleRoot"])
        }
    }

    @Test
    fun twoSequencesInExtension() {
        // 扩展的值里只能有一个 KeyDescription：前面塞一个别的 SEQUENCE 也算错
        val pki = Pki(Keys.rootEc)
        val result = check(pki.chain(Der.seq(Der.integer(1)) + keyDescription()), pki)
        assertParseError(result)
    }

    // ---- 仓库里的两份快照 ----

    @Test
    fun bundledRootsAreGoogleRsaEcAndMlDsaKeys() {
        val roots = KeyAttestation.parseRoots(File(RAW, "attestation_roots.txt").readText())
        assertEquals(3, roots.size)
        // ML-DSA-87 的根（2026-10-30 起）：JDK 21 解不了这种公钥，只核对 SubjectPublicKeyInfo 里的算法 OID
        // 2.16.840.1.101.3.4.3.19
        val mlDsa87 = byteArrayOf(0x06, 0x09, 0x60, 0x86.toByte(), 0x48, 0x01, 0x65, 0x03, 0x04, 0x03, 0x13)
        val (pqc, classic) = roots.partition { root ->
            (0..root.size - mlDsa87.size).any { i -> mlDsa87.indices.all { root[i + it] == mlDsa87[it] } }
        }
        assertEquals(1, pqc.size)
        val keys = classic.map { decodePublicKey(it) }
        val rsa = keys.filterIsInstance<RSAPublicKey>().single()
        val ec = keys.filterIsInstance<ECPublicKey>().single()
        assertEquals(4096, rsa.modulus.bitLength())
        assertEquals(384, ec.params.curve.field.fieldSize)
        // 原样编码回去还是同一串：比较时用的就是 publicKey.encoded
        for ((bytes, key) in classic.zip(keys)) assertTrue(bytes.contentEquals(key.encoded))
    }

    @Test
    fun bundledRevocationSnapshotMatchesItsHeader() {
        val text = File(RAW, "attestation_revoked.txt").readText()
        val count = Regex("^# count: (\\d+)$", RegexOption.MULTILINE).find(text)!!.groupValues[1].toInt()
        val revoked = KeyAttestation.parseRevoked(text)
        assertEquals(count, revoked.size)
        assertTrue(count > 1000)
        assertTrue(revoked.keys.all { Regex("^[0-9a-f]+$").matches(it) })
        // 每行都写了原因（脚本写的是新格式），绝大多数是泄露的密钥
        assertTrue(revoked.values.all { Regex("^[A-Z_]+$").matches(it) && it != KeyAttestation.UNSPECIFIED })
        assertTrue(revoked.values.count { it == KEY } > count / 2)
    }

    @Test
    fun parsersSkipCommentsAndBlankLines() {
        // 新格式「序列号 原因」和旧格式（只有序列号）混着也能读
        assertEquals(
            mapOf("abc" to KEY, "123" to KeyAttestation.UNSPECIFIED, "def0" to "SUSPENDED"),
            KeyAttestation.parseRevoked("# header\n\nABC KEY_COMPROMISE\n  123  \n# tail\nDEF0\tSuspended\n"),
        )
        val key = Keys.rootEc.public.encoded
        val text = "# root\n\n${java.util.Base64.getEncoder().encodeToString(key)}\n"
        assertTrue(KeyAttestation.parseRoots(text).single().contentEquals(key))
    }

    // ---- 工具 ----

    private fun check(chain: List<X509Certificate>, pki: Pki) = KeyAttestation.check(chain, CHALLENGE, pki.roots, emptyMap())

    private fun assertParseError(result: Map<String, Any?>) {
        assertNotNull(result["parseError"])
        assertNull(result["challengeMatches"])
        assertNull(result["attestationVersion"])
        assertNull(result["securityLevel"])
        assertNull(result["keymasterVersion"])
        assertNull(result["deviceLocked"])
        assertNull(result["verifiedBootState"])
    }

    private fun decodePublicKey(bytes: ByteArray): PublicKey {
        for (algorithm in listOf("RSA", "EC")) {
            try {
                return KeyFactory.getInstance(algorithm).generatePublic(X509EncodedKeySpec(bytes))
            } catch (e: Exception) {
                // 换一种算法再试
            }
        }
        throw AssertionError("not an RSA or EC public key")
    }

    /** DER 的头（标签加长度）有几个字节 */
    private fun headerLength(der: ByteArray): Int {
        val first = der[1].toInt() and 0xFF
        return if (first < 0x80) 2 else 2 + (first and 0x7F)
    }

    /** 同样的内容，外层长度多用一个字节写 */
    private fun nonMinimalLength(der: ByteArray): ByteArray {
        val content = der.drop(headerLength(der)).toByteArray()
        val length = content.size
        val prefix = if (length < 0x100) {
            byteArrayOf(0x30, 0x82.toByte(), 0x00, length.toByte())
        } else {
            byteArrayOf(0x30, 0x83.toByte(), 0x00, (length shr 8).toByte(), length.toByte())
        }
        return prefix + content
    }

    private companion object {
        /** 模块目录下的 res/raw（Gradle 跑单元测试时的工作目录就是模块目录） */
        val RAW = File("src/main/res/raw")
    }
}

/** 测试用的密钥：生成一次，各个测试共用（RSA 用 2048 位，生成得快） */
private object Keys {
    val rootEc: KeyPair by lazy { ec("secp384r1") }
    val rootRsa: KeyPair by lazy { KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair() }
    val intermediate: KeyPair by lazy { ec("secp256r1") }
    val leaf: KeyPair by lazy { ec("secp256r1") }
    val other: KeyPair by lazy { ec("secp384r1") }

    private fun ec(curve: String) = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec(curve)) }.generateKeyPair()
}

/** 根 → 中间 → 叶，照真机证书链的样子 */
private class Pki(rootKey: KeyPair) {
    val root = certificate(ROOT_SERIAL, "Test Root", "Test Root", rootKey.public, rootKey.private)
    val intermediate = certificate(INTERMEDIATE_SERIAL, "Test Root", "Test Intermediate", Keys.intermediate.public, rootKey.private)
    val roots = listOf(rootKey.public.encoded)

    /** 叶证书：[extension] 是证明扩展的值（KeyDescription 的 DER），null 时不带扩展 */
    fun leaf(extension: ByteArray?) =
        certificate(BigInteger.ONE, "Test Intermediate", "Android Keystore Key", Keys.leaf.public, Keys.intermediate.private, extension)

    fun chain(extension: ByteArray?) = listOf(leaf(extension), intermediate, root)
}

/** 中间证书的序列号带字母（十六进制），根的用十进制写，吊销列表两种写法都要查得到 */
private val INTERMEDIATE_SERIAL = BigInteger("1b4b0b7eb62c3aff938e3acba1b094c2", 16)
private val ROOT_SERIAL = BigInteger("9876543210987654321")
private val CHALLENGE = "fresh random challenge".toByteArray()
private const val KEY = "KEY_COMPROMISE"

/** KeyDescription（默认：attestationVersion 300、TEE、硬件里的 RootOfTrust 是已锁定、Verified） */
private fun keyDescription(
    challenge: ByteArray = CHALLENGE,
    version: Int = 300,
    securityLevel: Int = 1,
    keymasterVersion: Int = 300,
    software: ByteArray = Der.seq(),
    hardware: ByteArray = Der.seq(rootOfTrust(true, 0)),
    versionBytes: ByteArray = Der.integer(version.toLong()),
    extra: ByteArray? = null,
): ByteArray = Der.seq(
    versionBytes,
    Der.enumerated(securityLevel),
    Der.integer(keymasterVersion.toLong()),
    Der.enumerated(securityLevel),
    Der.octets(challenge),
    Der.octets(ByteArray(0)),
    software,
    hardware,
    *listOfNotNull(extra).toTypedArray(),
)

/** [704] EXPLICIT RootOfTrust */
private fun rootOfTrust(locked: Boolean, state: Int, hash: ByteArray? = ByteArray(32) { 7 }): ByteArray = Der.explicit(
    704,
    Der.seq(Der.octets(ByteArray(32) { 1 }), Der.bool(locked), Der.enumerated(state), *listOfNotNull(hash?.let { Der.octets(it) }).toTypedArray()),
)

/** 造一张 X.509 v3 证书，用 [signer] 签名；[extension] 不为 null 时带上证明的扩展 */
private fun certificate(
    serial: BigInteger,
    issuer: String,
    subject: String,
    key: PublicKey,
    signer: PrivateKey,
    extension: ByteArray? = null,
): X509Certificate {
    val (algorithm, algorithmId) = when {
        signer is ECPrivateKey && signer.params.order.bitLength() > 256 -> "SHA384withECDSA" to Der.seq(Der.oid("1.2.840.10045.4.3.3"))
        signer is ECPrivateKey -> "SHA256withECDSA" to Der.seq(Der.oid("1.2.840.10045.4.3.2"))
        else -> "SHA256withRSA" to Der.seq(Der.oid("1.2.840.113549.1.1.11"), Der.nul())
    }
    val parts = mutableListOf(
        Der.explicit(0, Der.integer(2)),
        Der.integer(serial),
        algorithmId,
        name(issuer),
        Der.seq(Der.tlv(0x17, "250101000000Z".toByteArray()), Der.tlv(0x17, "491231235959Z".toByteArray())),
        name(subject),
        key.encoded,
    )
    if (extension != null) {
        parts += Der.explicit(3, Der.seq(Der.seq(Der.oid(KeyAttestation.EXTENSION_OID), Der.octets(extension))))
    }
    val tbs = Der.seq(*parts.toTypedArray())
    val signature = Signature.getInstance(algorithm).run {
        initSign(signer)
        update(tbs)
        sign()
    }
    val der = Der.seq(tbs, algorithmId, Der.tlv(0x03, byteArrayOf(0) + signature))
    return CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(der)) as X509Certificate
}

/** 只有一个 CN 的名字 */
private fun name(commonName: String) = Der.seq(Der.set(Der.seq(Der.oid("2.5.4.3"), Der.tlv(0x0C, commonName.toByteArray()))))

/** 测试用的 DER 编码器：只写测试要用到的几种 */
private object Der {
    fun cat(vararg parts: ByteArray): ByteArray = ByteArrayOutputStream().apply { parts.forEach { write(it) } }.toByteArray()

    fun length(n: Int): ByteArray = when {
        n < 0x80 -> byteArrayOf(n.toByte())
        n < 0x100 -> byteArrayOf(0x81.toByte(), n.toByte())
        n < 0x10000 -> byteArrayOf(0x82.toByte(), (n shr 8).toByte(), n.toByte())
        else -> byteArrayOf(0x83.toByte(), (n shr 16).toByte(), (n shr 8).toByte(), n.toByte())
    }

    fun tlv(tag: ByteArray, content: ByteArray) = cat(tag, length(content.size), content)

    fun tlv(tag: Int, content: ByteArray) = tlv(byteArrayOf(tag.toByte()), content)

    fun seq(vararg items: ByteArray) = tlv(0x30, cat(*items))

    fun set(vararg items: ByteArray) = tlv(0x31, cat(*items))

    fun integer(value: BigInteger) = tlv(0x02, value.toByteArray())

    fun integer(value: Long) = integer(BigInteger.valueOf(value))

    fun enumerated(value: Int) = tlv(0x0A, BigInteger.valueOf(value.toLong()).toByteArray())

    fun octets(value: ByteArray) = tlv(0x04, value)

    fun bool(value: Boolean) = tlv(0x01, byteArrayOf(if (value) 0xFF.toByte() else 0))

    fun nul() = byteArrayOf(0x05, 0x00)

    fun oid(dotted: String): ByteArray {
        val arcs = dotted.split('.').map { it.toLong() }
        val body = ByteArrayOutputStream()
        body.write(base128(arcs[0] * 40 + arcs[1]))
        for (arc in arcs.drop(2)) body.write(base128(arc))
        return tlv(0x06, body.toByteArray())
    }

    /** [tag] EXPLICIT：上下文类、构造型，标签号大于 30 时用多字节的高位标签 */
    fun explicit(tag: Int, content: ByteArray): ByteArray {
        val header = if (tag < 31) byteArrayOf((0xA0 or tag).toByte()) else byteArrayOf(0xBF.toByte()) + base128(tag.toLong())
        return tlv(header, content)
    }

    private fun base128(value: Long): ByteArray {
        val out = ArrayDeque<Byte>()
        var rest = value
        out.addFirst((rest and 0x7F).toByte())
        rest = rest shr 7
        while (rest > 0) {
            out.addFirst(((rest and 0x7F) or 0x80).toByte())
            rest = rest shr 7
        }
        return out.toByteArray()
    }
}
