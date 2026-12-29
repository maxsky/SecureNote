// 测试共用的小工具。这里的 SHA-256 和十六进制转换用 Node 自带的实现，不经过被测的代码。
import { createHash } from 'node:crypto';

export const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
export const fromHex = (hex: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(hex, 'hex'));
export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
export const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/**
 * 向量文件里「按规则生成的明文」（pattern-v1）：第 i 个字节 = (i + floor(i / 251)) mod 256。
 * 测试里单独实现一遍，不引用生成向量的脚本。
 */
export function patternBytes(length: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = (i + Math.floor(i / 251)) & 0xff;
    return bytes;
}

/** 向量里的 aad 字段 → 接口用的 EnvelopeAad。revision 为 null 表示不带修订号。 */
export function toAad(aad: { instance_id: string; vk_id: string; item_id: string; revision: number | null }): {
    instanceId: string;
    vkId: string;
    itemId: string;
    revision?: number;
} {
    return {
        instanceId: aad.instance_id,
        vkId: aad.vk_id,
        itemId: aad.item_id,
        ...(aad.revision === null ? {} : { revision: aad.revision }),
    };
}
