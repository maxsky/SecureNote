// 用指定的 nonce 封装信封。
//
// 【内部文件】不从包的入口导出，package.json 的 exports 里也没有它。
// 规范要求正式代码的 nonce 只能来自随机数发生器（docs/06-crypto-spec.md 第 8 节），
// 所以公开的 sealEnvelope 不接受 nonce；能传 nonce 的版本放在这里，
// 只有 envelope.ts、测试和生成测试向量的脚本引用。
import {
    encodeEnvelopeAad,
    ENVELOPE_HEADER_BYTES,
    ENVELOPE_MAGIC,
    ENVELOPE_VERSION,
    type EnvelopeAad,
    type EnvelopeKind,
} from '../envelope-format';
import { AEAD_NONCE_BYTES, aeadEncrypt } from './aead';

/**
 * 封装信封：`SN | 版本 | 种类 | nonce | 密文+标签`。
 * 同一把密钥下重复使用 nonce 会彻底破坏保密性，所以这个函数不能出现在正式的调用路径上。
 */
export async function sealEnvelopeWithNonce(
    kind: EnvelopeKind,
    key: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    aad: EnvelopeAad,
): Promise<Uint8Array<ArrayBuffer>> {
    const aadBytes = encodeEnvelopeAad(kind, aad);
    const sealed = await aeadEncrypt(key, nonce, plaintext, aadBytes);
    const envelope = new Uint8Array(ENVELOPE_HEADER_BYTES + AEAD_NONCE_BYTES + sealed.length);
    envelope[0] = ENVELOPE_MAGIC[0];
    envelope[1] = ENVELOPE_MAGIC[1];
    envelope[2] = ENVELOPE_VERSION;
    envelope[3] = kind;
    envelope.set(nonce, ENVELOPE_HEADER_BYTES);
    envelope.set(sealed, ENVELOPE_HEADER_BYTES + AEAD_NONCE_BYTES);
    return envelope;
}
