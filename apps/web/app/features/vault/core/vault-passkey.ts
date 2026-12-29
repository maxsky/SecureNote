// 用 Passkey 解锁私密笔记本（docs/06-crypto-spec.md 第 4.2 节，docs/07-auth.md 第 5、7 节）。
//
// Passkey 的 PRF 扩展对同一个输入（prf_salt）总是给出同一段 32 字节的输出，而且只有认证器给得出来。
// 用它派生一把 KEK，把 Vault Key 包起来存到服务端（一个密钥槽），以后做一次带 PRF 的断言就能解开：
//
//   建立密钥槽（要求已经解锁）：生成 prf_salt → 带 PRF 的断言 → PRF 输出 → KEK → 包住 Vault Key → 提交
//   解锁：取 challenge 和每个凭据的 prf_salt → 带 PRF 的断言 → 断言发给服务端换密钥槽 → KEK 解出 Vault Key
//
// **PRF 的输出只在这台设备上用**：发给服务端的只有断言（webauthn.ts 保证里面没有扩展的结果）、
// prf_salt 和包好的密文。输出和 KEK 用完就清零。
//
// 这里不依赖 Vue，也不直接碰浏览器和接口：都由调用方传入，流程本身可以单独测试。
// 方向是 vault 用 passkeys 的东西，反过来不行（features/passkeys 不认识私密笔记本）。
import { fromBase64Url, toBase64Url } from '@securenote/crypto/lite';
import type { AssertionResult, CeremonyOptions, PrfInput } from '../../passkeys/core/webauthn';
import type { VaultCrypto } from './crypto';
import type { VaultKeys } from './vault-library';
import type { VaultApi, VaultUnlock } from './vault.api';

/** Passkey 这一侧要做的事。正式的实现在 vault.store.ts 里，接的是 features/passkeys。 */
export interface VaultPasskeyHost {
    /**
     * 一个新的断言 challenge（用的是登录的那个接口）。建立密钥槽时只是借它让认证器做一次带 PRF 的断言，
     * 断言本身不发给服务端
     */
    assertionOptions(): Promise<CeremonyOptions>;
    /** 让认证器做一次带 PRF 的断言 */
    authenticate(options: CeremonyOptions, prf: PrfInput): Promise<AssertionResult>;
    /** 记下这个 Passkey 能不能给出 PRF 输出 */
    markPrf(passkeyId: string, capable: boolean): Promise<void>;
}

/** 这个 Passkey 给不出 PRF 的输出：认证器不支持，它只能用来登录。 */
export class PasskeyPrfUnavailableError extends Error {
    constructor() {
        super('This passkey gave no PRF output');
        this.name = 'PasskeyPrfUnavailableError';
    }
}

/** 做断言的不是要建立密钥槽的那个 Passkey。 */
export class PasskeyMismatchError extends Error {
    constructor() {
        super('The assertion came from a different passkey');
        this.name = 'PasskeyMismatchError';
    }
}

/** 要给它建立密钥槽的 Passkey（接口返回的那一行里用到的几项）。 */
export interface PasskeyTarget {
    id: string;
    /** 认证器给出的凭据 id，Base64URL */
    credential_id: string;
    prf_capable: boolean;
}

export interface PasskeySlotDeps {
    api: Pick<VaultApi, 'addPasskeySlot'>;
    crypto: Pick<VaultCrypto, 'derivePrfKek' | 'wrapVaultKey' | 'envelopeToText'>;
    host: VaultPasskeyHost;
    newId(): string;
    /** 32 字节的随机数 */
    randomSalt(): Uint8Array;
    /** 提交之前再确认一次：等认证器的这段时间里没有上锁 */
    stillUnlocked(): boolean;
    /** 等的时候上了锁 */
    lockedError(): Error;
}

/**
 * 为一个 Passkey 建立密钥槽。断言被限定在这一个凭据上，回来之后再核对一次真的是它。
 * 拿不到 PRF 输出时把它标成「仅可登录」并抛出 PasskeyPrfUnavailableError。
 */
export async function createPasskeySlot(deps: PasskeySlotDeps, keys: VaultKeys, passkey: PasskeyTarget): Promise<void> {
    const salt = deps.randomSalt();
    const options = await deps.host.assertionOptions();
    // 只让被点的那一个凭据应答。服务端给的清单里有它时沿用那一项（带着传输方式的提示）
    const listed = Array.isArray(options.allowCredentials)
        ? (options.allowCredentials as Record<string, unknown>[]).filter((item) => item.id === passkey.credential_id)
        : [];
    const assertion = await deps.host.authenticate(
        {
            ...options,
            allowCredentials: listed.length > 0 ? listed : [{ type: 'public-key', id: passkey.credential_id }],
        },
        { byCredential: { [passkey.credential_id]: salt } },
    );
    const output = assertion.prfOutput;
    try {
        if (assertion.response.id !== passkey.credential_id) throw new PasskeyMismatchError();
        if (!output) {
            // 登记时它声明过支持，实际给不出来：改回去，界面上按「仅可登录」显示
            if (passkey.prf_capable) await deps.host.markPrf(passkey.id, false).catch(() => undefined);
            throw new PasskeyPrfUnavailableError();
        }
        const kek = await deps.crypto.derivePrfKek(output);
        try {
            const slotId = deps.newId();
            const wrapped = await deps.crypto.wrapVaultKey(kek, keys.vaultKey, {
                instanceId: keys.instanceId,
                vkId: keys.vkId,
                slotId,
            });
            if (!deps.stillUnlocked()) throw deps.lockedError();
            // 服务端只给确认过支持 PRF 的 Passkey 建密钥槽
            if (!passkey.prf_capable) await deps.host.markPrf(passkey.id, true);
            await deps.api.addPasskeySlot({
                passkey_id: passkey.id,
                prf_salt: toBase64Url(salt),
                id: slotId,
                wrapped_vk: deps.crypto.envelopeToText(wrapped),
            });
        } finally {
            kek.fill(0);
        }
    } finally {
        output?.fill(0);
    }
}

export interface PasskeyUnlockDeps {
    api: Pick<VaultApi, 'passkeyUnlockOptions' | 'unlockWithPasskey'>;
    crypto: Pick<VaultCrypto, 'derivePrfKek'>;
    host: Pick<VaultPasskeyHost, 'authenticate'>;
}

/**
 * 用 Passkey 向服务端换取密钥槽，同时得到能解开它的 KEK。调用方用完 KEK 要清零。
 * 认证器没有给出 PRF 输出时不向服务端提交断言：换来了密钥槽也解不开，白白在服务端留下一个解锁态。
 */
export async function unlockGrantWithPasskey(
    deps: PasskeyUnlockDeps,
    onVerifying?: () => void,
): Promise<{ kek: Uint8Array; grant: VaultUnlock }> {
    const start = await deps.api.passkeyUnlockOptions();
    const byCredential: Record<string, Uint8Array> = {};
    for (const item of start.prf_salts) byCredential[item.credential_id] = fromBase64Url(item.prf_salt);
    const assertion = await deps.host.authenticate(start.options, { byCredential });
    const output = assertion.prfOutput;
    try {
        if (!output) throw new PasskeyPrfUnavailableError();
        onVerifying?.();
        const grant = await deps.api.unlockWithPasskey(assertion.response);
        return { kek: await deps.crypto.derivePrfKek(output), grant };
    } finally {
        output?.fill(0);
    }
}
