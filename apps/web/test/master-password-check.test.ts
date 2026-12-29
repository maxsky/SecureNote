// 二级密码不能和主密码相同：登录后内存里的摘要怎么比、什么时候没有（docs/06-crypto-spec.md 第 6 节）。
import { DEFAULT_KDF_PARAMS, toBase64Url } from '@securenote/crypto/lite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeriveLoginAuth } from '../app/features/auth/core/auth.service';
import {
    forgetMasterPassword,
    isMasterPassword,
    rememberMasterPassword,
} from '../app/features/auth/core/master-password-check';

const SALT = 'AAAAAAAAAAAAAAAAAAAAAA';
const derive: DeriveLoginAuth = async (password, salt, kdf) =>
    toBase64Url(
        new Uint8Array(
            await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${password}|${salt}|${kdf.iterations}`)),
        ),
    );
const remember = async (password: string, salt = SALT) =>
    rememberMasterPassword(await derive(password, salt, DEFAULT_KDF_PARAMS), salt, DEFAULT_KDF_PARAMS);

describe('和主密码比较', () => {
    beforeEach(forgetMasterPassword);

    it('相同的认得出，不同的放行', async () => {
        await remember('主密码-correct horse');
        await expect(isMasterPassword('主密码-correct horse', derive)).resolves.toBe(true);
        await expect(isMasterPassword('主密码-correct horsE', derive)).resolves.toBe(false);
    });

    it('改了主密码之后按新的比', async () => {
        await remember('旧的主密码');
        await remember('新的主密码', 'BBBBBBBBBBBBBBBBBBBBBA');
        await expect(isMasterPassword('旧的主密码', derive)).resolves.toBe(false);
        await expect(isMasterPassword('新的主密码', derive)).resolves.toBe(true);
    });

    it('没有记下过、会话结束之后：不比较，也不做派生', async () => {
        const spy = vi.fn(derive);
        await expect(isMasterPassword('主密码', spy)).resolves.toBe(false);
        await remember('主密码');
        forgetMasterPassword();
        await expect(isMasterPassword('主密码', spy)).resolves.toBe(false);
        expect(spy).not.toHaveBeenCalled();
    });

    it('正在算摘要时会话结束：算出来的不留', async () => {
        const auth = await derive('主密码', SALT, DEFAULT_KDF_PARAMS);
        const pending = rememberMasterPassword(auth, SALT, DEFAULT_KDF_PARAMS);
        forgetMasterPassword();
        await pending;
        await expect(isMasterPassword('主密码', derive)).resolves.toBe(false);
    });
});
