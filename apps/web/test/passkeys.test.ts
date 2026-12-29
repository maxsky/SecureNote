// Passkey 在浏览器这一侧的逻辑：参数和回应的转换、登记与登录的流程、错误的说明（docs/07-auth.md 第 5 节）。
import type { Passkey, Session } from '@securenote/api-contract';
import { fromBase64Url, toBase64Url } from '@securenote/crypto/lite';
import { describe, expect, it } from 'vitest';
import type { PasskeysGateway } from '../app/features/passkeys/core/passkeys.gateway';
import {
    type Authenticator,
    loginWithPasskey,
    NoPasskeyError,
    reauthWithPasskey,
    registerPasskey,
} from '../app/features/passkeys/core/passkeys.service';
import { describePasskeyError, PASSKEY_TEXT } from '../app/features/passkeys/core/texts';
import { describePasskey } from '../app/features/passkeys/core/usePasskeysSection';
import {
    createCredential,
    type CredentialsApi,
    getCredential,
    isIpHost,
    PasskeyAlreadyRegisteredError,
    PasskeyCancelledError,
    PasskeyUnsupportedError,
    toCreationOptions,
    toRequestOptions,
} from '../app/features/passkeys/core/webauthn';
import { ApiError } from '../app/features/shell/core/api';
import { formatListTime } from '../app/utils/helper/time';

const b64 = (...values: number[]): string => toBase64Url(Uint8Array.from(values));
const buffer = (...values: number[]): ArrayBuffer => Uint8Array.from(values).buffer;

const CREATION_OPTIONS = {
    rp: { id: 'note.example.com', name: 'SecureNote' },
    user: { id: b64(1, 2, 3), name: 'note.example.com', displayName: 'SecureNote' },
    challenge: b64(9, 9, 9, 9),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    excludeCredentials: [{ id: b64(7, 7), type: 'public-key', transports: ['internal'] }],
    authenticatorSelection: { userVerification: 'required' },
    extensions: { prf: {} },
};

const REQUEST_OPTIONS = {
    rpId: 'note.example.com',
    challenge: b64(5, 5, 5),
    allowCredentials: [{ id: b64(7, 7), type: 'public-key' }],
    userVerification: 'required',
};

describe('参数的转换', () => {
    it('登记：challenge、用户 id、要排除的凭据 id 从 Base64URL 变成字节，其余原样', () => {
        const options = toCreationOptions(CREATION_OPTIONS);
        expect(new Uint8Array(options.challenge as ArrayBuffer)).toEqual(Uint8Array.from([9, 9, 9, 9]));
        expect(new Uint8Array(options.user.id as ArrayBuffer)).toEqual(Uint8Array.from([1, 2, 3]));
        expect(options.user.name).toBe('note.example.com');
        expect(new Uint8Array(options.excludeCredentials![0]!.id as ArrayBuffer)).toEqual(Uint8Array.from([7, 7]));
        expect(options.excludeCredentials![0]!.transports).toEqual(['internal']);
        expect(options.rp).toEqual({ id: 'note.example.com', name: 'SecureNote' });
        expect(options.extensions).toEqual({ prf: {} });
    });

    it('断言：不要 PRF 时不带扩展', () => {
        const options = toRequestOptions(REQUEST_OPTIONS);
        expect(new Uint8Array(options.challenge as ArrayBuffer)).toEqual(Uint8Array.from([5, 5, 5]));
        expect(new Uint8Array(options.allowCredentials![0]!.id as ArrayBuffer)).toEqual(Uint8Array.from([7, 7]));
        expect(options.extensions).toBeUndefined();
    });

    it('断言：PRF 的输入可以是共用的，也可以每个凭据各一个', () => {
        const salt = Uint8Array.from([4, 4]);
        expect(toRequestOptions(REQUEST_OPTIONS, { first: salt }).extensions).toEqual({
            prf: { eval: { first: salt } },
        });
        expect(toRequestOptions(REQUEST_OPTIONS, { byCredential: { [b64(7, 7)]: salt } }).extensions).toEqual({
            prf: { evalByCredential: { [b64(7, 7)]: { first: salt } } },
        });
    });
});

/** 一个假的 navigator.credentials，记下收到的参数，返回给定的凭据。 */
function fakeCredentials(result: unknown, failure?: Error): CredentialsApi & { calls: unknown[] } {
    const calls: unknown[] = [];
    const run = (options: unknown) => {
        calls.push(options);
        return failure ? Promise.reject(failure) : Promise.resolve(result as Credential);
    };
    return { calls, create: run, get: run };
}

const named = (name: string): Error => Object.assign(new Error(name), { name });

describe('调用认证器', () => {
    const attestation = (prf?: { enabled?: boolean }) => ({
        id: b64(7, 7),
        rawId: buffer(7, 7),
        type: 'public-key',
        authenticatorAttachment: 'platform',
        response: {
            clientDataJSON: buffer(1),
            attestationObject: buffer(2, 2),
            getTransports: () => ['internal', 'hybrid'],
        },
        getClientExtensionResults: () => (prf ? { prf, credProps: { rk: true } } : {}),
    });

    it('登记：回应变回 JSON；认证器声明了支持 PRF 时如实带上', async () => {
        const api = fakeCredentials(attestation({ enabled: true }));
        const result = await createCredential(CREATION_OPTIONS, api);
        expect(result.prfEnabled).toBe(true);
        expect(result.response).toEqual({
            id: b64(7, 7),
            rawId: b64(7, 7),
            type: 'public-key',
            authenticatorAttachment: 'platform',
            clientExtensionResults: { prf: { enabled: true } },
            response: {
                clientDataJSON: b64(1),
                attestationObject: b64(2, 2),
                transports: ['internal', 'hybrid'],
            },
        });
        // 交给认证器的是字节，不是 Base64URL 文本
        expect((api.calls[0] as { publicKey: { challenge: Uint8Array } }).publicKey.challenge).toEqual(
            Uint8Array.from([9, 9, 9, 9]),
        );
    });

    it('登记：认证器没有声明 PRF 时按不支持算', async () => {
        expect((await createCredential(CREATION_OPTIONS, fakeCredentials(attestation()))).prfEnabled).toBe(false);
        expect(
            (await createCredential(CREATION_OPTIONS, fakeCredentials(attestation({ enabled: false })))).prfEnabled,
        ).toBe(false);
    });

    const assertion = (prfFirst?: ArrayBuffer | Uint8Array) => ({
        id: b64(7, 7),
        rawId: buffer(7, 7),
        type: 'public-key',
        authenticatorAttachment: null,
        response: {
            clientDataJSON: buffer(1),
            authenticatorData: buffer(2),
            signature: buffer(3, 3),
            userHandle: buffer(4),
        },
        getClientExtensionResults: () => (prfFirst ? { prf: { results: { first: prfFirst } } } : {}),
    });

    it('断言：PRF 的输出只交给调用方，要发给服务端的回应里没有它', async () => {
        const secret = Uint8Array.from({ length: 32 }, (_, i) => i + 100);
        const result = await getCredential(
            REQUEST_OPTIONS,
            { first: Uint8Array.from([1]) },
            fakeCredentials(assertion(secret.buffer)),
        );
        expect(result.prfOutput).toEqual(secret);
        expect(result.response.clientExtensionResults).toEqual({});
        const sent = JSON.stringify(result.response);
        expect(sent).not.toContain(toBase64Url(secret));
        expect(sent).not.toContain('prf');
        expect(result.response.response).toEqual({
            clientDataJSON: b64(1),
            authenticatorData: b64(2),
            signature: b64(3, 3),
            userHandle: b64(4),
        });
    });

    it('断言：PRF 的输出是一份副本，而且认得带偏移的视图', async () => {
        const backing = Uint8Array.from([0, 0, 8, 9, 0]);
        const result = await getCredential(REQUEST_OPTIONS, {}, fakeCredentials(assertion(backing.subarray(2, 4))));
        expect(result.prfOutput).toEqual(Uint8Array.from([8, 9]));
        result.prfOutput!.fill(0);
        expect(backing).toEqual(Uint8Array.from([0, 0, 8, 9, 0]));
    });

    it('认证器不支持 PRF、或者这次没有要：输出是 null', async () => {
        expect((await getCredential(REQUEST_OPTIONS, undefined, fakeCredentials(assertion()))).prfOutput).toBeNull();
    });

    it('浏览器的各种失败归成三种：取消、已经登记过、不支持', async () => {
        const failing = (name: string) => fakeCredentials(null, named(name));
        await expect(getCredential(REQUEST_OPTIONS, undefined, failing('NotAllowedError'))).rejects.toBeInstanceOf(
            PasskeyCancelledError,
        );
        await expect(getCredential(REQUEST_OPTIONS, undefined, failing('AbortError'))).rejects.toBeInstanceOf(
            PasskeyCancelledError,
        );
        await expect(createCredential(CREATION_OPTIONS, failing('InvalidStateError'))).rejects.toBeInstanceOf(
            PasskeyAlreadyRegisteredError,
        );
        await expect(createCredential(CREATION_OPTIONS, failing('NotSupportedError'))).rejects.toBeInstanceOf(
            PasskeyUnsupportedError,
        );
        await expect(createCredential(CREATION_OPTIONS, failing('SecurityError'))).rejects.toBeInstanceOf(
            PasskeyUnsupportedError,
        );
        // 认证器什么都没给
        await expect(getCredential(REQUEST_OPTIONS, undefined, fakeCredentials(null))).rejects.toBeInstanceOf(
            PasskeyCancelledError,
        );
        // 不认识的错误原样抛出
        await expect(getCredential(REQUEST_OPTIONS, undefined, failing('DataError'))).rejects.toMatchObject({
            name: 'DataError',
        });
    });
});

const passkey = (fields: Partial<Passkey> = {}): Passkey => ({
    id: 'p1',
    credential_id: 'Bwc',
    name: '办公室的电脑',
    prf_capable: false,
    has_keyslot: false,
    created_at: Date.UTC(2026, 10, 20, 8, 0),
    last_used_at: null,
    ...fields,
});

const SESSION: Session = {
    id: 's1',
    kind: 'web',
    device_name: 'Chrome',
    created_at: 1,
    last_seen_at: 1,
    expires_at: 2,
    current: true,
    locked: false,
};

/** 一个记录调用的假网关。 */
function fakeGateway(overrides: Partial<PasskeysGateway> = {}) {
    const calls: [string, ...unknown[]][] = [];
    const record =
        <T>(name: string, result: T) =>
        (...args: unknown[]): Promise<T> => {
            calls.push([name, ...args]);
            return Promise.resolve(result);
        };
    const gateway: PasskeysGateway = {
        list: record('list', []),
        registrationOptions: record('registrationOptions', { options: CREATION_OPTIONS, expires_at: 1 }),
        register: record('register', passkey()),
        update: record('update', passkey({ prf_capable: true })),
        remove: record('remove', undefined),
        loginOptions: record('loginOptions', { options: REQUEST_OPTIONS, expires_at: 1 }),
        login: record('login', SESSION),
        reauth: record('reauth', undefined),
        ...overrides,
    };
    return { gateway, calls };
}

const RESPONSE = { id: b64(7, 7), type: 'public-key' };

const authenticator = (prfEnabled = false): Authenticator => ({
    create: () => Promise.resolve({ response: RESPONSE, prfEnabled }),
    get: () => Promise.resolve({ response: RESPONSE, prfOutput: null }),
});

describe('登记的流程', () => {
    it('取参数、调用认证器、提交回应；认证器没声明 PRF 时不去标记', async () => {
        const { gateway, calls } = fakeGateway();
        const result = await registerPasskey({ gateway, authenticator: authenticator(false) }, '办公室的电脑');
        expect(result).toEqual(passkey());
        expect(calls).toEqual([['registrationOptions'], ['register', RESPONSE, '办公室的电脑']]);
    });

    it('认证器声明了支持 PRF：登记之后顺手标上', async () => {
        const { gateway, calls } = fakeGateway();
        const result = await registerPasskey({ gateway, authenticator: authenticator(true) }, 'a');
        expect(result.prf_capable).toBe(true);
        expect(calls.at(-1)).toEqual(['update', 'p1', { prf_capable: true }]);
    });

    it('标记没成不影响登记本身', async () => {
        const { gateway } = fakeGateway({ update: () => Promise.reject(new ApiError('network_error', 0, '')) });
        expect(await registerPasskey({ gateway, authenticator: authenticator(true) }, 'a')).toEqual(passkey());
    });

    it('用户在认证器那里取消：不提交任何东西', async () => {
        const { gateway, calls } = fakeGateway();
        const cancelling: Authenticator = {
            ...authenticator(),
            create: () => Promise.reject(new PasskeyCancelledError()),
        };
        await expect(registerPasskey({ gateway, authenticator: cancelling }, 'a')).rejects.toBeInstanceOf(
            PasskeyCancelledError,
        );
        expect(calls).toEqual([['registrationOptions']]);
    });
});

describe('登录和再次验证的流程', () => {
    it('登录：取 challenge、调用认证器、提交，得到会话', async () => {
        const { gateway, calls } = fakeGateway();
        expect(await loginWithPasskey({ gateway, authenticator: authenticator() }, 'Chrome · Windows')).toEqual(
            SESSION,
        );
        expect(calls).toEqual([['loginOptions'], ['login', RESPONSE, 'Chrome · Windows']]);
    });

    it('实例还没有登记任何 Passkey：不调用认证器', async () => {
        const { gateway, calls } = fakeGateway({
            loginOptions: () =>
                Promise.resolve({ options: { ...REQUEST_OPTIONS, allowCredentials: [] }, expires_at: 1 }),
        });
        let asked = false;
        const watching: Authenticator = {
            ...authenticator(),
            get: () => {
                asked = true;
                return authenticator().get(REQUEST_OPTIONS);
            },
        };
        await expect(loginWithPasskey({ gateway, authenticator: watching }, 'x')).rejects.toBeInstanceOf(
            NoPasskeyError,
        );
        await expect(reauthWithPasskey({ gateway, authenticator: watching })).rejects.toBeInstanceOf(NoPasskeyError);
        expect(asked).toBe(false);
        expect(calls).toEqual([]);
    });

    it('再次验证：用的是登录的 challenge，提交到再次验证的接口', async () => {
        const { gateway, calls } = fakeGateway();
        await reauthWithPasskey({ gateway, authenticator: authenticator() });
        expect(calls).toEqual([['loginOptions'], ['reauth', RESPONSE]]);
    });
});

describe('界面上的说明', () => {
    it('一个 Passkey 能做什么', () => {
        const now = Date.UTC(2026, 10, 27, 8, 0);
        expect(describePasskey(passkey(), now)).toEqual({
            ability: PASSKEY_TEXT.loginOnly,
            times: `${PASSKEY_TEXT.created(formatListTime(passkey().created_at, now))} · ${PASSKEY_TEXT.neverUsed}`,
        });
        expect(describePasskey(passkey({ prf_capable: true }), now).ability).toBe(PASSKEY_TEXT.canUnlock);
        expect(describePasskey(passkey({ prf_capable: true, has_keyslot: true }), now).ability).toBe(
            PASSKEY_TEXT.unlockReady,
        );
        const used = Date.UTC(2026, 10, 26, 8, 0);
        expect(describePasskey(passkey({ last_used_at: used }), now).times).toContain(
            PASSKEY_TEXT.lastUsed(formatListTime(used, now)),
        );
    });

    it('错误的说明：用户自己取消的不提示', () => {
        expect(describePasskeyError(new PasskeyCancelledError())).toBeNull();
        expect(describePasskeyError(new PasskeyUnsupportedError())).toBe(PASSKEY_TEXT.unsupported);
        expect(describePasskeyError(new NoPasskeyError())).toContain('主密码');
        expect(describePasskeyError(new ApiError('invalid_credentials', 401, ''))).toContain('没有通过');
        expect(describePasskeyError(new ApiError('invalid_request', 400, ''))).toContain('超时');
        expect(describePasskeyError(new ApiError('conflict', 409, '', { max: 20 }))).toContain('20 个');
        expect(describePasskeyError(new ApiError('conflict', 409, ''))).toContain('已经登记过');
        expect(describePasskeyError(new ApiError('network_error', 0, ''))).toBeTruthy();
    });
});

it('用 IP 地址访问时没有 Passkey：它绑定的是域名', () => {
    expect(['127.0.0.1', '192.168.1.20', '[::1]'].every(isIpHost)).toBe(true);
    expect(['localhost', 'note.example.com', 'sn.user.workers.dev', '1.example.com'].some(isIpHost)).toBe(false);
});

// 这一条守住转换函数用的编解码与服务端一致：无填充的 Base64URL
it('Base64URL 往返', () => {
    expect(fromBase64Url(b64(250, 251, 252, 253))).toEqual(Uint8Array.from([250, 251, 252, 253]));
    expect(b64(250, 251, 252, 253)).not.toMatch(/[+/=]/);
});
