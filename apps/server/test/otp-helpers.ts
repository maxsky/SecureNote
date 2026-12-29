// 验证码器的测试共用的东西：App 的会话、Ed25519 签名、形状合法的信封。
// 签名用 Workers 自带的 WebCrypto 生成和签（测试就跑在 workerd 里），服务端核对的也是同一个运行时。
import { ENVELOPE_KIND, OTP } from '../src/config';
import { toBase64Url, utf8 } from '../src/infra/crypto';
import { type OtpPurpose, otpSignedMessage, otpSlotMessage, rekeyListDigest } from '../src/infra/otp-signature';
import { PASSWORD } from './helpers';
import type { Claimed } from './notes-helpers';

/** 用 App 登录，得到一个只认 Bearer 令牌的会话。 */
export async function appSession(t: Claimed, name = '手机'): Promise<string> {
    const res = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: name, client: 'app' });
    if (res.status !== 200) throw new Error(`App 登录失败：${res.status} ${await res.text()}`);
    return ((await res.json()) as { token: string }).token;
}

export const call = (t: Claimed, token: string, method: string, path: string, body?: unknown): Promise<Response> =>
    t.request(path, {
        method,
        headers: {
            authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

/** App 的会话再次验证主密码（停用、重置之前要最近 5 分钟内验证过） */
export async function appReauth(t: Claimed, token: string): Promise<void> {
    const res = await call(t, token, 'POST', '/api/v1/auth/reauth', { login_auth: PASSWORD });
    if (res.status !== 200) throw new Error(`再次验证失败：${res.status} ${await res.text()}`);
}

export async function json<T>(res: Response, status = 200): Promise<T> {
    if (res.status !== status) throw new Error(`期望 ${status}，实际 ${res.status}：${await res.text()}`);
    return (await res.json()) as T;
}

export const code = async (res: Response): Promise<string> =>
    ((await res.json()) as { error: { code: string } }).error.code;

// ---------------------------------------------------------------- 签名

const PKCS8_ED25519_PREFIX = new Uint8Array([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

/** 一把签名密钥。公钥是 Base64URL（接口里的写法）。 */
export interface Signer {
    publicKey: string;
    publicKeyBytes: Uint8Array;
    sign(message: Uint8Array): Promise<string>;
}

async function signerOf(privateKey: CryptoKey, publicKeyBytes: Uint8Array): Promise<Signer> {
    return {
        publicKey: toBase64Url(publicKeyBytes),
        publicKeyBytes,
        async sign(message) {
            return toBase64Url(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, message)));
        },
    };
}

/** 随机生成一把。 */
export async function newSigner(): Promise<Signer> {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    return signerOf(pair.privateKey, raw);
}

/** 由 32 字节的种子导入一把（RFC 8032 第 5.1.5 节，和 otp.json 里的一致）。 */
export async function signerFromSeed(seed: Uint8Array, publicKeyBytes: Uint8Array): Promise<Signer> {
    const pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + 32);
    pkcs8.set(PKCS8_ED25519_PREFIX);
    pkcs8.set(seed, PKCS8_ED25519_PREFIX.length);
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
    return signerOf(key, publicKeyBytes);
}

export const fromB64 = (text: string): Uint8Array => {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};

export const fromHex = (text: string): Uint8Array =>
    new Uint8Array((text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)));

/** 要一个挑战。 */
export async function challenge(t: Claimed, token: string, purpose: OtpPurpose): Promise<string> {
    return (await json<{ challenge: string }>(await call(t, token, 'GET', `/api/v1/otp/challenge?purpose=${purpose}`)))
        .challenge;
}

/** 按 06 第 9.8 节拼消息并签名。 */
export async function signFor(
    signer: Signer,
    purpose: OtpPurpose,
    otpId: string,
    challengeText: string,
    content: Uint8Array[] | null,
): Promise<string> {
    return signer.sign(await otpSignedMessage(purpose, otpId, challengeText, content));
}

/** 根签名私钥对恢复密钥槽的签名（06 第 9.8 节的 otp-slot）。 */
export async function signSlot(signer: Signer, otpId: string, slot: string): Promise<string> {
    return signer.sign(await otpSlotMessage(otpId, fromB64(slot)));
}

// ---------------------------------------------------------------- 信封

function envelopeBytes(kind: number, payload: number, seed: number): Uint8Array {
    const bytes = new Uint8Array(4 + 24 + payload + 16);
    bytes.set([0x53, 0x4e, 1, kind]);
    for (let i = 4; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff;
    return bytes;
}

/** 种类 8 的信封：记录是 blocks 个 256 字节。内容随 seed 变，服务端解不开、也不需要解开。 */
export const itemData = (seed: number, blocks = 1): string =>
    toBase64Url(envelopeBytes(ENVELOPE_KIND.otpItem, blocks * OTP.itemBlockBytes, seed));

/** 恢复密钥槽：种类 9 的信封，明文 32 字节。 */
export const recoverySlot = (seed = 1): string => toBase64Url(envelopeBytes(ENVELOPE_KIND.otpRecovery, 32, seed));

/** 换手机的中转内容：32 字节的临时公钥 ‖ 种类 10 的信封。 */
export function transferContent(seed = 1): string {
    const content = new Uint8Array(OTP.transferContentBytes);
    content.fill(seed, 0, 32);
    content.set(envelopeBytes(ENVELOPE_KIND.otpTransfer, 32, seed), 32);
    return toBase64Url(content);
}

// ---------------------------------------------------------------- 启用、解锁

export const OTP_ID = '3d7f0a52-9c41-4e8b-a6d3-5b2e8f1c0a97';

export interface Enabled {
    otpId: string;
    root: Signer;
    recovery: Signer;
    slot: string;
}

/** 在这个 App 会话上启用验证码器。启用的会话随即处于解锁态。 */
export async function enable(t: Claimed, token: string, otpId = OTP_ID): Promise<Enabled> {
    const root = await newSigner();
    const recovery = await newSigner();
    const slot = recoverySlot();
    const text = await challenge(t, token, 'enable');
    const content = [root.publicKeyBytes, recovery.publicKeyBytes, fromB64(slot)];
    const res = await call(t, token, 'POST', '/api/v1/otp/enable', {
        otp_id: otpId,
        root_public_key: root.publicKey,
        recovery_public_key: recovery.publicKey,
        recovery_slot: slot,
        recovery_slot_signature: await signSlot(root, otpId, slot),
        challenge: text,
        root_signature: await signFor(root, 'enable', otpId, text, content),
        recovery_signature: await signFor(recovery, 'enable', otpId, text, content),
    });
    await json(res);
    return { otpId, root, recovery, slot };
}

/** 用根签名解锁。 */
export async function unlock(t: Claimed, token: string, otp: Enabled, signer: Signer = otp.root): Promise<Response> {
    const text = await challenge(t, token, 'unlock');
    return call(t, token, 'POST', '/api/v1/otp/unlock', {
        challenge: text,
        signature: await signFor(signer, 'unlock', otp.otpId, text, null),
    });
}

/**
 * 换密钥：开暂存、分批上传 items（版本号是现在的加 1）、用新的一对签名密钥和新的槽提交。返回换过之后的验证码器。
 * 要求这个会话解锁着。
 */
export async function rekey(
    t: Claimed,
    token: string,
    otp: Enabled,
    items: { id: string; version: number; data: string }[],
): Promise<Enabled> {
    const { id } = await json<{ id: string }>(await call(t, token, 'POST', '/api/v1/otp/rekeys'));
    for (let i = 0; i < items.length; i += OTP.rekeyBatchSize) {
        const res = await call(t, token, 'POST', `/api/v1/otp/rekeys/${id}/items`, {
            items: items.slice(i, i + OTP.rekeyBatchSize),
        });
        if (res.status !== 204) throw new Error(`上传暂存失败：${res.status} ${await res.text()}`);
    }
    const root = await newSigner();
    const recovery = await newSigner();
    const slot = recoverySlot(7);
    const text = await challenge(t, token, 'rekey');
    const digest = await rekeyListDigest(
        await Promise.all(
            items.map(async (item) => ({
                id: item.id,
                version: item.version,
                digest: new Uint8Array(await crypto.subtle.digest('SHA-256', fromB64(item.data))),
            })),
        ),
    );
    const content = [root.publicKeyBytes, recovery.publicKeyBytes, fromB64(slot), digest];
    await json(
        await call(t, token, 'POST', `/api/v1/otp/rekeys/${id}/commit`, {
            challenge: text,
            root_signature: await signFor(otp.root, 'rekey', otp.otpId, text, content),
            new_root_signature: await signFor(root, 'rekey', otp.otpId, text, content),
            new_recovery_signature: await signFor(recovery, 'rekey', otp.otpId, text, content),
            root_public_key: root.publicKey,
            recovery_public_key: recovery.publicKey,
            recovery_slot: slot,
            recovery_slot_signature: await signSlot(root, otp.otpId, slot),
        }),
    );
    return { otpId: otp.otpId, root, recovery, slot };
}

// ---------------------------------------------------------------- 推送和拉取

let counter = 0;
export const otpMid = (): string => `otp-mutation-${(counter++).toString().padStart(6, '0')}`;

/** 测试里的条目 id：合法的小写 UUID */
export const itemId = (n: number): string => `11111111-2222-4333-8444-${n.toString(16).padStart(12, '0')}`;

export interface OtpResult {
    mutation_id: string;
    status: string;
    change_seq?: number;
    version?: number;
    item?: { id: string; version: number; data: string; change_seq: number };
    error?: { code: string };
}

export const put = (n: number, baseVersion: number, seed = n, mutationId = otpMid()) => ({
    mutation_id: mutationId,
    type: 'item.put',
    id: itemId(n),
    base_version: baseVersion,
    data: itemData(seed),
});

export const purge = (n: number, baseVersion: number, mutationId = otpMid()) => ({
    mutation_id: mutationId,
    type: 'item.purge',
    id: itemId(n),
    base_version: baseVersion,
});

export async function pushOtp(t: Claimed, token: string, ...mutations: unknown[]): Promise<OtpResult[]> {
    return (await json<{ results: OtpResult[] }>(await call(t, token, 'POST', '/api/v1/otp/push', { mutations })))
        .results;
}

export interface OtpChangesJson {
    seq: number;
    items: { id: string; version: number; data: string; change_seq: number }[];
    deleted: { id: string; change_seq: number }[];
    next_cursor: number;
    next_after?: string;
    has_more: boolean;
    server_time?: number;
}

export function otpChanges(t: Claimed, token: string, cursor = 0, after?: string): Promise<Response> {
    const query = `cursor=${cursor}${after ? `&after=${after}` : ''}`;
    return call(t, token, 'GET', `/api/v1/otp/changes?${query}`);
}

/** 从 cursor 起一页页拉到底，返回全部条目（后来的覆盖先前的）和全部墓碑。 */
export async function pullAll(
    t: Claimed,
    token: string,
    cursor = 0,
): Promise<{ items: Map<string, number>; deleted: Set<string>; pages: number; cursor: number }> {
    const items = new Map<string, number>();
    const deleted = new Set<string>();
    let after: string | undefined;
    let pages = 0;
    for (;;) {
        const page = await json<OtpChangesJson>(await otpChanges(t, token, cursor, after));
        pages++;
        for (const item of page.items) items.set(item.id, item.version);
        for (const gone of page.deleted) {
            items.delete(gone.id);
            deleted.add(gone.id);
        }
        cursor = page.next_cursor;
        after = page.next_after;
        if (!page.has_more) return { items, deleted, pages, cursor };
    }
}

export { utf8 };
