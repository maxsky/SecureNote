package cc.maxsky.securenote.device

import java.math.BigInteger
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.Base64

/**
 * 密钥证明的证书链核对（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）。
 *
 * RootSignals 在 TEE 里生成一把带随机 challenge 的 EC 密钥，把系统给的证书链交给这里。这里只给事实：签名是否逐级对得上、
 * 根是不是 Google 的、链上有没有被吊销的证书、证书里写的 bootloader 状态和系统校验状态。算不算 root、要不要提示，
 * 在 Dart 那边判断。
 *
 * 纯 JVM，不碰 Android 的接口：单元测试在电脑上跑（KeyAttestationTest），用自己造的根和证书链。
 *
 * 几个取舍：
 * - 根只比公钥（SubjectPublicKeyInfo 的 DER），不比整张证书：Google 的 RSA 根重签过几次，公钥没变。
 * - 吊销列表的序列号十六进制、十进制两种写法都查：Google 公布的列表本来就混着写（2026-12 的 1850 条里 995 条是十进制）。
 *   快照里带着吊销的原因，原样交给 Dart：KEY_COMPROMISE 说明那把证明密钥泄露了，root 之后的隐藏工具
 *   （拿泄露的密钥伪造「已锁定」的证明）用的就是这类，所以多张都被吊销时先报它，其次 CA_COMPROMISE。
 * - 不查证书的有效期：TEE 生成的叶证书有效期常常是随手填的（比如从 1970 年起），手机的时钟也可能不准；
 *   吊销靠吊销列表。
 * - RootOfTrust 只从 hardwareEnforced 里读：softwareEnforced 那一半是系统（不受 TEE 保护的部分）填的，root 之后能改。
 * - 证明的扩展只能出现在第一张：后面的证书也带它，说明有人拿另一台手机 TEE 里的密钥给伪造的证书签了名
 *   （那台手机的证明证书被接在了链中间），当作格式不对。
 * - DER 严格解析：不定长、非最短编码、长度越界、多余的尾部字节一律算错。解析出错时只给出链的三项，证书里的字段都是 null，
 *   Dart 那边当作「无法验证」，不会因此提示。
 */
object KeyAttestation {
    const val EXTENSION_OID = "1.3.6.1.4.1.11129.2.1.17"

    /** RootOfTrust 在 AuthorizationList 里的标签：[704] EXPLICIT */
    private const val TAG_ROOT_OF_TRUST = 704

    /** 没写原因的行（只有序列号的旧格式）记的原因 */
    const val UNSPECIFIED = "UNSPECIFIED"

    /** 多张都被吊销时先报哪个原因 */
    private val REASON_PRIORITY = listOf("KEY_COMPROMISE", "CA_COMPROMISE")

    /**
     * 吊销列表快照（attestation_revoked.txt）：# 开头是注释，其余每行「序列号 原因」（空格分隔，序列号小写、原因大写）。
     * 返回序列号 → 原因；只有序列号的行原因记为 [UNSPECIFIED]
     */
    fun parseRevoked(text: String): Map<String, String> =
        text.lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .associate { line ->
                val parts = line.split(Regex("\\s+"))
                parts[0].lowercase() to (parts.getOrNull(1)?.uppercase() ?: UNSPECIFIED)
            }

    /** 固定的根公钥（attestation_roots.txt）：# 开头是注释，其余每行一个 SubjectPublicKeyInfo 的 DER（标准 Base64） */
    fun parseRoots(text: String): List<ByteArray> =
        text.lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .map { Base64.getDecoder().decode(it) }
            .toList()

    /** 核对证书链（[0] 是新生成的密钥的证书，最后一张是根），只给事实，不下结论 */
    fun check(
        chain: List<X509Certificate>,
        challenge: ByteArray,
        roots: List<ByteArray>,
        revoked: Map<String, String>,
    ): Map<String, Any?> {
        val reasons = chain.mapNotNull { revokedReason(it, revoked) }
        val out = linkedMapOf<String, Any?>(
            "chainLength" to chain.size,
            "signaturesValid" to signaturesValid(chain),
            "googleRoot" to isGoogleRoot(chain, roots),
            "revoked" to reasons.isNotEmpty(),
            "revokedReason" to (REASON_PRIORITY.firstOrNull { it in reasons } ?: reasons.firstOrNull()),
            "challengeMatches" to null,
            "attestationVersion" to null,
            "securityLevel" to null,
            "keymasterVersion" to null,
            "deviceLocked" to null,
            "verifiedBootState" to null,
            "parseError" to null,
        )
        try {
            if (chain.isEmpty()) throw DerException("empty certificate chain")
            for (i in 1 until chain.size) {
                if (chain[i].getExtensionValue(EXTENSION_OID) != null) {
                    throw DerException("attestation extension also present in certificate $i")
                }
            }
            val value = chain[0].getExtensionValue(EXTENSION_OID) ?: throw DerException("attestation extension missing")
            val description = parseKeyDescription(unwrapOctetString(value))
            out["challengeMatches"] = MessageDigest.isEqual(description.challenge, challenge)
            out["attestationVersion"] = description.attestationVersion
            out["securityLevel"] = description.securityLevel
            out["keymasterVersion"] = description.keymasterVersion
            out["deviceLocked"] = description.rootOfTrust?.deviceLocked
            out["verifiedBootState"] = description.rootOfTrust?.verifiedBootState
        } catch (e: DerException) {
            out["parseError"] = e.message
        } catch (e: RuntimeException) {
            // 解析代码里没想到的情况：同样当作格式不对，不让异常带走整个检查
            out["parseError"] = "unexpected ${e.javaClass.simpleName}"
        }
        return out
    }

    /** 每一张都能用下一张的公钥验签，最后一张（根）能用自己的公钥验签 */
    private fun signaturesValid(chain: List<X509Certificate>): Boolean {
        if (chain.isEmpty()) return false
        return chain.indices.all { i ->
            val issuer = chain.getOrElse(i + 1) { chain[i] }
            try {
                chain[i].verify(issuer.publicKey)
                true
            } catch (e: Exception) {
                // 签名不对、算法不支持、公钥的类型对不上：都算验不过
                false
            }
        }
    }

    private fun isGoogleRoot(chain: List<X509Certificate>, roots: List<ByteArray>): Boolean {
        val key = chain.lastOrNull()?.publicKey?.encoded ?: return false
        return roots.any { it.contentEquals(key) }
    }

    /** 这张证书被吊销时的原因，没被吊销时 null */
    private fun revokedReason(cert: X509Certificate, revoked: Map<String, String>): String? {
        val serial = cert.serialNumber
        return revoked[serial.toString(16)] ?: revoked[serial.toString(10)]
    }

    private class RootOfTrust(val deviceLocked: Boolean, val verifiedBootState: Int)

    private class KeyDescription(
        val attestationVersion: Int,
        val securityLevel: Int,
        val keymasterVersion: Int,
        val challenge: ByteArray,
        val rootOfTrust: RootOfTrust?,
    )

    /** X509Certificate.getExtensionValue 给的是包着扩展值的 OCTET STRING，剥掉这一层 */
    private fun unwrapOctetString(encoded: ByteArray): ByteArray {
        val reader = DerReader(encoded, 0, encoded.size)
        val octets = reader.next(Der.UNIVERSAL, false, Der.OCTET_STRING, "extension value")
        reader.expectEnd("extension value")
        return octets.bytes()
    }

    /**
     * KeyDescription ::= SEQUENCE { attestationVersion INTEGER, attestationSecurityLevel ENUMERATED,
     * keymasterVersion INTEGER, keymasterSecurityLevel ENUMERATED, attestationChallenge OCTET STRING,
     * uniqueId OCTET STRING, softwareEnforced AuthorizationList, hardwareEnforced AuthorizationList }
     */
    private fun parseKeyDescription(der: ByteArray): KeyDescription {
        val outer = DerReader(der, 0, der.size)
        val sequence = outer.next(Der.UNIVERSAL, true, Der.SEQUENCE, "KeyDescription")
        outer.expectEnd("KeyDescription")
        val reader = sequence.reader()
        val attestationVersion = reader.next(Der.UNIVERSAL, false, Der.INTEGER, "attestationVersion").int()
        val securityLevel = reader.next(Der.UNIVERSAL, false, Der.ENUMERATED, "attestationSecurityLevel").int()
        val keymasterVersion = reader.next(Der.UNIVERSAL, false, Der.INTEGER, "keymasterVersion").int()
        reader.next(Der.UNIVERSAL, false, Der.ENUMERATED, "keymasterSecurityLevel").int()
        val challenge = reader.next(Der.UNIVERSAL, false, Der.OCTET_STRING, "attestationChallenge").bytes()
        reader.next(Der.UNIVERSAL, false, Der.OCTET_STRING, "uniqueId")
        val software = reader.next(Der.UNIVERSAL, true, Der.SEQUENCE, "softwareEnforced")
        val hardware = reader.next(Der.UNIVERSAL, true, Der.SEQUENCE, "hardwareEnforced")
        // 以后的版本可能在末尾加字段：每个都是完整的 TLV 就跳过
        while (reader.hasMore) reader.next()
        // softwareEnforced 里的 RootOfTrust 不算，但格式也要对
        findRootOfTrust(software, "softwareEnforced")
        val rootOfTrust = findRootOfTrust(hardware, "hardwareEnforced")
        return KeyDescription(attestationVersion, securityLevel, keymasterVersion, challenge, rootOfTrust)
    }

    /** AuthorizationList 里全是 [n] EXPLICIT，每个里面正好一个 TLV；不认识的跳过，RootOfTrust 只能有一个 */
    private fun findRootOfTrust(list: Tlv, what: String): RootOfTrust? {
        val reader = list.reader()
        var found: RootOfTrust? = null
        while (reader.hasMore) {
            val entry = reader.next()
            if (entry.tagClass != Der.CONTEXT || !entry.constructed) {
                throw DerException("unexpected element in $what")
            }
            val inner = entry.reader()
            val value = inner.next()
            inner.expectEnd("[${entry.tag}] in $what")
            if (entry.tag != TAG_ROOT_OF_TRUST) continue
            if (found != null) throw DerException("duplicate rootOfTrust in $what")
            found = parseRootOfTrust(value)
        }
        return found
    }

    /**
     * RootOfTrust ::= SEQUENCE { verifiedBootKey OCTET STRING, deviceLocked BOOLEAN, verifiedBootState ENUMERATED,
     * verifiedBootHash OCTET STRING（attestationVersion 3 起才有） }
     */
    private fun parseRootOfTrust(value: Tlv): RootOfTrust {
        value.expect(Der.UNIVERSAL, true, Der.SEQUENCE, "rootOfTrust")
        val reader = value.reader()
        reader.next(Der.UNIVERSAL, false, Der.OCTET_STRING, "verifiedBootKey")
        val deviceLocked = reader.next(Der.UNIVERSAL, false, Der.BOOLEAN, "deviceLocked").bool()
        val verifiedBootState = reader.next(Der.UNIVERSAL, false, Der.ENUMERATED, "verifiedBootState").int()
        if (reader.hasMore) reader.next(Der.UNIVERSAL, false, Der.OCTET_STRING, "verifiedBootHash")
        while (reader.hasMore) reader.next()
        return RootOfTrust(deviceLocked, verifiedBootState)
    }
}

/** DER 格式不对（截断、不定长、非最短编码、多余的字节……）。消息是英文短句，交给 Dart 时原样带上 */
private class DerException(message: String) : Exception(message)

private object Der {
    const val UNIVERSAL = 0
    const val CONTEXT = 2

    const val BOOLEAN = 1
    const val INTEGER = 2
    const val OCTET_STRING = 4
    const val ENUMERATED = 10
    const val SEQUENCE = 16
}

/** 一个 TLV：标签，值在 [data] 里的范围 */
private class Tlv(
    val data: ByteArray,
    val tagClass: Int,
    val constructed: Boolean,
    val tag: Int,
    val start: Int,
    val end: Int,
) {
    fun reader() = DerReader(data, start, end)

    fun bytes(): ByteArray = data.copyOfRange(start, end)

    fun expect(tagClass: Int, constructed: Boolean, tag: Int, what: String) {
        if (this.tagClass != tagClass || this.constructed != constructed || this.tag != tag) {
            throw DerException("unexpected tag for $what")
        }
    }

    /** INTEGER、ENUMERATED：最短编码，在 Int 范围内 */
    fun int(): Int {
        val length = end - start
        if (length == 0) throw DerException("empty integer")
        if (length > 1) {
            val first = data[start].toInt()
            val second = data[start + 1].toInt() and 0x80
            if ((first == 0 && second == 0) || (first == -1 && second != 0)) throw DerException("non-minimal integer")
        }
        val value = BigInteger(bytes())
        if (value.bitLength() > 31) throw DerException("integer out of range")
        return value.toInt()
    }

    /**
     * BOOLEAN：0x00 是 false，其它任何值都是 true（BER 的规则）。这里不按 DER 只认 0xFF：内容由 TEE 签名，伪造不了；
     * 严格只会让把 true 写成 0x01 的 TEE 变成「读不懂」，Google 服务端核对证明用的 BouncyCastle 也是非零即真。
     * 长度不是 1 照旧拒绝
     */
    fun bool(): Boolean {
        if (end - start != 1) throw DerException("bad boolean length")
        return data[start].toInt() != 0
    }
}

/** 在 [data] 的 [pos, end) 里逐个读 TLV */
private class DerReader(private val data: ByteArray, private var pos: Int, private val end: Int) {
    val hasMore: Boolean
        get() = pos < end

    fun expectEnd(what: String) {
        if (pos != end) throw DerException("trailing bytes after $what")
    }

    fun next(tagClass: Int, constructed: Boolean, tag: Int, what: String): Tlv {
        if (!hasMore) throw DerException("missing $what")
        return next().also { it.expect(tagClass, constructed, tag, what) }
    }

    fun next(): Tlv {
        if (!hasMore) throw DerException("unexpected end of data")
        val first = data[pos++].toInt() and 0xFF
        val tagClass = first ushr 6
        val constructed = (first and 0x20) != 0
        var tag = first and 0x1F
        if (tag == 0x1F) {
            // 高位标签：后面每个字节 7 位，最高位为 1 表示还有；最多 4 个字节，Int 放得下
            tag = 0
            var count = 0
            while (true) {
                if (!hasMore) throw DerException("truncated tag")
                val b = data[pos++].toInt() and 0xFF
                if (count == 0 && b == 0x80) throw DerException("non-minimal tag")
                if (++count > 4) throw DerException("tag number too large")
                tag = (tag shl 7) or (b and 0x7F)
                if ((b and 0x80) == 0) break
            }
            if (tag < 0x1F) throw DerException("non-minimal tag")
        }
        val length = readLength()
        if (length > end - pos) throw DerException("length exceeds data")
        val start = pos
        pos += length
        return Tlv(data, tagClass, constructed, tag, start, pos)
    }

    private fun readLength(): Int {
        if (!hasMore) throw DerException("truncated length")
        val first = data[pos++].toInt() and 0xFF
        if (first < 0x80) return first
        if (first == 0x80) throw DerException("indefinite length")
        val count = first and 0x7F
        if (count > 4) throw DerException("length too large")
        if (end - pos < count) throw DerException("truncated length")
        if (data[pos].toInt() == 0) throw DerException("non-minimal length")
        var value = 0L
        repeat(count) { value = (value shl 8) or (data[pos++].toLong() and 0xFF) }
        if (value < 0x80) throw DerException("non-minimal length")
        if (value > Int.MAX_VALUE) throw DerException("length too large")
        return value.toInt()
    }
}
