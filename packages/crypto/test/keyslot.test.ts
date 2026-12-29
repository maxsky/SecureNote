import kdfVectors from '@securenote/shared/vectors/kdf.json' with { type: 'json' };
import keyslotVectors from '@securenote/shared/vectors/keyslot.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import {
    argon2id,
    DecryptError,
    DEFAULT_KDF_PARAMS,
    derivePrfKek,
    deriveRecoveryKeys,
    deriveVaultPasswordKeys,
    ENVELOPE_KIND,
    formatRecoveryKey,
    fromBase64Url,
    generateDek,
    generateRecoveryKey,
    generateVaultKey,
    HKDF_INFO_PREFIX,
    hkdfSha256,
    type KdfParams,
    LOGIN_AUTH_LABEL,
    openEnvelope,
    parseRecoveryKey,
    PRF_KEK_LABEL,
    RECOVERY_AUTH_LABEL,
    RECOVERY_KEK_LABEL,
    sealEnvelope,
    toBase64Url,
    UnsupportedKdfParamsError,
    unwrapDek,
    unwrapVaultKey,
    VAULT_AUTH_LABEL,
    VAULT_KEK_LABEL,
    WeakKdfParamsError,
    wrapDek,
    wrapVaultKey,
} from '../src';
import { sealEnvelopeWithNonce } from '../src/internal/envelope';
import { fromHex, toHex, utf8 } from './helpers';

type SlotVector = (typeof keyslotVectors.vectors)[number];

const slotAad = (v: SlotVector) => ({ instanceId: v.instance_id, vkId: v.vk_id, slotId: v.slot_id });

/** 密钥槽这一步对三种槽都一样：用 KEK 和给定的 nonce 封装，逐字节比对；再解开，得到 Vault Key。 */
async function expectSlot(v: SlotVector, kek: Uint8Array): Promise<void> {
    expect(toHex(kek)).toBe(v.kek_hex);
    const sealed = await sealEnvelopeWithNonce(
        ENVELOPE_KIND.keyslot,
        kek,
        fromHex(v.nonce_hex),
        fromHex(v.vault_key_hex),
        {
            instanceId: v.instance_id,
            vkId: v.vk_id,
            itemId: v.slot_id,
        },
    );
    expect(toHex(sealed)).toBe(v.envelope_hex);
    expect(toBase64Url(sealed)).toBe(v.envelope_base64url);
    const vaultKey = await unwrapVaultKey(kek, fromBase64Url(v.envelope_base64url), slotAad(v));
    expect(toHex(vaultKey)).toBe(v.vault_key_hex);
}

describe('HKDF 的标签', () => {
    it('与规范第 3 节一致', () => {
        expect(kdfVectors.hkdf_info).toEqual({
            login_auth: `${HKDF_INFO_PREFIX}${LOGIN_AUTH_LABEL}`,
            vault_kek: `${HKDF_INFO_PREFIX}${VAULT_KEK_LABEL}`,
            vault_auth: `${HKDF_INFO_PREFIX}${VAULT_AUTH_LABEL}`,
            recovery_kek: `${HKDF_INFO_PREFIX}${RECOVERY_KEK_LABEL}`,
            recovery_auth: `${HKDF_INFO_PREFIX}${RECOVERY_AUTH_LABEL}`,
            prf_kek: `${HKDF_INFO_PREFIX}${PRF_KEK_LABEL}`,
        });
        expect(Object.values(kdfVectors.hkdf_info)).toEqual([
            'securenote/v1/login-auth',
            'securenote/v1/vault-kek',
            'securenote/v1/vault-auth',
            'securenote/v1/recovery-kek',
            'securenote/v1/recovery-auth',
            'securenote/v1/prf-kek',
        ]);
    });

    for (const v of kdfVectors.hkdf_vectors) {
        it(`各标签的输出与向量一致：${v.name}`, async () => {
            const labels: Record<keyof typeof v.okm_hex, string> = {
                login_auth: LOGIN_AUTH_LABEL,
                vault_kek: VAULT_KEK_LABEL,
                vault_auth: VAULT_AUTH_LABEL,
                recovery_kek: RECOVERY_KEK_LABEL,
                recovery_auth: RECOVERY_AUTH_LABEL,
                prf_kek: PRF_KEK_LABEL,
            };
            for (const [key, label] of Object.entries(labels)) {
                const okm = await hkdfSha256(fromHex(v.ikm_hex), label);
                expect(toHex(okm), key).toBe(v.okm_hex[key as keyof typeof v.okm_hex]);
            }
            // 同一个输入、不同的标签，输出两两不同
            expect(new Set(Object.values(v.okm_hex)).size).toBe(6);
        });
    }

    it('hkdf_vectors 的前几条与 vectors 里的同名条目对得上', () => {
        for (const v of kdfVectors.vectors) {
            const derived = kdfVectors.hkdf_vectors.find((h) => h.name === v.name)!;
            expect(derived.ikm_hex, v.name).toBe(v.argon2id_hex);
            expect(derived.okm_hex.login_auth, v.name).toBe(v.login_auth_hex);
        }
    });
});

describe('从解锁手段到 Vault Key 的完整链路，与测试向量逐字节一致', () => {
    it('向量覆盖二级密码（默认参数和下限参数）、恢复密钥、Passkey 三种槽', () => {
        expect(keyslotVectors.vectors.map((v) => `${v.slot_type}:${v.name}`)).toEqual([
            'password:password-default',
            'recovery:recovery',
            'passkey:passkey-prf',
            'password:password-floor',
        ]);
    });

    for (const v of keyslotVectors.vectors) {
        it(`${v.name}：${v.note}`, async () => {
            if (v.slot_type === 'password') {
                const kdf = v.kdf as KdfParams;
                expect(toHex(utf8(v.password!))).toBe(v.password_utf8_hex);
                expect(toHex(fromBase64Url(v.salt_base64url!))).toBe(v.salt_hex);

                // 分步：Argon2id → 两个标签的 HKDF
                const vpKey = await argon2id(v.password!, fromHex(v.salt_hex!), kdf);
                expect(toHex(vpKey)).toBe(v.argon2id_hex);
                expect(toHex(await hkdfSha256(vpKey, VAULT_KEK_LABEL))).toBe(v.kek_hex);
                expect(toHex(await hkdfSha256(vpKey, VAULT_AUTH_LABEL))).toBe(v.auth_hex);

                // 一步到位的接口
                const keys = await deriveVaultPasswordKeys(v.password!, v.salt_base64url!, kdf);
                expect(keys.auth).toBe(v.auth_base64url);
                expect(toHex(fromBase64Url(keys.auth))).toBe(v.auth_hex);
                await expectSlot(v, keys.kek);
            } else if (v.slot_type === 'recovery') {
                const recoveryKey = fromHex(v.recovery_key_hex!);
                expect(await formatRecoveryKey(recoveryKey)).toBe(v.recovery_key_display);

                // 从主人抄下来的写法出发
                const keys = await deriveRecoveryKeys(await parseRecoveryKey(v.recovery_key_display!));
                expect(keys.auth).toBe(v.auth_base64url);
                expect(toHex(fromBase64Url(keys.auth))).toBe(v.auth_hex);
                await expectSlot(v, keys.kek);
            } else {
                expect(v.slot_type).toBe('passkey');
                await expectSlot(v, await derivePrfKek(fromHex(v.prf_output_hex!)));
            }
        });
    }

    it('同一个私密笔记本的三个槽解出的是同一把 Vault Key', () => {
        const sameVault = keyslotVectors.vectors.filter((v) => v.name !== 'password-floor');
        expect(new Set(sameVault.map((v) => v.vault_key_hex)).size).toBe(1);
        expect(new Set(sameVault.map((v) => v.kek_hex)).size).toBe(3);
        expect(new Set(sameVault.map((v) => v.slot_id)).size).toBe(3);
    });

    it('二级密码输错时解不开密钥槽', async () => {
        const v = keyslotVectors.vectors.find((x) => x.name === 'password-floor')!;
        const wrong = await deriveVaultPasswordKeys(`${v.password!}!`, v.salt_base64url!, v.kdf as KdfParams);
        expect(wrong.auth).not.toBe(v.auth_base64url);
        await expect(unwrapVaultKey(wrong.kek, fromHex(v.envelope_hex), slotAad(v))).rejects.toThrow(DecryptError);
    });
});

describe('密钥派生', () => {
    const SALT = 'AAECAwQFBgcICQoLDA0ODw';
    const FLOOR: KdfParams = { alg: 'argon2id', memory_kib: 32768, iterations: 2, parallelism: 1 };

    it('KEK 是 32 字节，认证值是 32 字节的 Base64URL，两者不同', async () => {
        const keys = await deriveVaultPasswordKeys('二级密码', SALT, FLOOR);
        expect(keys.kek).toHaveLength(32);
        expect(keys.auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(toBase64Url(keys.kek)).not.toBe(keys.auth);
    });

    it('同一个口令和盐，登录认证值与私密笔记本的两把密钥互不相同', async () => {
        const master = await argon2id('same password', fromBase64Url(SALT), FLOOR);
        const outputs = new Set<string>();
        for (const label of [LOGIN_AUTH_LABEL, VAULT_KEK_LABEL, VAULT_AUTH_LABEL]) {
            outputs.add(toHex(await hkdfSha256(master, label)));
        }
        expect(outputs.size).toBe(3);
    });

    it('口令不裁剪空白', async () => {
        const a = await deriveVaultPasswordKeys('pass word', SALT, FLOOR);
        const b = await deriveVaultPasswordKeys('pass word ', SALT, FLOOR);
        expect(a.auth).not.toBe(b.auth);
    });

    it('参数低于下限或不能计算时，在做任何计算之前拒绝', async () => {
        const weak: KdfParams = { ...DEFAULT_KDF_PARAMS, memory_kib: 1024 };
        await expect(deriveVaultPasswordKeys('password', SALT, weak)).rejects.toThrow(WeakKdfParamsError);
        await expect(deriveVaultPasswordKeys('password', '不是盐', weak)).rejects.toThrow(WeakKdfParamsError);
        await expect(deriveVaultPasswordKeys('password', '不是盐', FLOOR)).rejects.toThrow(UnsupportedKdfParamsError);
        await expect(deriveVaultPasswordKeys('password', 'AAECAwQFBgc', FLOOR)).rejects.toThrow(
            UnsupportedKdfParamsError,
        );
    });

    it('恢复密钥和 PRF 输出必须是 32 字节', async () => {
        await expect(deriveRecoveryKeys(new Uint8Array(31))).rejects.toThrow(TypeError);
        await expect(deriveRecoveryKeys(new Uint8Array(34))).rejects.toThrow(TypeError);
        await expect(derivePrfKek(new Uint8Array(0))).rejects.toThrow(TypeError);
        await expect(derivePrfKek(new Uint8Array(64))).rejects.toThrow(TypeError);
    });

    it('不清零调用方传入的恢复密钥和 PRF 输出', async () => {
        const recoveryKey = generateRecoveryKey();
        const before = toHex(recoveryKey);
        await deriveRecoveryKeys(recoveryKey);
        await derivePrfKek(recoveryKey);
        expect(toHex(recoveryKey)).toBe(before);
    });

    it('恢复密钥的 KEK 和认证值不同，也不同于把它当 PRF 输出时的 KEK', async () => {
        const secret = generateRecoveryKey();
        const recovery = await deriveRecoveryKeys(secret);
        const prfKek = await derivePrfKek(secret);
        const all = new Set([toHex(recovery.kek), toHex(fromBase64Url(recovery.auth)), toHex(prfKek)]);
        expect(all.size).toBe(3);
    });
});

describe('随机密钥', () => {
    it('Vault Key、DEK、恢复密钥都是 32 字节，每次不同', () => {
        const keys = [
            generateVaultKey(),
            generateVaultKey(),
            generateDek(),
            generateDek(),
            generateRecoveryKey(),
            generateRecoveryKey(),
        ];
        for (const key of keys) expect(key).toHaveLength(32);
        expect(new Set(keys.map(toHex)).size).toBe(6);
    });
});

describe('包裹 Vault Key 与 DEK', () => {
    const slot = { instanceId: 'instance-1', vkId: 'vk-1', slotId: 'slot-1' };
    const item = { instanceId: 'instance-1', vkId: 'vk-1', itemId: 'note-1' };

    it('密钥槽：包裹后能解回同一把 Vault Key，信封种类是 1', async () => {
        const kek = generateDek();
        const vaultKey = generateVaultKey();
        const envelope = await wrapVaultKey(kek, vaultKey, slot);
        expect(Array.from(envelope.subarray(0, 4))).toEqual([0x53, 0x4e, 1, 1]);
        expect(envelope).toHaveLength(32 + 44);
        expect(toHex(await unwrapVaultKey(kek, envelope, slot))).toBe(toHex(vaultKey));
    });

    it('被加密的 DEK：包裹后能解回同一把 DEK，信封种类是 2', async () => {
        const vaultKey = generateVaultKey();
        const dek = generateDek();
        const envelope = await wrapDek(vaultKey, dek, item);
        expect(Array.from(envelope.subarray(0, 4))).toEqual([0x53, 0x4e, 1, 2]);
        expect(toHex(await unwrapDek(vaultKey, envelope, item))).toBe(toHex(dek));
    });

    it('KEK、槽 id、Vault Key 的 id、实例 id 任何一个不对都解不开', async () => {
        const kek = generateDek();
        const envelope = await wrapVaultKey(kek, generateVaultKey(), slot);
        await expect(unwrapVaultKey(generateDek(), envelope, slot)).rejects.toThrow(DecryptError);
        await expect(unwrapVaultKey(kek, envelope, { ...slot, slotId: 'slot-2' })).rejects.toThrow(DecryptError);
        await expect(unwrapVaultKey(kek, envelope, { ...slot, vkId: 'vk-2' })).rejects.toThrow(DecryptError);
        await expect(unwrapVaultKey(kek, envelope, { ...slot, instanceId: 'other' })).rejects.toThrow(DecryptError);
    });

    it('一条笔记的 DEK 不能当成另一条笔记的来解', async () => {
        const vaultKey = generateVaultKey();
        const envelope = await wrapDek(vaultKey, generateDek(), item);
        await expect(unwrapDek(vaultKey, envelope, { ...item, itemId: 'note-2' })).rejects.toThrow(DecryptError);
    });

    it('密钥槽和被加密的 DEK 不能互相冒充，即使密钥和 id 都相同', async () => {
        const key = generateVaultKey();
        const sameIds = { instanceId: 'instance-1', vkId: 'vk-1', itemId: 'same-id', slotId: 'same-id' };
        const keyslot = await wrapVaultKey(key, generateVaultKey(), sameIds);
        await expect(unwrapDek(key, keyslot, sameIds)).rejects.toThrow(DecryptError);
        const relabelled = new Uint8Array(keyslot);
        relabelled[3] = ENVELOPE_KIND.wrappedDek;
        await expect(unwrapDek(key, relabelled, sameIds)).rejects.toThrow(DecryptError);
    });

    it('只包裹 32 字节的密钥', async () => {
        const key = generateVaultKey();
        await expect(wrapVaultKey(key, new Uint8Array(31), slot)).rejects.toThrow(TypeError);
        await expect(wrapDek(key, new Uint8Array(33), item)).rejects.toThrow(TypeError);
        await expect(wrapVaultKey(new Uint8Array(16), generateVaultKey(), slot)).rejects.toThrow(TypeError);
    });

    it('解出来的不是 32 字节时按解密失败处理', async () => {
        const key = generateVaultKey();
        const aad = { instanceId: slot.instanceId, vkId: slot.vkId, itemId: slot.slotId };
        const short = await sealEnvelope(ENVELOPE_KIND.keyslot, key, new Uint8Array(31), aad);
        // 信封本身是完好的，能用通用接口解开
        expect(await openEnvelope(ENVELOPE_KIND.keyslot, key, short, aad)).toHaveLength(31);
        await expect(unwrapVaultKey(key, short, slot)).rejects.toThrow(DecryptError);
    });
});
