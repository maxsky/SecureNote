// 密文信封的封装与解封。规范见 docs/06-crypto-spec.md 第 5.1、5.2 节。
//
// 除附件内容外，私密笔记本的所有密文都是这一种格式：XChaCha20-Poly1305，
// 每次加密取一个新的 24 字节随机 nonce，附加认证数据把密文绑定到它所属的位置
// （实例、Vault Key、条目、种类，笔记正文再加修订号），换个位置就解不开。
//
// 这里的函数收发的都是字节。接口和数据库里存的是无填充的 Base64URL 文本，
// 在读写接口的那一层用 envelopeToText / envelopeFromText 转换，不另设一套「文本版」的加解密函数。
import { fromBase64Url, toBase64Url } from './base64url';
import {
    encodeEnvelopeAad,
    ENVELOPE_HEADER_BYTES,
    ENVELOPE_MAGIC,
    ENVELOPE_VERSION,
    type EnvelopeAad,
    type EnvelopeKind,
} from './envelope-format';
import { DecryptError } from './errors';
import { AEAD_NONCE_BYTES, AEAD_TAG_BYTES, aeadDecrypt } from './internal/aead';
import { sealEnvelopeWithNonce } from './internal/envelope';
import { randomBytes } from './random';

/** 信封比明文多出的字节数：4 字节文件头、24 字节 nonce、16 字节标签。 */
export const ENVELOPE_OVERHEAD_BYTES = ENVELOPE_HEADER_BYTES + AEAD_NONCE_BYTES + AEAD_TAG_BYTES;

/**
 * 加密并封装成信封：`SN | 版本 1 | 种类 | nonce | 密文+标签`。
 * nonce 每次由随机数发生器生成，接口上不能指定。
 * 参数不合法（密钥不是 32 字节、id 为空或含 `|`、修订号用错）时抛出 TypeError。
 */
export async function sealEnvelope(
    kind: EnvelopeKind,
    key: Uint8Array,
    plaintext: Uint8Array,
    aad: EnvelopeAad,
): Promise<Uint8Array<ArrayBuffer>> {
    return sealEnvelopeWithNonce(kind, key, randomBytes(AEAD_NONCE_BYTES), plaintext, aad);
}

/**
 * 解开信封，返回明文。调用方负责在用完后把返回值清零。
 *
 * 任何失败都是 DecryptError，而且不说明原因：信封太短、魔数或版本不对、
 * 信封里的种类与期望的不同、密文或标签被改过、密钥或附加认证数据对不上。
 */
export async function openEnvelope(
    kind: EnvelopeKind,
    key: Uint8Array,
    envelope: Uint8Array,
    aad: EnvelopeAad,
): Promise<Uint8Array> {
    let aadBytes: Uint8Array;
    try {
        aadBytes = encodeEnvelopeAad(kind, aad);
    } catch (cause) {
        throw new DecryptError({ cause });
    }
    if (
        envelope.length < ENVELOPE_OVERHEAD_BYTES ||
        envelope[0] !== ENVELOPE_MAGIC[0] ||
        envelope[1] !== ENVELOPE_MAGIC[1] ||
        envelope[2] !== ENVELOPE_VERSION ||
        envelope[3] !== kind
    ) {
        throw new DecryptError();
    }
    const nonce = envelope.subarray(ENVELOPE_HEADER_BYTES, ENVELOPE_HEADER_BYTES + AEAD_NONCE_BYTES);
    const sealed = envelope.subarray(ENVELOPE_HEADER_BYTES + AEAD_NONCE_BYTES);
    return aeadDecrypt(key, nonce, sealed, aadBytes);
}

/**
 * 把一个值按 JSON 加密：明文是 `JSON.stringify(value)` 的 UTF-8。
 * 用于笔记元数据、笔记正文、文件夹元数据、附件元数据。
 * 值不能表示成 JSON（例如 undefined）时抛出 TypeError。
 */
export async function sealJson(
    kind: EnvelopeKind,
    key: Uint8Array,
    value: unknown,
    aad: EnvelopeAad,
): Promise<Uint8Array<ArrayBuffer>> {
    const json = JSON.stringify(value) as string | undefined;
    if (json === undefined) throw new TypeError('This value cannot be represented as JSON');
    const plaintext = new TextEncoder().encode(json);
    try {
        return await sealEnvelope(kind, key, plaintext, aad);
    } finally {
        plaintext.fill(0);
    }
}

/**
 * 解开信封并按 JSON 解析。解密失败、明文不是合法的 UTF-8 或 JSON 时抛出 DecryptError。
 * 类型参数只是调用方的断言：这里不检查解析出来的结构，用之前要自己校验。
 */
export async function openJson<T = unknown>(
    kind: EnvelopeKind,
    key: Uint8Array,
    envelope: Uint8Array,
    aad: EnvelopeAad,
): Promise<T> {
    const plaintext = await openEnvelope(kind, key, envelope, aad);
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext)) as T;
    } catch {
        throw new DecryptError();
    } finally {
        plaintext.fill(0);
    }
}

/** 信封字节 → 接口和数据库里用的文本（无填充的 Base64URL）。 */
export function envelopeToText(envelope: Uint8Array): string {
    return toBase64Url(envelope);
}

/**
 * 接口和数据库里的文本 → 信封字节。
 * 文本来自服务端，不是合法的 Base64URL 时与其它解不开的情况一样抛出 DecryptError。
 */
export function envelopeFromText(text: string): Uint8Array<ArrayBuffer> {
    try {
        return fromBase64Url(text);
    } catch {
        throw new DecryptError();
    }
}
