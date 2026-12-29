// Vault Key 与 DEK 的包裹。规范见 docs/06-crypto-spec.md 第 2、4、5.1 节。
//
// 密钥槽 = 被某种解锁手段的 KEK 加密过的 Vault Key（信封种类 1，条目 id 是密钥槽 id）。
// 被加密的 DEK = 用 Vault Key 加密的 DEK（信封种类 2，条目 id 是笔记、文件夹或附件的 id）。
import { openEnvelope, sealEnvelope } from './envelope';
import { ENVELOPE_KIND, type EnvelopeKind } from './envelope-format';
import { DecryptError } from './errors';
import { KEY_BYTES } from './random';

/** 密钥槽所在的位置。 */
export interface KeyslotAad {
    instanceId: string;
    vkId: string;
    /** 密钥槽 id */
    slotId: string;
}

/** 被加密的 DEK 所在的位置。 */
export interface WrappedDekAad {
    instanceId: string;
    vkId: string;
    /** DEK 所属条目的 id：笔记、文件夹或附件 */
    itemId: string;
}

function assertKey(key: Uint8Array, what: string): void {
    if (key.length !== KEY_BYTES) throw new TypeError(`${what} must be ${KEY_BYTES} bytes`);
}

/** 解出来的必须正好是一把 32 字节的密钥；不是的话清零并按解密失败处理。 */
async function openKey(
    kind: EnvelopeKind,
    key: Uint8Array,
    envelope: Uint8Array,
    aad: { instanceId: string; vkId: string; itemId: string },
): Promise<Uint8Array> {
    const plaintext = await openEnvelope(kind, key, envelope, aad);
    if (plaintext.length !== KEY_BYTES) {
        plaintext.fill(0);
        throw new DecryptError();
    }
    return plaintext;
}

/** 用某个解锁手段的 KEK 加密 Vault Key，得到密钥槽的密文信封。 */
export async function wrapVaultKey(
    kek: Uint8Array,
    vaultKey: Uint8Array,
    aad: KeyslotAad,
): Promise<Uint8Array<ArrayBuffer>> {
    assertKey(vaultKey, 'Vault Key');
    return sealEnvelope(ENVELOPE_KIND.keyslot, kek, vaultKey, {
        instanceId: aad.instanceId,
        vkId: aad.vkId,
        itemId: aad.slotId,
    });
}

/**
 * 用 KEK 解开密钥槽，得到 Vault Key。KEK 不对（也就是二级密码或恢复密钥输错了）时抛出 DecryptError。
 * 调用方负责在上锁时把返回值清零。
 */
export async function unwrapVaultKey(kek: Uint8Array, envelope: Uint8Array, aad: KeyslotAad): Promise<Uint8Array> {
    return openKey(ENVELOPE_KIND.keyslot, kek, envelope, {
        instanceId: aad.instanceId,
        vkId: aad.vkId,
        itemId: aad.slotId,
    });
}

/** 用 Vault Key 加密一把 DEK。 */
export async function wrapDek(
    vaultKey: Uint8Array,
    dek: Uint8Array,
    aad: WrappedDekAad,
): Promise<Uint8Array<ArrayBuffer>> {
    assertKey(dek, 'DEK');
    return sealEnvelope(ENVELOPE_KIND.wrappedDek, vaultKey, dek, {
        instanceId: aad.instanceId,
        vkId: aad.vkId,
        itemId: aad.itemId,
    });
}

/** 用 Vault Key 解出一把 DEK。调用方负责在用完后把返回值清零。 */
export async function unwrapDek(vaultKey: Uint8Array, envelope: Uint8Array, aad: WrappedDekAad): Promise<Uint8Array> {
    return openKey(ENVELOPE_KIND.wrappedDek, vaultKey, envelope, {
        instanceId: aad.instanceId,
        vkId: aad.vkId,
        itemId: aad.itemId,
    });
}
