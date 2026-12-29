// 浏览器这一侧的 WebAuthn：把服务端给的 JSON 参数变成认证器要的形式，再把认证器的回应变回 JSON。
//
// 新的浏览器有现成的 parseCreationOptionsFromJSON / toJSON，这里不用它们：各家支持的版本不一，
// 而转换本身只有十几行，自己做结果是确定的，也好测试。
//
// **PRF 的输出只在这里交给调用方，绝不放进要发给服务端的回应里**（docs/06-crypto-spec.md 第 4.2 节）。
import { fromBase64Url, toBase64Url } from '@securenote/crypto/lite';

/** 服务端给的参数：WebAuthn 规定的 JSON 形式，二进制字段是 Base64URL。 */
export type CeremonyOptions = Record<string, unknown>;

/** 要发给服务端的回应。 */
export type CredentialResponse = Record<string, unknown> & { id: string };

/** 用户取消了，或者认证器超时、不可用。浏览器故意不区分这几种情况。 */
export class PasskeyCancelledError extends Error {
    constructor() {
        super('The passkey operation was cancelled or timed out');
        this.name = 'PasskeyCancelledError';
    }
}

/** 这个认证器已经登记过了。 */
export class PasskeyAlreadyRegisteredError extends Error {
    constructor() {
        super('This passkey is already registered');
        this.name = 'PasskeyAlreadyRegisteredError';
    }
}

/** 浏览器不支持，或者当前页面不是安全上下文。 */
export class PasskeyUnsupportedError extends Error {
    constructor() {
        super('This browser does not support passkeys');
        this.name = 'PasskeyUnsupportedError';
    }
}

/** navigator.credentials 里用到的两个方法。测试时换成假的。 */
export interface CredentialsApi {
    create(options: CredentialCreationOptions): Promise<Credential | null>;
    get(options: CredentialRequestOptions): Promise<Credential | null>;
}

/** 解锁私密笔记本时给 PRF 扩展的输入。 */
export interface PrfInput {
    /** 所有凭据共用的输入 */
    first?: Uint8Array;
    /** 每个凭据各自的输入，键是凭据 id（Base64URL） */
    byCredential?: Record<string, Uint8Array>;
}

export interface RegistrationResult {
    response: CredentialResponse;
    /** 认证器在登记时声明了支持 PRF。没声明不代表不支持，要做一次带 PRF 的断言才知道 */
    prfEnabled: boolean;
}

export interface AssertionResult {
    response: CredentialResponse;
    /** PRF 的输出，32 字节。认证器不支持、或者这次没有要时为 null */
    prfOutput: Uint8Array | null;
}

/** 主机名是不是 IP 地址。Passkey 绑定的是域名，用 IP 访问时浏览器一律拒绝 */
export const isIpHost = (hostname: string): boolean =>
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');

export function isWebAuthnAvailable(): boolean {
    return (
        typeof window !== 'undefined' &&
        window.isSecureContext &&
        typeof window.PublicKeyCredential === 'function' &&
        typeof navigator.credentials?.create === 'function' &&
        !isIpHost(window.location.hostname)
    );
}

const bytes = (value: unknown): Uint8Array<ArrayBuffer> => fromBase64Url(typeof value === 'string' ? value : '');

/** 一段二进制数据的字节视图。认证器给的可能是 ArrayBuffer，也可能是某种视图 */
const view = (value: ArrayBuffer | ArrayBufferView): Uint8Array =>
    value instanceof ArrayBuffer
        ? new Uint8Array(value)
        : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);

const text = (value: ArrayBuffer | ArrayBufferView | null | undefined): string | undefined =>
    value ? toBase64Url(view(value)) : undefined;

/** 凭据描述符：id 从 Base64URL 变成字节，其余原样。 */
function descriptors(list: unknown): PublicKeyCredentialDescriptor[] | undefined {
    if (!Array.isArray(list)) return undefined;
    return list.map((item: Record<string, unknown>) => ({
        ...(item as unknown as PublicKeyCredentialDescriptor),
        id: bytes(item.id),
    }));
}

/** 登记用的参数：challenge、user.id、excludeCredentials 里的 id 变成字节。 */
export function toCreationOptions(json: CeremonyOptions): PublicKeyCredentialCreationOptions {
    const user = json.user as Record<string, unknown>;
    return {
        ...(json as unknown as PublicKeyCredentialCreationOptions),
        challenge: bytes(json.challenge),
        user: { ...(user as unknown as PublicKeyCredentialUserEntity), id: bytes(user.id) },
        excludeCredentials: descriptors(json.excludeCredentials),
    };
}

/** 断言用的参数：challenge 和 allowCredentials 里的 id 变成字节；需要时加上 PRF 扩展的输入。 */
export function toRequestOptions(json: CeremonyOptions, prf?: PrfInput): PublicKeyCredentialRequestOptions {
    const options: PublicKeyCredentialRequestOptions = {
        ...(json as unknown as PublicKeyCredentialRequestOptions),
        challenge: bytes(json.challenge),
        allowCredentials: descriptors(json.allowCredentials),
    };
    if (prf) {
        const extension: Record<string, unknown> = {};
        if (prf.first) extension.eval = { first: prf.first };
        if (prf.byCredential) {
            extension.evalByCredential = Object.fromEntries(
                Object.entries(prf.byCredential).map(([id, first]) => [id, { first }]),
            );
        }
        options.extensions = { ...options.extensions, prf: extension } as AuthenticationExtensionsClientInputs;
    }
    return options;
}

function rethrow(error: unknown): never {
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') throw new PasskeyCancelledError();
    if (name === 'InvalidStateError') throw new PasskeyAlreadyRegisteredError();
    if (name === 'NotSupportedError' || name === 'SecurityError') throw new PasskeyUnsupportedError();
    throw error;
}

const credentials = (): CredentialsApi => {
    if (!isWebAuthnAvailable()) throw new PasskeyUnsupportedError();
    return navigator.credentials;
};

/** 登记：调用认证器新建一个凭据。 */
export async function createCredential(
    options: CeremonyOptions,
    api: CredentialsApi = credentials(),
): Promise<RegistrationResult> {
    let credential: PublicKeyCredential | null;
    try {
        credential = (await api.create({ publicKey: toCreationOptions(options) })) as PublicKeyCredential | null;
    } catch (error) {
        rethrow(error);
    }
    if (!credential) throw new PasskeyCancelledError();
    const attestation = credential.response as AuthenticatorAttestationResponse;
    const extensions = credential.getClientExtensionResults() as { prf?: { enabled?: boolean } };
    return {
        response: {
            id: credential.id,
            rawId: text(credential.rawId)!,
            type: credential.type,
            authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
            // 只留「是否支持」这一项，别的扩展结果服务端用不上
            clientExtensionResults:
                extensions.prf?.enabled === undefined ? {} : { prf: { enabled: extensions.prf.enabled } },
            response: {
                clientDataJSON: text(attestation.clientDataJSON),
                attestationObject: text(attestation.attestationObject),
                transports: typeof attestation.getTransports === 'function' ? attestation.getTransports() : [],
            },
        },
        prfEnabled: extensions.prf?.enabled === true,
    };
}

/** 断言：让认证器用已有的凭据签名。带了 PRF 输入时，同时取回 PRF 的输出。 */
export async function getCredential(
    options: CeremonyOptions,
    prf?: PrfInput,
    api: CredentialsApi = credentials(),
): Promise<AssertionResult> {
    let credential: PublicKeyCredential | null;
    try {
        credential = (await api.get({ publicKey: toRequestOptions(options, prf) })) as PublicKeyCredential | null;
    } catch (error) {
        rethrow(error);
    }
    if (!credential) throw new PasskeyCancelledError();
    const assertion = credential.response as AuthenticatorAssertionResponse;
    const extensions = credential.getClientExtensionResults() as {
        prf?: { results?: { first?: ArrayBuffer | ArrayBufferView } };
    };
    const first = extensions.prf?.results?.first;
    return {
        response: {
            id: credential.id,
            rawId: text(credential.rawId)!,
            type: credential.type,
            authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
            // 这里永远是空的：PRF 的输出等价于解锁私密笔记本的钥匙，不能离开这台设备
            clientExtensionResults: {},
            response: {
                clientDataJSON: text(assertion.clientDataJSON),
                authenticatorData: text(assertion.authenticatorData),
                signature: text(assertion.signature),
                userHandle: text(assertion.userHandle),
            },
        },
        // 复制一份：调用方用完要清零，不能动认证器给的那块内存
        prfOutput: first ? new Uint8Array(view(first)) : null,
    };
}
