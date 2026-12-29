// 解密与恢复密钥的错误类型。这个文件不引用 libsodium，主线程可以直接用（见 lite.ts）。

/**
 * 解密失败。
 *
 * 魔数、版本、种类不符，密文被改动，密钥或附加认证数据对不上，全部是同一个错误、同一条消息：
 * 调用方（以及能看到报错的人）不应当能分辨是哪一步没过。
 *
 * 只有一种情况会带 cause：传进来的参数本身就不可能解得开（密钥不是 32 字节、id 是空串、
 * 笔记正文没给修订号之类）。这些只取决于调用方自己的参数，与密文内容无关，带上是为了方便查错。
 */
export class DecryptError extends Error {
    constructor(options?: { cause?: unknown }) {
        super('Decryption failed', options);
        this.name = 'DecryptError';
    }
}

/** 恢复密钥哪里不对。`checksum` 也包括末尾的填充位不为 0：两者都说明抄错了字符。 */
export type InvalidRecoveryKeyReason = 'character' | 'length' | 'checksum';

/** 输入的恢复密钥不合法：出现了不认识的字符、长度不对，或者校验和对不上。 */
export class InvalidRecoveryKeyError extends Error {
    constructor(readonly reason: InvalidRecoveryKeyReason) {
        super(
            {
                character: 'The recovery key contains unknown characters',
                length: 'The recovery key has the wrong length',
                checksum: 'The recovery key checksum is wrong',
            }[reason],
        );
        this.name = 'InvalidRecoveryKeyError';
    }
}
