// 用 Passkey 解锁私密笔记本：建立密钥槽、解锁（app/features/vault/core/vault-passkey.ts，以及状态机里接它的两个方法）。
// 加密包是真的；认证器是一个假的：对同一个凭据和同一个输入总是给出同一段 PRF 输出，像真的那样。
// 贯穿始终的一条：PRF 的输出不出现在任何发给服务端的内容里。
import * as vaultCrypto from '@securenote/crypto';
import { DEFAULT_KDF_PARAMS, fromBase64Url, toBase64Url } from '@securenote/crypto/lite';
import { describe, expect, it, vi } from 'vitest';
import {
    type AssertionResult,
    type CeremonyOptions,
    PasskeyCancelledError,
    type PrfInput,
} from '../app/features/passkeys/core/webauthn';
import { describeVaultPasskeyError, VAULT_TEXT } from '../app/features/vault/core/texts';
import { VaultController, VaultError } from '../app/features/vault/core/vault-controller';
import type { VaultKeys } from '../app/features/vault/core/vault-library';
import {
    createPasskeySlot,
    PasskeyMismatchError,
    PasskeyPrfUnavailableError,
    unlockGrantWithPasskey,
    type VaultPasskeyHost,
} from '../app/features/vault/core/vault-passkey';
import type { DeriveVaultKeys } from '../app/features/vault/core/vault-setup';
import { FakeVaultGate } from './support/fake-vault';

const INSTANCE_ID = '0192f3a4-0000-7000-8000-000000000001';
const PASSWORD = '二级密码-correct horse';
const LAPTOP = { id: 'pk-laptop', credential_id: toBase64Url(new Uint8Array(16).fill(1)), prf_capable: true };
const PHONE = { id: 'pk-phone', credential_id: toBase64Url(new Uint8Array(16).fill(2)), prf_capable: true };

const sha256 = async (text: string): Promise<Uint8Array> =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

const fakeDerive: DeriveVaultKeys = async (password, salt) => ({
    kek: await sha256(`kek|${password}|${salt}`),
    auth: toBase64Url(await sha256(`auth|${password}|${salt}`)),
});

/**
 * 假的认证器。用哪个凭据应答由测试指定（默认是清单里的第一个）；
 * PRF 输出是「凭据 + 这个凭据的输入」的哈希，没有给它输入的凭据没有输出。
 */
function fakeAuthenticator(options: { prf?: boolean } = {}) {
    const state = {
        /** 用户在认证器上选了哪个凭据。null 表示选清单里的第一个 */
        pick: null as string | null,
        prf: options.prf ?? true,
        cancel: false,
        /** 每次断言收到的参数 */
        calls: [] as { options: CeremonyOptions; prf: PrfInput }[],
        /** 给出过的每一段 PRF 输出（副本），用来检查它们没有出现在请求里 */
        outputs: [] as Uint8Array[],
        /** 给调用方的那一块内存，用来检查用完有没有清零 */
        handed: [] as Uint8Array[],
        marked: [] as [string, boolean][],
        /** 认证器应答之前要等的事（模拟用户迟迟不按指纹） */
        gate: null as Promise<void> | null,
    };
    const host: VaultPasskeyHost = {
        assertionOptions: async () => ({
            challenge: 'bG9naW4tY2hhbGxlbmdl',
            rpId: 'note.example',
            userVerification: 'required',
            allowCredentials: [
                { type: 'public-key', id: LAPTOP.credential_id, transports: ['internal'] },
                { type: 'public-key', id: PHONE.credential_id, transports: ['hybrid'] },
            ],
        }),
        async authenticate(ceremony, prf): Promise<AssertionResult> {
            state.calls.push({ options: ceremony, prf });
            if (state.gate) await state.gate;
            if (state.cancel) throw new PasskeyCancelledError();
            const allowed = (ceremony.allowCredentials as { id: string }[]).map((item) => item.id);
            const credential = state.pick ?? allowed[0]!;
            const input = prf.byCredential?.[credential] ?? prf.first;
            let prfOutput: Uint8Array | null = null;
            if (state.prf && input) {
                prfOutput = await sha256(`prf|${credential}|${toBase64Url(input)}`);
                state.outputs.push(new Uint8Array(prfOutput));
                state.handed.push(prfOutput);
            }
            return {
                // 和 webauthn.ts 一样：发给服务端的回应里没有扩展的结果
                response: {
                    id: credential,
                    type: 'public-key',
                    clientExtensionResults: {},
                    response: { signature: 's' },
                },
                prfOutput,
            };
        },
        markPrf: async (id, capable) => void state.marked.push([id, capable]),
    };
    return { host, state };
}

function setup(options: { passkeys?: boolean; prf?: boolean } = {}) {
    const gate = new FakeVaultGate();
    gate.passkeys.set(LAPTOP.id, { credential_id: LAPTOP.credential_id, prf_capable: true });
    gate.passkeys.set(PHONE.id, { credential_id: PHONE.credential_id, prf_capable: true });
    const authenticator = fakeAuthenticator({ prf: options.prf });
    const derive = vi.fn(fakeDerive);
    let opened: VaultKeys | null = null;
    let slot = 0;
    const controller = new VaultController({
        api: gate,
        loadCrypto: async () => vaultCrypto,
        deriveVaultKeys: derive,
        instanceId: () => INSTANCE_ID,
        host: {
            open: async (keys) => void (opened = keys),
            settle: async () => undefined,
            close: () => undefined,
        },
        ...(options.passkeys === false
            ? {}
            : {
                  passkeys: authenticator.host,
                  newId: () => `00000000-0000-7000-8000-0000000000${(++slot + 16).toString(16)}`,
              }),
        announceLock: () => undefined,
        onState: () => undefined,
    });
    /** 发给服务端的全部内容里有没有哪一段 PRF 输出（几种写法都查） */
    const leaked = (): boolean =>
        authenticator.state.outputs.some((output) =>
            [toBase64Url(output), Buffer.from(output).toString('base64'), Buffer.from(output).toString('hex')].some(
                (form) => gate.wire.includes(form),
            ),
        );
    return {
        gate,
        controller,
        derive,
        authenticator: authenticator.state,
        host: authenticator.host,
        opened: () => opened,
        leaked,
    };
}

async function createVault(t: ReturnType<typeof setup>): Promise<Uint8Array> {
    const prepared = await t.controller.prepareCreation(PASSWORD, DEFAULT_KDF_PARAMS);
    const vaultKey = new Uint8Array(prepared.vaultKey);
    await t.controller.commitCreation(prepared);
    return vaultKey;
}

describe('建立密钥槽', () => {
    it('断言限定在被点的那个凭据上，带着新生成的 32 字节盐；提交的是盐和包好的 Vault Key', async () => {
        const t = setup();
        await createVault(t);
        expect(t.controller.current.passkeyUnlock).toBe(false);
        await t.controller.addPasskeySlot(PHONE);

        // 只允许这一个凭据应答，PRF 的输入也只给它
        const [call] = t.authenticator.calls;
        expect(call!.options.allowCredentials).toEqual([
            { type: 'public-key', id: PHONE.credential_id, transports: ['hybrid'] },
        ]);
        expect(call!.options.challenge).toBe('bG9naW4tY2hhbGxlbmdl');
        expect(Object.keys(call!.prf.byCredential!)).toEqual([PHONE.credential_id]);
        expect(call!.prf.byCredential![PHONE.credential_id]).toHaveLength(32);
        expect(call!.prf.first).toBeUndefined();

        const slot = t.gate.passkeySlots.get(PHONE.id)!;
        expect(Object.keys(slot).sort()).toEqual(['id', 'passkey_id', 'prf_salt', 'wrapped_vk']);
        expect(fromBase64Url(slot.prf_salt)).toEqual(call!.prf.byCredential![PHONE.credential_id]);
        // 密钥槽的密文：信封的版本和种类（种类 1 是密钥槽）
        expect(slot.wrapped_vk.startsWith('U04B')).toBe(true);

        // PRF 的输出没有发出去，交回来的那块内存也清零了
        expect(t.authenticator.outputs).toHaveLength(1);
        expect(t.leaked()).toBe(false);
        expect(t.authenticator.handed[0]).toEqual(new Uint8Array(32));
        // 现在有可以用来解锁的 Passkey 了
        expect(t.controller.current.passkeyUnlock).toBe(true);
        expect(t.authenticator.marked).toEqual([]);
    });

    it('每次建立都换新的盐', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.addPasskeySlot(LAPTOP);
        const first = t.gate.passkeySlots.get(LAPTOP.id)!.prf_salt;
        await t.controller.addPasskeySlot(LAPTOP);
        expect(t.gate.passkeySlots.get(LAPTOP.id)!.prf_salt).not.toBe(first);
    });

    it('做断言的不是被点的那个 Passkey：不建立', async () => {
        const t = setup();
        await createVault(t);
        t.authenticator.pick = LAPTOP.credential_id;
        await expect(t.controller.addPasskeySlot(PHONE)).rejects.toBeInstanceOf(PasskeyMismatchError);
        expect(t.gate.passkeySlots.size).toBe(0);
        expect(t.gate.count('passkey-slot')).toBe(0);
    });

    it('拿不到 PRF 输出：把它改标成「仅可登录」，不建立', async () => {
        const t = setup({ prf: false });
        await createVault(t);
        await expect(t.controller.addPasskeySlot(LAPTOP)).rejects.toBeInstanceOf(PasskeyPrfUnavailableError);
        expect(t.authenticator.marked).toEqual([[LAPTOP.id, false]]);
        expect(t.gate.count('passkey-slot')).toBe(0);
        expect(t.controller.current.passkeyUnlock).toBe(false);
    });

    it('登记时没有声明、实际给得出 PRF 输出的：先标成可以解锁，再建立（服务端只认确认过的）', async () => {
        const t = setup();
        await createVault(t);
        t.gate.passkeys.set(LAPTOP.id, { credential_id: LAPTOP.credential_id, prf_capable: false });
        t.authenticator.marked = [];
        const host: VaultPasskeyHost = {
            ...t.host,
            markPrf: async (id, capable) => {
                t.authenticator.marked.push([id, capable]);
                t.gate.passkeys.set(id, { credential_id: LAPTOP.credential_id, prf_capable: capable });
            },
        };
        const prepared = await vaultCrypto.generateVaultKey();
        await createPasskeySlot(
            {
                api: t.gate,
                crypto: vaultCrypto,
                host,
                newId: () => '00000000-0000-7000-8000-0000000000ff',
                randomSalt: () => new Uint8Array(32).fill(7),
                stillUnlocked: () => true,
                lockedError: () => new Error('locked'),
            },
            { vaultKey: prepared, vkId: t.gate.vault!.vk_id, instanceId: INSTANCE_ID },
            { ...LAPTOP, prf_capable: false },
        );
        expect(t.authenticator.marked).toEqual([[LAPTOP.id, true]]);
        expect(t.gate.passkeySlots.get(LAPTOP.id)!.prf_salt).toBe(toBase64Url(new Uint8Array(32).fill(7)));
    });

    it('要求已经解锁；等认证器的这段时间里上了锁：不提交', async () => {
        const t = setup();
        await createVault(t);
        let press!: () => void;
        t.authenticator.gate = new Promise<void>((resolve) => (press = resolve));
        const pending = t.controller.addPasskeySlot(LAPTOP).catch((error: unknown) => error);
        await vi.waitFor(() => expect(t.authenticator.calls).toHaveLength(1));
        await t.controller.lock('manual');
        press();
        const error = await pending;
        expect(error).toBeInstanceOf(VaultError);
        expect((error as VaultError).code).toBe('locked');
        expect(t.gate.count('passkey-slot')).toBe(0);

        await expect(t.controller.addPasskeySlot(LAPTOP)).rejects.toMatchObject({ code: 'locked' });
    });

    it('用户在认证器那里取消：原样抛出，什么都没有提交', async () => {
        const t = setup();
        await createVault(t);
        t.authenticator.cancel = true;
        await expect(t.controller.addPasskeySlot(LAPTOP)).rejects.toBeInstanceOf(PasskeyCancelledError);
        expect(t.gate.count('passkey-slot')).toBe(0);
    });
});

describe('用 Passkey 解锁', () => {
    it('全程不用二级密码：断言发给服务端换密钥槽，PRF 输出留在本机解出同一把 Vault Key', async () => {
        const t = setup();
        const vaultKey = await createVault(t);
        await t.controller.addPasskeySlot(LAPTOP);
        await t.controller.addPasskeySlot(PHONE);
        await t.controller.lock('manual');
        expect(t.gate.unlocked).toBe(false);
        t.derive.mockClear();
        t.authenticator.calls.length = 0;

        // 用户在认证器上选了手机上的那个
        t.authenticator.pick = PHONE.credential_id;
        const stages: string[] = [];
        await t.controller.unlockWithPasskey((stage) => stages.push(stage));

        expect(t.controller.current).toMatchObject({ phase: 'unlocked', lockReason: null });
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
        expect(t.gate.unlocked).toBe(true);
        expect(stages).toEqual(['verifying', 'decrypting']);
        expect(t.derive).not.toHaveBeenCalled();
        expect(t.gate.count('unlock')).toBe(0);

        // 每个凭据各自的盐放在 evalByCredential 里
        const [call] = t.authenticator.calls;
        expect(Object.keys(call!.prf.byCredential!).sort()).toEqual([LAPTOP.credential_id, PHONE.credential_id].sort());
        expect(toBase64Url(call!.prf.byCredential![PHONE.credential_id]!)).toBe(
            t.gate.passkeySlots.get(PHONE.id)!.prf_salt,
        );
        // 发给服务端的是断言本身
        const sent = t.gate.requests.find((request) => request.op === 'unlock-passkey')!.body as Record<
            string,
            unknown
        >;
        expect(sent).toMatchObject({ id: PHONE.credential_id, clientExtensionResults: {} });
        expect(t.leaked()).toBe(false);
        for (const handed of t.authenticator.handed) expect(handed).toEqual(new Uint8Array(32));
    });

    it('认证器没有给出 PRF 输出：不向服务端提交断言，仍然上着锁', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.addPasskeySlot(LAPTOP);
        await t.controller.lock('manual');
        t.authenticator.prf = false;
        await expect(t.controller.unlockWithPasskey()).rejects.toBeInstanceOf(PasskeyPrfUnavailableError);
        expect(t.gate.count('unlock-passkey')).toBe(0);
        expect(t.gate.unlocked).toBe(false);
        expect(t.controller.current.phase).toBe('locked');
    });

    it('PRF 输出对不上密钥槽（盐被换过）：解不开，服务端那边的解锁态不留着', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.addPasskeySlot(LAPTOP);
        await t.controller.lock('manual');
        const slot = t.gate.passkeySlots.get(LAPTOP.id)!;
        t.gate.passkeySlots.set(LAPTOP.id, { ...slot, prf_salt: toBase64Url(new Uint8Array(32).fill(9)) });
        await expect(t.controller.unlockWithPasskey()).rejects.toMatchObject({ code: 'keyslot_unreadable' });
        expect(t.gate.unlocked).toBe(false);
        expect(t.controller.current.phase).toBe('locked');
    });

    it('没有可以用来解锁的 Passkey、没有接上 Passkey、用户取消：各有各的错误，都不算解锁', async () => {
        const none = setup();
        await createVault(none);
        await none.controller.lock('manual');
        await expect(none.controller.unlockWithPasskey()).rejects.toMatchObject({ code: 'not_found' });
        expect(none.authenticator.calls).toHaveLength(0);

        const unsupported = setup({ passkeys: false });
        await createVault(unsupported);
        await expect(unsupported.controller.addPasskeySlot(LAPTOP)).rejects.toMatchObject({ code: 'no_passkey' });
        await unsupported.controller.lock('manual');
        await expect(unsupported.controller.unlockWithPasskey()).rejects.toMatchObject({ code: 'no_passkey' });

        const cancelled = setup();
        await createVault(cancelled);
        await cancelled.controller.addPasskeySlot(LAPTOP);
        await cancelled.controller.lock('manual');
        cancelled.authenticator.cancel = true;
        await expect(cancelled.controller.unlockWithPasskey()).rejects.toBeInstanceOf(PasskeyCancelledError);
        expect(cancelled.gate.count('unlock-passkey')).toBe(0);
        expect(cancelled.controller.current.phase).toBe('locked');
    });

    it('unlockGrantWithPasskey 给出的 KEK 就是建立时用的那一把', async () => {
        const t = setup();
        const vaultKey = await createVault(t);
        await t.controller.addPasskeySlot(LAPTOP);
        const { kek, grant } = await unlockGrantWithPasskey({ api: t.gate, crypto: vaultCrypto, host: t.host });
        expect(grant.keyslot).toMatchObject({ kind: 'passkey', id: t.gate.passkeySlots.get(LAPTOP.id)!.id });
        const opened = await vaultCrypto.unwrapVaultKey(kek, vaultCrypto.envelopeFromText(grant.keyslot.wrapped_vk), {
            instanceId: INSTANCE_ID,
            vkId: grant.vk_id,
            slotId: grant.keyslot.id,
        });
        expect(opened).toEqual(vaultKey);
    });
});

describe('给用户看的说明', () => {
    const text = VAULT_TEXT.passkey;

    it('用户自己取消的不提示；别的各有说法', () => {
        expect(describeVaultPasskeyError(new PasskeyCancelledError())).toBeNull();
        expect(describeVaultPasskeyError(new PasskeyPrfUnavailableError())).toBe(text.unlockNoPrf);
        // 建立密钥槽时带着 Passkey 的名称
        expect(describeVaultPasskeyError(new PasskeyPrfUnavailableError(), '办公室的电脑')).toBe(text.noPrf);
        expect(describeVaultPasskeyError(new PasskeyMismatchError(), '办公室的电脑')).toContain('「办公室的电脑」');
        expect(describeVaultPasskeyError(new VaultError('locked'))).toContain('已上锁');
    });
});
