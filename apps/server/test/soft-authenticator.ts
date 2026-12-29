// 测试用的软件认证器：只用 WebCrypto，手工构造 WebAuthn 的注册和断言数据（none 证明格式；ES256、ES384、EdDSA）。
// 真实的浏览器和认证器在端到端测试里用 Chrome 的虚拟认证器验证。

const encoder = new TextEncoder();

export function b64url(bytes: Uint8Array | ArrayBuffer): string {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let text = '';
    for (const byte of u8) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(text: string): Uint8Array {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
    return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

const sha256 = async (data: Uint8Array): Promise<Uint8Array> =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', data));

/** 认证器支持的签名算法。 */
export type SoftAlgorithm = 'ES256' | 'ES384' | 'EdDSA';

/** 各算法的 COSE 编号、WebCrypto 参数和 COSE_Key 的曲线编号。 */
const ALGORITHMS: Record<
    SoftAlgorithm,
    { cose: number; key: SubtleCryptoGenerateKeyAlgorithm; sign: SubtleCryptoSignAlgorithm; crv: number; half: number }
> = {
    ES256: {
        cose: -7,
        key: { name: 'ECDSA', namedCurve: 'P-256' },
        sign: { name: 'ECDSA', hash: 'SHA-256' },
        crv: 1,
        half: 32,
    },
    ES384: {
        cose: -35,
        key: { name: 'ECDSA', namedCurve: 'P-384' },
        sign: { name: 'ECDSA', hash: 'SHA-384' },
        crv: 2,
        half: 48,
    },
    // EdDSA 的 COSE_Key 是 OKP（kty 1），曲线 6 是 Ed25519；签名就是 64 字节原样，不转 DER
    EdDSA: { cose: -8, key: { name: 'Ed25519' }, sign: { name: 'Ed25519' }, crv: 6, half: 0 },
};

// 极简的 CBOR 编码，只覆盖用到的类型
function cborHead(major: number, n: number): Uint8Array {
    if (n < 24) return Uint8Array.of((major << 5) | n);
    if (n < 256) return Uint8Array.of((major << 5) | 24, n);
    return Uint8Array.of((major << 5) | 25, n >> 8, n & 0xff);
}
const cborInt = (n: number) => (n >= 0 ? cborHead(0, n) : cborHead(1, -1 - n));
const cborBytes = (bytes: Uint8Array) => concat(cborHead(2, bytes.length), bytes);
const cborText = (text: string) => {
    const bytes = encoder.encode(text);
    return concat(cborHead(3, bytes.length), bytes);
};
const cborMap = (pairs: [Uint8Array, Uint8Array][]) => concat(cborHead(5, pairs.length), ...pairs.flat());

/** ECDSA 的原始签名 r‖s 转成 ASN.1 DER（WebAuthn 要求 DER）。half 是 r、s 各自的字节数。 */
function rawSignatureToDer(raw: Uint8Array, half: number): Uint8Array {
    const encode = (value: Uint8Array) => {
        let start = 0;
        while (start < value.length - 1 && value[start] === 0) start++;
        let trimmed: Uint8Array = value.slice(start);
        if (trimmed[0]! & 0x80) trimmed = concat(Uint8Array.of(0), trimmed);
        return concat(Uint8Array.of(0x02, trimmed.length), trimmed);
    };
    const r = encode(raw.slice(0, half));
    const s = encode(raw.slice(half));
    return concat(Uint8Array.of(0x30, r.length + s.length), r, s);
}

export interface SoftCredential {
    id: Uint8Array;
    algorithm: SoftAlgorithm;
    privateKey: CryptoKey;
    signCount: number;
    rpId: string;
    userHandle: Uint8Array;
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

export interface SoftOptions {
    /** 不做用户验证（没有指纹或 PIN）。服务端应当拒绝 */
    skipUserVerification?: boolean;
    /** 认证器支持哪些算法，默认只有 ES256。登记时和浏览器一样，按参数里 pubKeyCredParams 的顺序挑第一个支持的 */
    supports?: SoftAlgorithm[];
    /** 不管参数里有没有列，硬用这个算法（模拟不守规矩的认证器）。服务端应当拒绝没列的算法 */
    force?: SoftAlgorithm;
}

/** WebAuthn 回应的 JSON 形式（PublicKeyCredential.toJSON() 的结果）。 */
export type CredentialJson = Record<string, unknown> & { id: string };

export class SoftAuthenticator {
    constructor(
        private readonly origin: string,
        private readonly options: SoftOptions = {},
    ) {}

    private flags(extra = 0): number {
        return FLAG_UP | (this.options.skipUserVerification ? 0 : FLAG_UV) | extra;
    }

    /** 相当于 navigator.credentials.create()。 */
    /** 按参数里的顺序挑第一个自己支持的算法；一个都不支持时和浏览器一样报 NotSupportedError。 */
    private pick(params: { alg: number }[] | undefined): SoftAlgorithm {
        if (this.options.force) return this.options.force;
        const supports = this.options.supports ?? ['ES256'];
        // 规范：没给 pubKeyCredParams 时默认是 ES256 和 RS256
        const list = params?.length ? params : [{ alg: -7 }, { alg: -257 }];
        for (const param of list) {
            const found = supports.find((name) => ALGORITHMS[name].cose === param.alg);
            if (found) return found;
        }
        throw new DOMException('没有支持的算法', 'NotSupportedError');
    }

    /** 相当于 navigator.credentials.create()。 */
    async create(options: {
        challenge: string;
        rp: { id?: string };
        user: { id: string };
        pubKeyCredParams?: { alg: number }[];
    }): Promise<{ credential: SoftCredential; response: CredentialJson }> {
        const rpId = options.rp.id!;
        const algorithm = this.pick(options.pubKeyCredParams);
        const spec = ALGORITHMS[algorithm];
        const pair = (await crypto.subtle.generateKey(spec.key, true, ['sign', 'verify'])) as CryptoKeyPair;
        const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
        const credentialId = crypto.getRandomValues(new Uint8Array(32));
        // COSE_Key：EC2 是 {1: 2, 3: alg, -1: crv, -2: x, -3: y}；OKP 是 {1: 1, 3: alg, -1: crv, -2: x}
        const cose =
            algorithm === 'EdDSA'
                ? cborMap([
                      [cborInt(1), cborInt(1)],
                      [cborInt(3), cborInt(spec.cose)],
                      [cborInt(-1), cborInt(spec.crv)],
                      [cborInt(-2), cborBytes(unb64url(jwk.x!))],
                  ])
                : cborMap([
                      [cborInt(1), cborInt(2)],
                      [cborInt(3), cborInt(spec.cose)],
                      [cborInt(-1), cborInt(spec.crv)],
                      [cborInt(-2), cborBytes(unb64url(jwk.x!))],
                      [cborInt(-3), cborBytes(unb64url(jwk.y!))],
                  ]);
        const authData = concat(
            await sha256(encoder.encode(rpId)),
            Uint8Array.of(this.flags(FLAG_AT)),
            Uint8Array.of(0, 0, 0, 0),
            new Uint8Array(16),
            Uint8Array.of(credentialId.length >> 8, credentialId.length & 0xff),
            credentialId,
            cose,
        );
        const attestationObject = cborMap([
            [cborText('fmt'), cborText('none')],
            [cborText('attStmt'), cborMap([])],
            [cborText('authData'), cborBytes(authData)],
        ]);
        const clientDataJSON = encoder.encode(
            JSON.stringify({
                type: 'webauthn.create',
                challenge: options.challenge,
                origin: this.origin,
                crossOrigin: false,
            }),
        );
        return {
            credential: {
                id: credentialId,
                algorithm,
                privateKey: pair.privateKey,
                signCount: 0,
                rpId,
                userHandle: unb64url(options.user.id),
            },
            response: {
                id: b64url(credentialId),
                rawId: b64url(credentialId),
                type: 'public-key',
                authenticatorAttachment: 'platform',
                clientExtensionResults: {},
                response: {
                    clientDataJSON: b64url(clientDataJSON),
                    attestationObject: b64url(attestationObject),
                    transports: ['internal'],
                    publicKeyAlgorithm: spec.cose,
                    authenticatorData: b64url(authData),
                },
            },
        };
    }

    /** 相当于 navigator.credentials.get()。tamper 为真时把签名改坏。 */
    async get(options: { challenge: string }, credential: SoftCredential, tamper = false): Promise<CredentialJson> {
        credential.signCount += 1;
        const count = credential.signCount;
        const authData = concat(
            await sha256(encoder.encode(credential.rpId)),
            Uint8Array.of(this.flags()),
            Uint8Array.of((count >>> 24) & 0xff, (count >>> 16) & 0xff, (count >>> 8) & 0xff, count & 0xff),
        );
        const clientDataJSON = encoder.encode(
            JSON.stringify({
                type: 'webauthn.get',
                challenge: options.challenge,
                origin: this.origin,
                crossOrigin: false,
            }),
        );
        const signed = concat(authData, await sha256(clientDataJSON));
        const spec = ALGORITHMS[credential.algorithm];
        const raw = new Uint8Array(await crypto.subtle.sign(spec.sign, credential.privateKey, signed));
        if (tamper) raw[40] = raw[40]! ^ 0xff;
        const signature = credential.algorithm === 'EdDSA' ? raw : rawSignatureToDer(raw, spec.half);
        return {
            id: b64url(credential.id),
            rawId: b64url(credential.id),
            type: 'public-key',
            authenticatorAttachment: 'platform',
            clientExtensionResults: {},
            response: {
                clientDataJSON: b64url(clientDataJSON),
                authenticatorData: b64url(authData),
                signature: b64url(signature),
                userHandle: b64url(credential.userHandle),
            },
        };
    }
}
