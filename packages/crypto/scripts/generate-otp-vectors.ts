// 生成验证码器的测试向量（docs/06-crypto-spec.md 第 9 节，覆盖范围见第 9.11 节），写到 packages/shared/vectors/otp.json。
//
// 运行：yarn workspace @securenote/crypto vectors:otp
//
// 和 generate-vectors.ts 一样：密钥、nonce、种子都由固定的标签算出来（SHA-256），每次运行的结果完全相同，
// 重新生成后 git diff 应当是空的。它们只是测试数据，不能用在任何真实的地方。
//
// 验证码器只有 App 用（实现在 Rust 模块 OTPWard 里），网页端不用，所以验证码器特有的部分
// （附加认证数据、记录的编码和填充、合并规则、恢复密钥的校验和、签名消息、换手机、TOTP）都写在这个脚本里，不进 src/。
// 从 src/ 借用的只有通用的部分：XChaCha20-Poly1305（src/internal/aead.ts，能指定 nonce）、
// 空盐的 HKDF、Base64URL，以及私密笔记本恢复密钥的格式（用来造「输错成私密笔记本的恢复密钥」的反例）。
// Ed25519、X25519 用 libsodium，HKDF 和 HMAC 用 WebCrypto。
//
// 核对用的是另一套实现：test/otp-vectors.test.ts 只读生成好的 JSON，用 Node 自带的 OpenSSL
// （外加手写的 HChaCha20）和另写的一份记录编解码、合并规则重新算一遍，不引用这个脚本、libsodium 和 src/。
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sodium from 'libsodium-wrappers-sumo';
import { formatRecoveryKey, fromBase64Url, HKDF_INFO_PREFIX, hkdfSha256, parseRecoveryKey, toBase64Url } from '../src';
import { aeadDecrypt, aeadEncrypt } from '../src/internal/aead';

const VECTORS_DIR = fileURLToPath(new URL('../../shared/vectors/', import.meta.url));

await sodium.ready;

// ---------------------------------------------------------------- 工具

type Bytes = Uint8Array<ArrayBuffer>;

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const fromHex = (hex: string): Bytes => new Uint8Array(Buffer.from(hex, 'hex'));
const copyBytes = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);
const sha256 = (bytes: Uint8Array): Bytes => new Uint8Array(createHash('sha256').update(bytes).digest());
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => toHex(a) === toHex(b);
const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

function concat(...parts: Uint8Array[]): Bytes {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

/**
 * 由标签算出固定的测试字节。不超过 32 字节时取 SHA-256("securenote test vector|otp/<标签>") 的前若干字节；
 * 更长时把 SHA-256("securenote test vector|otp/<标签>|<序号>") 依次接起来。
 */
function fixedBytes(label: string, length: number): Bytes {
    const base = `securenote test vector|otp/${label}`;
    if (length <= 32) return sha256(utf8(base)).slice(0, length);
    const out = new Uint8Array(length);
    for (let i = 0; i * 32 < length; i++) {
        out.set(sha256(utf8(`${base}|${i}`)).subarray(0, Math.min(32, length - i * 32)), i * 32);
    }
    return out;
}

const fixedKey = (label: string): Bytes => fixedBytes(`key|${label}`, 32);
const fixedNonce = (label: string): Bytes => fixedBytes(`nonce|${label}`, 24);

function check(condition: boolean, message: string): asserts condition {
    if (!condition) throw new Error(`生成向量时自检失败：${message}`);
}

async function mustFail(what: string, run: () => unknown): Promise<void> {
    let failed = false;
    try {
        await run();
    } catch {
        failed = true;
    }
    check(failed, `${what} 本应失败`);
}

function uint64(value: bigint): Bytes {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, value, false);
    return out;
}

function uint16(value: number): Bytes {
    const out = new Uint8Array(2);
    new DataView(out.buffer).setUint16(0, value, false);
    return out;
}

const readUint64 = (bytes: Uint8Array, at = 0): bigint =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(at, false);

const littleEndianToBig = (bytes: Uint8Array): bigint => BigInt(`0x${toHex(copyBytes(bytes).reverse()) || '0'}`);
const bigToLittleEndian = (value: bigint): Bytes => fromHex(value.toString(16).padStart(64, '0')).reverse();

/** JSON 里的整数：超过 2^53 − 1 就没法精确表示，向量里不出现这种值。 */
function safeNumber(value: bigint): number {
    check(value <= BigInt(Number.MAX_SAFE_INTEGER), `${value} 超出了 JSON 能精确表示的范围`);
    return Number(value);
}

/**
 * 写出 JSON。格式与 Prettier 对 .json 的结果一致（4 空格缩进，对象逐行展开），
 * 前提是向量里不出现「元素是数字或字符串的数组」：那种数组 Prettier 会并成一行。
 */
function writeJson(name: string, value: unknown): void {
    const text = JSON.stringify(value, null, 4).replaceAll('\u00a0', '\\u00a0').replaceAll('\u3000', '\\u3000');
    writeFileSync(`${VECTORS_DIR}${name}`, `${text}\n`);
}

// ---------------------------------------------------------------- 共用的测试数据

const OTP_ID = '3d7f0a52-9c41-4e8b-a6d3-5b2e8f1c0a97';
const OTHER_OTP_ID = 'e8a4b1c6-2d93-4f50-8b7e-61c0d9a3f2b4';
const INSTANCE_ID = '6f1c2a94-3b7e-4d21-9c58-0a4e7b9d2f13';
const TRANSFER_ID = '77777777-aaaa-4bbb-8ccc-000000000001';
const OTHER_TRANSFER_ID = '77777777-aaaa-4bbb-8ccc-000000000002';
const RECOVERY_ITEM_ID = 'recovery';
const GROUP_WORK = '66666666-aaaa-4bbb-8ccc-000000000001';
const GROUP_HOME = '66666666-aaaa-4bbb-8ccc-000000000002';
const accountId = (n: number): string => `55555555-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`;
const groupId = (n: number): string => `66666666-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`;

/** 2026-12-08T00:00:00Z，Unix 毫秒。记录里的修改时间都以它为起点。 */
const T0 = 1_796_688_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 常见的示例种子：Base32 写作 JBSWY3DPEHPK3PXP，即 "Hello!" 加 0xdeadbeef。 */
const HELLO_SEED = fromHex('48656c6c6f21deadbeef');

const OTP_KIND = { item: 8, recoverySlot: 9, transfer: 10 } as const;
type OtpKind = (typeof OTP_KIND)[keyof typeof OTP_KIND];
const KIND_NAMES: Record<OtpKind, string> = { 8: 'otp_item', 9: 'otp_recovery_slot', 10: 'otp_transfer' };

const LABELS = {
    item: 'otp-item',
    sign: 'otp-sign',
    recoveryKek: 'otp-recovery-kek',
    recoverySign: 'otp-recovery-sign',
    transfer: 'otp-transfer',
} as const;

const AAD_PREFIX = 'securenote/v1';
const SIGN_PREFIX = 'securenote/v1|otp-sign';
const QR_PREFIX = 'securenote-otp-transfer';
const QR_VERSION = '1';
const RECOVERY_CHECK_LABEL = 'securenote/v1/otp-recovery-check';

/** 第 9.1 节：所有 id 都是小写、带短横线的 36 个字符的 UUID。 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertUuid(value: string, what: string): void {
    if (!UUID_PATTERN.test(value)) throw new TypeError(`${what} must be a lowercase hyphenated UUID`);
}

// ---------------------------------------------------------------- HKDF

async function hkdf(ikm: Bytes, salt: Bytes, info: Bytes): Promise<Bytes> {
    const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, 256));
}

/** 盐为空、info 是 "securenote/v1/<标签>" 的 HKDF。用 src 里的实现算，再用上面的写法核对一遍。 */
async function deriveLabel(ikm: Bytes, label: string): Promise<Bytes> {
    const derived = await hkdfSha256(ikm, label);
    const again = await hkdf(ikm, new Uint8Array(0), utf8(`${HKDF_INFO_PREFIX}${label}`));
    check(sameBytes(derived, again), `HKDF ${label} 的两种算法结果不同`);
    return derived;
}

// ---------------------------------------------------------------- 附加认证数据和信封（第 9.4 节）

interface OtpAad {
    otpId: string;
    itemId: string;
    /** 种类 8 必须给（1 到 2^53 − 1）；种类 9、10 必须是 null */
    version: number | null;
}

/** `securenote/v1|<种类>|<otp_id>|<条目 id>|<版本号>`。种类和字段对不上、id 写法不对时抛出 TypeError。 */
function otpAadText(kind: number, aad: OtpAad): string {
    if (kind !== OTP_KIND.item && kind !== OTP_KIND.recoverySlot && kind !== OTP_KIND.transfer) {
        throw new TypeError(`Not an authenticator envelope kind: ${kind}`);
    }
    assertUuid(aad.otpId, 'otp_id');
    if (kind === OTP_KIND.recoverySlot) {
        if (aad.itemId !== RECOVERY_ITEM_ID) throw new TypeError('Kind 9 uses the fixed item id "recovery"');
    } else {
        assertUuid(aad.itemId, 'item id');
    }
    let version = '';
    if (kind === OTP_KIND.item) {
        if (aad.version === null || !Number.isSafeInteger(aad.version) || aad.version < 1) {
            throw new TypeError('Kind 8 needs a version from 1 to 2^53 - 1');
        }
        version = String(aad.version);
    } else if (aad.version !== null) {
        throw new TypeError(`Kind ${kind} carries no version`);
    }
    return `${AAD_PREFIX}|${kind}|${aad.otpId}|${aad.itemId}|${version}`;
}

const HEADER_BYTES = 4;
const NONCE_BYTES = 24;
const TAG_BYTES = 16;

async function sealOtp(kind: OtpKind, key: Bytes, nonce: Bytes, plaintext: Uint8Array, aad: OtpAad): Promise<Bytes> {
    const sealed = await aeadEncrypt(key, nonce, plaintext, utf8(otpAadText(kind, aad)));
    return concat(new Uint8Array([0x53, 0x4e, 1, kind]), nonce, sealed);
}

async function openOtp(kind: number, key: Uint8Array, envelope: Uint8Array, aad: OtpAad): Promise<Uint8Array> {
    const aadBytes = utf8(otpAadText(kind, aad));
    if (
        envelope.length < HEADER_BYTES + NONCE_BYTES + TAG_BYTES ||
        envelope[0] !== 0x53 ||
        envelope[1] !== 0x4e ||
        envelope[2] !== 1 ||
        envelope[3] !== kind
    ) {
        throw new Error('Decryption failed');
    }
    const nonce = envelope.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES);
    return aeadDecrypt(key, nonce, envelope.subarray(HEADER_BYTES + NONCE_BYTES), aadBytes);
}

interface AadJson {
    otp_id: string;
    item_id: string;
    version: number | null;
}

const aadJson = (aad: OtpAad): AadJson => ({ otp_id: aad.otpId, item_id: aad.itemId, version: aad.version });

interface EnvelopeJson {
    kind: OtpKind;
    kind_name: string;
    key_hex: string;
    aad: AadJson;
    aad_utf8: string;
    nonce_hex: string;
    envelope_hex: string;
    /** 只在恢复密钥槽和换手机的中转里给：接口上原样传输的就是它 */
    envelope_base64url?: string;
}

/** 加密并自检能解开，返回信封字节和向量里的信封对象。 */
async function makeEnvelope(
    what: string,
    kind: OtpKind,
    key: Bytes,
    nonce: Bytes,
    plaintext: Uint8Array,
    aad: OtpAad,
    withBase64Url = false,
): Promise<{ envelope: Bytes; json: EnvelopeJson }> {
    const envelope = await sealOtp(kind, key, nonce, plaintext, aad);
    check(sameBytes(await openOtp(kind, key, envelope, aad), plaintext), `${what} 解不回原来的明文`);
    check(envelope.length === HEADER_BYTES + NONCE_BYTES + plaintext.length + TAG_BYTES, `${what} 的长度不对`);
    return {
        envelope,
        json: {
            kind,
            kind_name: KIND_NAMES[kind],
            key_hex: toHex(key),
            aad: aadJson(aad),
            aad_utf8: otpAadText(kind, aad),
            nonce_hex: toHex(nonce),
            envelope_hex: toHex(envelope),
            ...(withBase64Url ? { envelope_base64url: toBase64Url(envelope) } : {}),
        },
    };
}

// ---------------------------------------------------------------- 条目的记录（第 9.5 节）

const RECORD_FORMAT_VERSION = 1;
const RECORD_TYPE = { account: 1, group: 2, settings: 3 } as const;
const RECORD_TYPE_NAMES: Record<number, string> = { 1: 'account', 2: 'group', 3: 'settings' };
const TAG = {
    params: 1,
    issuer: 2,
    accountName: 3,
    groupName: 4,
    groupId: 5,
    sortKey: 6,
    pinned: 7,
    note: 8,
    icon: 9,
    deletedAt: 10,
    rebind: 11,
    retentionDays: 12,
} as const;
const TAG_NAMES: Record<number, string> = {
    1: 'params',
    2: 'issuer',
    3: 'account_name',
    4: 'group_name',
    5: 'group_id',
    6: 'sort_key',
    7: 'pinned',
    8: 'note',
    9: 'icon',
    10: 'deleted_at',
    11: 'rebind_suggested',
    12: 'retention_days',
};
const ACCOUNT_TAGS: ReadonlySet<number> = new Set([1, 2, 3, 5, 6, 7, 8, 9, 10, 11]);
const GROUP_TAGS: ReadonlySet<number> = new Set([4, 6, 10]);
const SETTINGS_TAGS: ReadonlySet<number> = new Set([12]);
const LAST_KNOWN_TAG = 12;
/** 「最近删除」的保留天数：设置记录能写的范围（第 9.5 节） */
const RETENTION_DAYS = { min: 30, max: 3650 } as const;
const BLOCK_BYTES = 256;
const MAX_RECORD_BYTES = 4096;
const FIELD_HEADER_BYTES = 11;
const SORT_KEY_PATTERN = /^[0-9A-Za-z]{1,64}$/;

const ALG_NAMES: Record<number, string> = { 1: 'SHA1', 2: 'SHA256', 3: 'SHA512' };
type AlgId = 1 | 2 | 3;

interface Field {
    tag: number;
    modifiedAt: bigint;
    value: Bytes;
}

interface OtpRecord {
    version: number;
    type: number;
    /** 按标签升序 */
    fields: Field[];
}

class RecordError extends Error {}

const field = (tag: number, at: number, value: Uint8Array): Field => ({
    tag,
    modifiedAt: BigInt(at),
    value: copyBytes(value),
});
const textField = (tag: number, at: number, text: string): Field => field(tag, at, utf8(text));
const paramsValue = (alg: number, digits: number, period: number, seed: Uint8Array): Bytes =>
    concat(new Uint8Array([alg, digits]), uint16(period), seed);
const paramsField = (at: number, alg: number, digits: number, period: number, seed: Uint8Array): Field =>
    field(TAG.params, at, paramsValue(alg, digits, period, seed));
const deletedField = (at: number, deletedAt: number): Field => field(TAG.deletedAt, at, uint64(BigInt(deletedAt)));

/** 不做任何检查地把字段拼起来（反例要用它造出不规范的记录）。 */
function rawContent(version: number, type: number, fields: Field[]): Bytes {
    return concat(
        new Uint8Array([version, type]),
        ...fields.flatMap((f) => [new Uint8Array([f.tag]), uint64(f.modifiedAt), uint16(f.value.length), f.value]),
    );
}

/** ISO/IEC 7816-4 的补法：追加 0x80，再补 0x00 到 256 的整数倍；正好是整数倍时补满一整块。 */
function pad(content: Uint8Array): Bytes {
    const out = new Uint8Array((Math.floor(content.length / BLOCK_BYTES) + 1) * BLOCK_BYTES);
    out.set(content);
    out[content.length] = 0x80;
    return out;
}

const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function checkUtf8(value: Uint8Array, min: number, max: number, what: string): void {
    if (value.length < min || value.length > max) throw new RecordError(`${what} must be ${min} to ${max} bytes`);
    try {
        STRICT_UTF8.decode(value);
    } catch {
        throw new RecordError(`${what} is not valid UTF-8`);
    }
}

function checkValue(tag: number, value: Uint8Array): void {
    switch (tag) {
        case TAG.params: {
            if (value.length < 5 || value.length > 132) throw new RecordError('params must be 5 to 132 bytes');
            const [alg, digits] = [value[0]!, value[1]!];
            const period = (value[2]! << 8) | value[3]!;
            if (alg < 1 || alg > 3) throw new RecordError('unknown algorithm');
            if (digits < 6 || digits > 8) throw new RecordError('digits must be 6 to 8');
            if (period < 1 || period > 3600) throw new RecordError('period must be 1 to 3600 seconds');
            return;
        }
        case TAG.issuer:
        case TAG.accountName:
        case TAG.icon:
            return checkUtf8(value, 0, 255, TAG_NAMES[tag]!);
        case TAG.groupName:
            return checkUtf8(value, 1, 255, 'group name');
        case TAG.groupId:
            if (value.length !== 0 && !UUID_PATTERN.test(latin1(value))) {
                throw new RecordError('group id must be a lowercase hyphenated UUID or empty');
            }
            return;
        case TAG.sortKey:
            if (!SORT_KEY_PATTERN.test(latin1(value))) throw new RecordError('sort key must be 1 to 64 of 0-9A-Za-z');
            return;
        case TAG.pinned:
        case TAG.rebind:
            if (value.length !== 1 || value[0]! > 1)
                throw new RecordError(`${TAG_NAMES[tag]} must be one byte, 0 or 1`);
            return;
        case TAG.note:
            return checkUtf8(value, 0, 2000, 'note');
        case TAG.deletedAt:
            if (value.length !== 8) throw new RecordError('deleted_at must be 8 bytes');
            return;
        case TAG.retentionDays: {
            const days = value.length === 2 ? (value[0]! << 8) | value[1]! : -1;
            if (days < RETENTION_DAYS.min || days > RETENTION_DAYS.max) {
                throw new RecordError('retention_days must be 2 bytes, 30 to 3650');
            }
            return;
        }
    }
}

function validateRecord(record: OtpRecord): void {
    if (record.version !== RECORD_FORMAT_VERSION) throw new RecordError('unknown record format version');
    const allowed =
        record.type === RECORD_TYPE.account
            ? ACCOUNT_TAGS
            : record.type === RECORD_TYPE.group
              ? GROUP_TAGS
              : record.type === RECORD_TYPE.settings
                ? SETTINGS_TAGS
                : null;
    if (allowed === null) throw new RecordError('unknown record type');
    let previous = 0;
    for (const f of record.fields) {
        if (!Number.isInteger(f.tag) || f.tag < 1 || f.tag > 127) throw new RecordError(`invalid tag ${f.tag}`);
        if (f.tag <= previous) throw new RecordError('tags are repeated or out of order');
        previous = f.tag;
        if (f.modifiedAt < 0n || f.modifiedAt > 0xffff_ffff_ffff_ffffn) throw new RecordError('bad modified time');
        if (f.value.length > 0xffff) throw new RecordError('value is too long');
        if (f.tag <= LAST_KNOWN_TAG) {
            if (!allowed.has(f.tag)) throw new RecordError(`tag ${f.tag} does not belong to this record type`);
            checkValue(f.tag, f.value);
        }
    }
    // 设置记录没有必须的字段
    const required =
        record.type === RECORD_TYPE.account ? TAG.params : record.type === RECORD_TYPE.group ? TAG.groupName : null;
    if (required !== null && !record.fields.some((f) => f.tag === required)) {
        throw new RecordError(`required tag ${required} is missing`);
    }
}

function encodeRecord(record: OtpRecord): Bytes {
    validateRecord(record);
    const bytes = pad(rawContent(record.version, record.type, record.fields));
    if (bytes.length > MAX_RECORD_BYTES) throw new RecordError('record is longer than 4096 bytes');
    return bytes;
}

function parseRecord(bytes: Uint8Array): OtpRecord {
    if (bytes.length > MAX_RECORD_BYTES) throw new RecordError('record is longer than 4096 bytes');
    if (bytes.length === 0 || bytes.length % BLOCK_BYTES !== 0) {
        throw new RecordError('record length is not a positive multiple of 256');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const fields: Field[] = [];
    let at = 2;
    let previous = 0;
    for (;;) {
        if (at >= bytes.length) throw new RecordError('padding is missing');
        const tag = bytes[at]!;
        if (tag === 0x80) break;
        if (tag === 0 || tag > 127) throw new RecordError(`invalid tag ${tag}`);
        if (tag <= previous) throw new RecordError('tags are repeated or out of order');
        if (at + FIELD_HEADER_BYTES > bytes.length) throw new RecordError('field header runs past the end');
        const length = view.getUint16(at + 9, false);
        const start = at + FIELD_HEADER_BYTES;
        if (start + length > bytes.length) throw new RecordError('field value runs past the end');
        fields.push({
            tag,
            modifiedAt: view.getBigUint64(at + 1, false),
            value: copyBytes(bytes.subarray(start, start + length)),
        });
        previous = tag;
        at = start + length;
    }
    // 0x80 之后全是 0x00，而且只补到下一个 256 的整数倍：填充是 1 到 256 字节
    if (bytes.subarray(at + 1).some((byte) => byte !== 0)) throw new RecordError('padding after 0x80 must be 0x00');
    if (bytes.length - at > BLOCK_BYTES) throw new RecordError('padding is longer than one block');
    const record = { version: bytes[0]!, type: bytes[1]!, fields };
    validateRecord(record);
    return record;
}

// ---------------------------------------------------------------- 合并和「算不算删除」（第 9.6 节）

function compareBytes(a: Uint8Array, b: Uint8Array): number {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return a.length - b.length;
}

/** 修改时间大的胜出；时间相同时值按字节逐个比较，大的胜出（一个是另一个的前缀时，短的小）。 */
const laterField = (a: Field, b: Field): Field =>
    a.modifiedAt !== b.modifiedAt ? (a.modifiedAt > b.modifiedAt ? a : b) : compareBytes(a.value, b.value) >= 0 ? a : b;

/** 逐字段取新（包括不认识的标签），不回写删除时间。格式版本或记录类型不同时报错。 */
function mergeRecords(a: OtpRecord, b: OtpRecord): OtpRecord {
    if (a.version !== b.version) throw new RecordError('cannot merge records of different format versions');
    if (a.type !== b.type) throw new RecordError('cannot merge records of different types');
    const byTag = new Map<number, Field>(a.fields.map((f) => [f.tag, f]));
    for (const f of b.fields) {
        const mine = byTag.get(f.tag);
        byTag.set(f.tag, mine === undefined ? f : laterField(mine, f));
    }
    const record = { version: a.version, type: a.type, fields: [...byTag.values()].sort((x, y) => x.tag - y.tag) };
    validateRecord(record);
    return record;
}

/** 算不算删除：删除时间不为 0，并且没有别的字段（包括不认识的标签）比删除时间这个字段的修改时间新。 */
function isDeleted(record: OtpRecord): boolean {
    const deleted = record.fields.find((f) => f.tag === TAG.deletedAt);
    if (deleted === undefined || readUint64(deleted.value) === 0n) return false;
    return !record.fields.some((f) => f.tag !== TAG.deletedAt && f.modifiedAt > deleted.modifiedAt);
}

/** 合并提示：合并前有一边算删除，而合并结果的删除时间不为 0、却不算删除（别处主动恢复的不提示）。 */
function promptKeptAfterDelete(local: OtpRecord, remote: OtpRecord, merged: OtpRecord): boolean {
    const deleted = merged.fields.find((f) => f.tag === TAG.deletedAt);
    const deletedAt = deleted === undefined ? 0n : readUint64(deleted.value);
    return (isDeleted(local) || isDeleted(remote)) && deletedAt !== 0n && !isDeleted(merged);
}

/** 需不需要重新绑定（第 9.5 节标签 11）：标签 11 是 1，而且它的修改时间比参数字段（标签 1）的新。 */
function needsRebind(record: OtpRecord): boolean {
    const rebind = record.fields.find((f) => f.tag === TAG.rebind);
    const params = record.fields.find((f) => f.tag === TAG.params);
    if (rebind === undefined || rebind.value[0] !== 1) return false;
    return params === undefined || rebind.modifiedAt > params.modifiedAt;
}

// ---------------------------------------------------------------- 记录在向量里的写法

interface ParamsJson {
    algorithm: string;
    algorithm_id: number;
    digits: number;
    period: number;
    seed_hex: string;
}

/** 字段在向量里的写法。value_utf8、value_int、params 只出现一个（不认识的标签一个都没有）。 */
interface FieldJson {
    tag: number;
    name: string;
    modified_at: number;
    value_hex: string;
    value_utf8?: string;
    value_int?: number;
    params?: ParamsJson;
}

function paramsJson(value: Uint8Array): ParamsJson {
    return {
        algorithm: ALG_NAMES[value[0]!]!,
        algorithm_id: value[0]!,
        digits: value[1]!,
        period: (value[2]! << 8) | value[3]!,
        seed_hex: toHex(value.subarray(4)),
    };
}

function fieldJson(f: Field): FieldJson {
    const text = [TAG.issuer, TAG.accountName, TAG.groupName, TAG.groupId, TAG.sortKey, TAG.note, TAG.icon] as number[];
    const json: FieldJson = {
        tag: f.tag,
        name: TAG_NAMES[f.tag] ?? 'unknown',
        modified_at: safeNumber(f.modifiedAt),
        value_hex: toHex(f.value),
    };
    if (text.includes(f.tag)) json.value_utf8 = STRICT_UTF8.decode(f.value);
    if (f.tag === TAG.pinned || f.tag === TAG.rebind) json.value_int = f.value[0]!;
    if (f.tag === TAG.deletedAt) json.value_int = safeNumber(readUint64(f.value));
    if (f.tag === TAG.retentionDays) json.value_int = (f.value[0]! << 8) | f.value[1]!;
    if (f.tag === TAG.params) json.params = paramsJson(f.value);
    return json;
}

/** 编码记录并自检：解析回来的字段相同，重新编码的字节相同。 */
function encodeChecked(what: string, record: OtpRecord): Bytes {
    const bytes = encodeRecord(record);
    const parsed = parseRecord(bytes);
    check(sameBytes(encodeRecord(parsed), bytes), `${what} 解析后重新编码的字节不同`);
    check(
        JSON.stringify(parsed.fields.map(fieldJson)) === JSON.stringify(record.fields.map(fieldJson)),
        `${what} 解析出的字段不同`,
    );
    return bytes;
}

// ---------------------------------------------------------------- 恢复密钥（第 9.10 节）

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 验证码器恢复密钥的校验和：SHA-256("securenote/v1/otp-recovery-check" ‖ 32 字节) 的前 2 字节。 */
const otpRecoveryChecksum = (key: Uint8Array): Bytes => sha256(concat(utf8(RECOVERY_CHECK_LABEL), key)).slice(0, 2);

/** 34 字节 → 55 个 Crockford Base32 字符（高位在前，最后 3 位补 0），每 5 个一组。 */
function recoveryDisplay(payload: Uint8Array): string {
    let out = '';
    let buffer = 0;
    let bits = 0;
    for (const byte of payload) {
        buffer = (buffer << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            out += CROCKFORD[(buffer >> bits) & 31];
        }
        buffer &= (1 << bits) - 1;
    }
    if (bits > 0) out += CROCKFORD[(buffer << (5 - bits)) & 31];
    return out.match(/.{5}/g)!.join('-');
}

const formatOtpRecoveryKey = (key: Uint8Array): string => recoveryDisplay(concat(key, otpRecoveryChecksum(key)));

/** 按第 4.1 节的放宽规则把输入还原成 34 字节（不查校验和）。 */
function decodeRecoveryInput(text: string): Bytes {
    const values: number[] = [];
    for (const symbol of text) {
        if (/[\s-]/.test(symbol)) continue;
        const upper = /^[a-z]$/.test(symbol) ? symbol.toUpperCase() : symbol;
        const value = CROCKFORD.indexOf(upper === 'O' ? '0' : upper === 'I' || upper === 'L' ? '1' : upper);
        if (value < 0 || upper.length !== 1) throw new Error('unknown character');
        values.push(value);
    }
    if (values.length !== 55) throw new Error('wrong length');
    let n = 0n;
    for (const value of values) n = (n << 5n) | BigInt(value);
    if (n & 7n) throw new Error('padding bits are not zero');
    return fromHex((n >> 3n).toString(16).padStart(68, '0'));
}

function parseOtpRecoveryKey(text: string): Bytes {
    const payload = decodeRecoveryInput(text);
    const key = payload.slice(0, 32);
    if (!sameBytes(payload.subarray(32), otpRecoveryChecksum(key))) throw new Error('checksum mismatch');
    return key;
}

/** 按第 4.1 节（私密笔记本的算法）是否是合法的恢复密钥。用 src 的实现判断。 */
async function validAsVaultRecoveryKey(text: string): Promise<boolean> {
    try {
        await parseRecoveryKey(text);
        return true;
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------- X25519 和 Ed25519 的辅助

// RFC 7748 第 5 节的蒙哥马利阶梯，用 BigInt 写。正常的密钥协商用 libsodium；
// libsodium 遇到共享值全零会直接报错、不给结果，向量里写的「全零」由这里算出来。
const P25519 = 2n ** 255n - 19n;

function modPow(base: bigint, exponent: bigint): bigint {
    let result = 1n;
    for (let b = base % P25519, e = exponent; e > 0n; e >>= 1n, b = (b * b) % P25519) {
        if (e & 1n) result = (result * b) % P25519;
    }
    return result;
}

/** X25519 的基点：u = 9。 */
const X25519_BASE_POINT = fromHex(`09${'00'.repeat(31)}`);

function x25519Ladder(scalar: Uint8Array, u: Uint8Array): Bytes {
    const k = copyBytes(scalar);
    k[0] = k[0]! & 248;
    k[31] = (k[31]! & 127) | 64;
    const point = copyBytes(u);
    point[31] = point[31]! & 127;
    const n = littleEndianToBig(k);
    const x1 = littleEndianToBig(point) % P25519;
    let [x2, z2, x3, z3] = [1n, 0n, x1, 1n];
    let swap = 0n;
    const m = (value: bigint): bigint => ((value % P25519) + P25519) % P25519;
    for (let t = 254n; t >= 0n; t--) {
        const bit = (n >> t) & 1n;
        if (swap ^ bit) [x2, x3, z2, z3] = [x3, x2, z3, z2];
        swap = bit;
        const a = m(x2 + z2);
        const aa = m(a * a);
        const b = m(x2 - z2);
        const bb = m(b * b);
        const e = m(aa - bb);
        const c = m(x3 + z3);
        const d = m(x3 - z3);
        const da = m(d * a);
        const cb = m(c * b);
        x3 = m((da + cb) ** 2n);
        z3 = m(x1 * (da - cb) ** 2n);
        x2 = m(aa * bb);
        z2 = m(e * (aa + 121665n * e));
    }
    if (swap) [x2, z2] = [x3, z3];
    return bigToLittleEndian(m(x2 * modPow(z2, P25519 - 2n)));
}

/** Ed25519 的群阶 L = 2^252 + 27742317777372353535851937790883648493。 */
const ED25519_L = 2n ** 252n + 27742317777372353535851937790883648493n;

// ---------------------------------------------------------------- TOTP

const TOTP_HASHES: Record<AlgId, string> = { 1: 'SHA-1', 2: 'SHA-256', 3: 'SHA-512' };

async function totp(
    alg: AlgId,
    digits: number,
    period: number,
    seed: Bytes,
    unixTime: number,
): Promise<{ counter: bigint; mac: Bytes; offset: number; code: string }> {
    const counter = BigInt(Math.floor(unixTime / period));
    const key = await crypto.subtle.importKey('raw', seed, { name: 'HMAC', hash: TOTP_HASHES[alg] }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, uint64(counter)));
    // RFC 4226 第 5.3 节的动态截断
    const offset = mac[mac.length - 1]! & 0x0f;
    const binary =
        ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
    return { counter, mac, offset, code: String(binary % 10 ** digits).padStart(digits, '0') };
}

// ---------------------------------------------------------------- 签名消息和二维码

const SIGN_PURPOSES = ['enable', 'unlock', 'recovery', 'rekey', 'disable'] as const;
type SignPurpose = (typeof SIGN_PURPOSES)[number];
/** 带内容的用途：内容是几项字节直接拼接后的 SHA-256 */
const PURPOSES_WITH_CONTENT: ReadonlySet<string> = new Set(['enable', 'rekey']);
const CHALLENGE_PATTERN = /^[\x21-\x7b\x7d\x7e]{1,256}$/;

/** `securenote/v1|otp-sign|<用途>|<otp_id>|<挑战>|<内容>`。content 是拼接好的字节（不带内容的用途为 null）。 */
function signMessage(purpose: string, otpId: string, challenge: string, content: Uint8Array | null): string {
    if (!(SIGN_PURPOSES as readonly string[]).includes(purpose)) throw new TypeError(`Unknown purpose: ${purpose}`);
    assertUuid(otpId, 'otp_id');
    if (!CHALLENGE_PATTERN.test(challenge)) {
        throw new TypeError('The challenge must be 1 to 256 printable ASCII characters without "|"');
    }
    if (PURPOSES_WITH_CONTENT.has(purpose) !== (content !== null)) {
        throw new TypeError(`Purpose ${purpose} ${content === null ? 'needs' : 'takes no'} content`);
    }
    const digest = content === null ? '' : toHex(sha256(content));
    return `${SIGN_PREFIX}|${purpose}|${otpId}|${challenge}|${digest}`;
}

const transferQr = (instanceId: string, transferId: string, epkN: Uint8Array, s: Uint8Array): string =>
    `${QR_PREFIX}:${QR_VERSION}:${instanceId}:${transferId}:${toBase64Url(concat(epkN, s))}`;

function parseTransferQr(text: string): { instanceId: string; transferId: string; epkN: Bytes; s: Bytes } {
    const parts = text.split(':');
    if (parts.length !== 5) throw new TypeError('The QR code must have 5 parts');
    const [prefix, version, instanceId, transferId, payload] = parts as [string, string, string, string, string];
    if (prefix !== QR_PREFIX) throw new TypeError('Not a transfer QR code');
    if (version !== QR_VERSION) throw new TypeError('Unknown transfer QR version');
    assertUuid(instanceId, 'instance_id');
    assertUuid(transferId, 'transfer id');
    if (!/^[A-Za-z0-9_-]{86}$/.test(payload)) throw new TypeError('The payload must be 86 base64url characters');
    const bytes = fromBase64Url(payload);
    if (bytes.length !== 64 || toBase64Url(bytes) !== payload) throw new TypeError('Non-canonical base64url');
    return { instanceId, transferId, epkN: bytes.slice(0, 32), s: bytes.slice(32) };
}

/** X25519，共享值全零时中止（libsodium 自己会报错，这里再检查一次）。 */
function x25519(secret: Uint8Array, publicKey: Uint8Array): Bytes {
    const shared = copyBytes(sodium.crypto_scalarmult(secret, publicKey));
    if (shared.every((byte) => byte === 0)) throw new Error('X25519 shared value is all zero');
    return shared;
}

const transferInfo = (epkN: Uint8Array, epkO: Uint8Array): Bytes =>
    concat(utf8(`${HKDF_INFO_PREFIX}${LABELS.transfer}`), epkN, epkO);

// ================================================================ 生成

// ---------------------------------------------------------------- 派生

interface RootKeys {
    name: string;
    root: Bytes;
    itemKey: Bytes;
    signSeed: Bytes;
    signPublic: Bytes;
    signSecret: Bytes;
}

interface RecoveryKeys {
    name: string;
    key: Bytes;
    display: string;
    kek: Bytes;
    signSeed: Bytes;
    signPublic: Bytes;
    signSecret: Bytes;
}

function signKeyPair(seed: Bytes): { publicKey: Bytes; secretKey: Bytes } {
    const pair = sodium.crypto_sign_seed_keypair(seed);
    return { publicKey: copyBytes(pair.publicKey), secretKey: copyBytes(pair.privateKey) };
}

async function deriveRoot(name: string, root: Bytes): Promise<RootKeys> {
    const signSeed = await deriveLabel(root, LABELS.sign);
    const pair = signKeyPair(signSeed);
    return {
        name,
        root,
        itemKey: await deriveLabel(root, LABELS.item),
        signSeed,
        signPublic: pair.publicKey,
        signSecret: pair.secretKey,
    };
}

async function deriveRecovery(name: string, key: Bytes): Promise<RecoveryKeys> {
    const display = formatOtpRecoveryKey(key);
    check(sameBytes(parseOtpRecoveryKey(display), key), `恢复密钥 ${name} 的显示格式解不回来`);
    // 编码部分和私密笔记本的一样：换成第 4.1 节的校验和，结果应当与 src 的实现相同
    check(recoveryDisplay(concat(key, sha256(key).slice(0, 2))) === (await formatRecoveryKey(key)), 'Base32 编码不对');
    const signSeed = await deriveLabel(key, LABELS.recoverySign);
    const pair = signKeyPair(signSeed);
    return {
        name,
        key,
        display,
        kek: await deriveLabel(key, LABELS.recoveryKek),
        signSeed,
        signPublic: pair.publicKey,
        signSecret: pair.secretKey,
    };
}

/** 启用时的那一套和换密钥（rekey）之后的那一套。 */
const ROOT = await deriveRoot('main', fixedKey('root-key/main'));
const ROOT_NEW = await deriveRoot('rekeyed', fixedKey('root-key/rekeyed'));
const RECOVERY = await deriveRecovery('main', fixedKey('recovery-key/main'));
const RECOVERY_NEW = await deriveRecovery('rekeyed', fixedKey('recovery-key/rekeyed'));

for (const keys of [ROOT, ROOT_NEW]) {
    check(!sameBytes(keys.itemKey, keys.signSeed), '条目密钥和签名种子不能相同');
    check(
        keys.signSecret.length === 64 && sameBytes(keys.signSecret.subarray(0, 32), keys.signSeed),
        '签名私钥的格式不对',
    );
}

function generateDerivation(): Record<string, unknown> {
    return {
        root_keys: [ROOT, ROOT_NEW].map((k) => ({
            name: k.name,
            note:
                k.name === 'main'
                    ? '启用时生成的根密钥：records、merge 的条目都用它的 item_key_hex 加密，根签名用它的签名种子'
                    : '换密钥（rekey）之后的新根密钥',
            root_key_hex: toHex(k.root),
            item_key_hex: toHex(k.itemKey),
            sign_seed_hex: toHex(k.signSeed),
            sign_public_key_hex: toHex(k.signPublic),
        })),
        recovery_keys: [RECOVERY, RECOVERY_NEW].map((k) => ({
            name: k.name,
            note: k.name === 'main' ? '启用时生成的恢复密钥' : '换密钥（rekey）时一起生成的新恢复密钥',
            recovery_key_hex: toHex(k.key),
            checksum_hex: toHex(otpRecoveryChecksum(k.key)),
            display: k.display,
            kek_hex: toHex(k.kek),
            sign_seed_hex: toHex(k.signSeed),
            sign_public_key_hex: toHex(k.signPublic),
        })),
    };
}

async function generateRecoveryInputs(): Promise<unknown[]> {
    const display = RECOVERY.display;
    const compact = display.replaceAll('-', '');
    const inputs = [
        { name: 'canonical', note: '标准写法', input: display },
        {
            name: 'lowercase-with-spaces',
            note: '全部小写，用空格分组',
            input: display.toLowerCase().replaceAll('-', ' '),
        },
        { name: 'no-separators', note: '没有分隔符，首尾有空白', input: ` ${compact}\n` },
    ];
    const confusable = compact.replaceAll('0', 'O').replaceAll('1', 'L');
    if (confusable !== compact) {
        inputs.push({ name: 'confusable-letters', note: '把 0 写成 O、1 写成 L', input: confusable });
    }
    for (const input of inputs) {
        check(
            sameBytes(parseOtpRecoveryKey(input.input), RECOVERY.key),
            `恢复密钥的写法 ${input.name} 没有解出原来的密钥`,
        );
    }
    return inputs.map((input) => ({ ...input, key_hex: toHex(RECOVERY.key) }));
}

// ---------------------------------------------------------------- 记录

interface RecordInput {
    name: string;
    note: string;
    itemId: string;
    version: number;
    record: OtpRecord;
    deleted: boolean;
}

const account = (fields: Field[]): OtpRecord => ({ version: 1, type: RECORD_TYPE.account, fields });
const group = (fields: Field[]): OtpRecord => ({ version: 1, type: RECORD_TYPE.group, fields });
const settings = (fields: Field[]): OtpRecord => ({ version: 1, type: RECORD_TYPE.settings, fields });

/** 用备注把记录凑到指定的长度（填充之前）。备注是 ASCII，按规律重复。 */
function noteOfLength(length: number): string {
    const pattern = 'SecureNote OTP padding test. ';
    return pattern.repeat(Math.ceil(length / pattern.length)).slice(0, length);
}

/** 64 个字符的排序键（上限）。 */
const LONGEST_SORT_KEY = `${'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'}zz`;

function recordInputs(): RecordInput[] {
    const fullSeed = fixedBytes('record/full/seed', 20);
    const paddingSeed = fixedBytes('record/padding/seed', 20);
    // 填充前正好 255 / 256 字节：2（格式版本、类型）+ 参数字段（11 + 4 + 20）+ 备注字段（11 + n）
    const paddingBase = 2 + FIELD_HEADER_BYTES + 4 + 20 + FIELD_HEADER_BYTES;
    // 最长的记录：已定义的字段全部取上限（约 3.1 KB），再用一个不认识的标签凑到 4095 字节（加 1 字节的 0x80 正好 4096）
    const maxFields = [
        paramsField(T0, 3, 8, 30, fixedBytes('record/max/seed', 128)),
        textField(TAG.issuer, T0, 'I'.repeat(255)),
        textField(TAG.accountName, T0, '名'.repeat(85)),
        textField(TAG.groupId, T0, GROUP_WORK),
        textField(TAG.sortKey, T0, LONGEST_SORT_KEY),
        field(TAG.pinned, T0, new Uint8Array([1])),
        textField(TAG.note, T0, noteOfLength(2000)),
        textField(TAG.icon, T0, `pack:${'n'.repeat(250)}`),
        deletedField(T0, 0),
        field(TAG.rebind, T0, new Uint8Array([1])),
    ];
    const knownMax = rawContent(1, 1, maxFields).length;
    check(knownMax === 3119, `已定义字段的上限加起来应当是 3119 字节，实际是 ${knownMax}`);
    maxFields.push(field(99, T0, fixedBytes('record/max/filler', 4095 - knownMax - FIELD_HEADER_BYTES)));

    return [
        {
            name: 'account-full',
            note: '完整的账号：账号能用的 10 个字段都有（删除时间显式写了 0，建议重新绑定是 1），中文、表情符号、多行备注',
            itemId: accountId(1),
            version: 3,
            deleted: false,
            record: account([
                paramsField(T0 + 1 * MINUTE, 1, 6, 30, fullSeed),
                textField(TAG.issuer, T0 + 1 * MINUTE, '示例银行 🏦'),
                textField(TAG.accountName, T0 + 1 * MINUTE, 'alice@example.com'),
                textField(TAG.groupId, T0 + 5 * MINUTE, GROUP_WORK),
                textField(TAG.sortKey, T0 + 6 * MINUTE, 'a1V'),
                field(TAG.pinned, T0 + 7 * MINUTE, new Uint8Array([1])),
                textField(TAG.note, T0 + 8 * MINUTE, '备用码在保险柜里。\n第二行：客服电话 95500'),
                textField(TAG.icon, T0 + 9 * MINUTE, 'simple-icons:github'),
                deletedField(T0 + 1 * MINUTE, 0),
                field(TAG.rebind, T0 + 10 * MINUTE, new Uint8Array([1])),
            ]),
        },
        {
            name: 'account-minimal',
            note: '最简的账号：只有必须的参数字段（SHA-1、6 位、30 秒，种子 JBSWY3DPEHPK3PXP）。其余字段按默认值处理',
            itemId: accountId(2),
            version: 1,
            deleted: false,
            record: account([paramsField(T0, 1, 6, 30, HELLO_SEED)]),
        },
        {
            name: 'account-param-limits',
            note: '参数取边界：SHA-512、7 位、周期 3600 秒、种子只有 1 字节',
            itemId: accountId(3),
            version: 1,
            deleted: false,
            record: account([paramsField(T0, 3, 7, 3600, new Uint8Array([0x42])), textField(TAG.issuer, T0, 'Limits')]),
        },
        {
            name: 'group',
            note: '分组：分组名和排序键',
            itemId: GROUP_WORK,
            version: 12,
            deleted: false,
            record: group([textField(TAG.groupName, T0 + 2 * HOUR, '工作'), textField(TAG.sortKey, T0, 'a0')]),
        },
        {
            name: 'group-minimal',
            note: '最简的分组：只有分组名，而且只有 1 字节（下限）',
            itemId: GROUP_HOME,
            version: 1,
            deleted: false,
            record: group([textField(TAG.groupName, T0, 'H')]),
        },
        {
            name: 'account-unknown-tags',
            note: '带不认识的标签（13、64、127；64 的值是空的）：解析时连同修改时间和值一起保留，重新编码时按标签顺序原样写回。所属分组写了空串（不在分组里）；图标是不认识的写法 "avatar"，不报错（显示时当作空串）',
            itemId: accountId(4),
            version: 2,
            deleted: false,
            record: account([
                paramsField(T0, 2, 8, 60, fixedBytes('record/unknown/seed', 32)),
                textField(TAG.issuer, T0, 'Future Corp'),
                textField(TAG.groupId, T0 + 3 * MINUTE, ''),
                textField(TAG.icon, T0 + 3 * MINUTE, 'avatar'),
                field(13, T0 + 4 * MINUTE, utf8('from a newer app')),
                field(64, T0 + 5 * MINUTE, new Uint8Array(0)),
                field(127, T0 + 6 * MINUTE, fromHex('00ff10')),
            ]),
        },
        {
            name: 'account-deleted',
            note: '已删除的账号（在「最近删除」里）：删除时间是 T0 加 1 天，这个字段的修改时间与删除时间相同，别的字段都比它旧，所以算删除。图标用首字母色块',
            itemId: accountId(5),
            version: 4,
            deleted: true,
            record: account([
                paramsField(T0, 1, 6, 30, fixedBytes('record/deleted/seed', 20)),
                textField(TAG.issuer, T0, 'Old Service'),
                textField(TAG.icon, T0, 'letter'),
                deletedField(T0 + DAY, T0 + DAY),
            ]),
        },
        {
            name: 'account-kept-after-delete',
            note: '删除时间不为 0，但账号名的修改时间比删除时间这个字段新（别处删了、这里后来又改了，合并后就是这样）：不算删除',
            itemId: accountId(10),
            version: 6,
            deleted: false,
            record: account([
                paramsField(T0, 1, 6, 30, HELLO_SEED),
                textField(TAG.accountName, T0 + 3 * HOUR, 'renamed-later'),
                deletedField(T0 + 2 * HOUR, T0 + 2 * HOUR),
            ]),
        },
        {
            name: 'account-rebind-cleared-by-new-seed',
            note: '换密钥时标了建议重新绑定（标签 11 = 1，T0 加 1 天），后来在网站上换了种子（参数字段 T0 加 2 天写入）：标签 11 仍是 1，但参数字段比它新，不再需要重新绑定',
            itemId: accountId(13),
            version: 9,
            deleted: false,
            record: account([
                paramsField(T0 + 2 * DAY, 1, 6, 30, fixedBytes('record/rebind/new-seed', 20)),
                textField(TAG.issuer, T0, 'Rebound Example'),
                field(TAG.rebind, T0 + DAY, new Uint8Array([1])),
            ]),
        },
        {
            name: 'padding-only-marker',
            note: '填充前正好 255 字节：只补 1 个 0x80，整条 256 字节',
            itemId: accountId(6),
            version: 1,
            deleted: false,
            record: account([
                paramsField(T0, 1, 6, 30, paddingSeed),
                textField(TAG.note, T0, noteOfLength(255 - paddingBase)),
            ]),
        },
        {
            name: 'padding-full-block',
            note: '填充前正好 256 字节：要补满一整块（0x80 加 255 个 0x00），整条 512 字节',
            itemId: accountId(7),
            version: 1,
            deleted: false,
            record: account([
                paramsField(T0, 1, 6, 30, paddingSeed),
                textField(TAG.note, T0, noteOfLength(256 - paddingBase)),
            ]),
        },
        {
            name: 'settings-retention',
            note: '设置记录：「最近删除」保留 365 天。设置记录只认标签 12，没有必须的字段，不会被删除',
            itemId: accountId(9),
            version: 3,
            deleted: false,
            record: settings([field(TAG.retentionDays, T0 + 2 * HOUR, uint16(365))]),
        },
        {
            name: 'settings-empty',
            note: '空的设置记录：没有字段（保留天数按默认的 90 天算），只有格式版本、记录类型和填充',
            itemId: accountId(10),
            version: 1,
            deleted: false,
            record: settings([]),
        },
        {
            name: 'max-size',
            note: '最长的记录：账号能用的 10 个字段全部取上限（种子 128、发行方 255、账号名 255（85 个三字节的汉字）、分组 id 36、排序键 64、置顶、备注 2000、图标 255、删除时间、建议重新绑定），连同格式版本和记录类型共 3119 字节；再用不认识的标签 99 凑到填充前 4095 字节，整条正好 4096 字节。建议重新绑定是 1，但修改时间和参数字段相同，不算需要重新绑定',
            itemId: accountId(8),
            version: 1,
            deleted: false,
            record: account(maxFields),
        },
    ];
}

async function generateRecords(): Promise<Array<Record<string, unknown>>> {
    const vectors = [];
    for (const input of recordInputs()) {
        const bytes = encodeChecked(input.name, input.record);
        check(isDeleted(input.record) === input.deleted, `${input.name} 的「算不算删除」不对`);
        const content = rawContent(input.record.version, input.record.type, input.record.fields).length;
        const { json } = await makeEnvelope(
            input.name,
            OTP_KIND.item,
            ROOT.itemKey,
            fixedNonce(`record/${input.name}`),
            bytes,
            { otpId: OTP_ID, itemId: input.itemId, version: input.version },
        );
        vectors.push({
            name: input.name,
            note: input.note,
            item_id: input.itemId,
            record_type: input.record.type,
            record_type_name: RECORD_TYPE_NAMES[input.record.type],
            deleted: input.deleted,
            needs_rebind: needsRebind(input.record),
            fields: input.record.fields.map(fieldJson),
            content_bytes: content,
            padding_bytes: bytes.length - content,
            record_bytes: bytes.length,
            record_hex: toHex(bytes),
            envelope: json,
        });
    }
    const byName = new Map(vectors.map((v) => [v.name, v]));
    check(byName.get('padding-only-marker')?.record_bytes === 256, '只补 0x80 的记录应当是 256 字节');
    check(byName.get('padding-full-block')?.record_bytes === 512, '补满一整块的记录应当是 512 字节');
    check(byName.get('max-size')?.record_bytes === MAX_RECORD_BYTES, '最长的记录应当正好 4096 字节');
    const rebindNames = vectors.filter((v) => v.needs_rebind).map((v) => v.name);
    check(
        JSON.stringify(rebindNames) === JSON.stringify(['account-full']),
        `需要重新绑定的记录不对：${rebindNames.join('、')}`,
    );
    return vectors;
}

// ---------------------------------------------------------------- 合并

interface MergeInput {
    name: string;
    note: string;
    type: number;
    local: Field[];
    remote: Field[];
    /** 期望的「算不算删除」：local、remote、合并结果 */
    deleted: [boolean, boolean, boolean];
}

function mergeInputs(): MergeInput[] {
    const params = paramsField(T0, 1, 6, 30, fixedBytes('merge/seed', 20));
    const A = RECORD_TYPE.account;
    return [
        {
            name: 'newer-field-wins',
            note: '两边改了不同的字段：每个字段各取修改时间大的。发行方取 local（T0+10 分），账号名取 remote（T0+20 分），备注取 local（T0+15 分，remote 的是 T0+5 分）。参数两边完全相同',
            type: A,
            local: [
                params,
                textField(TAG.issuer, T0 + 10 * MINUTE, 'GitHub'),
                textField(TAG.accountName, T0, 'old-name'),
                textField(TAG.note, T0 + 15 * MINUTE, 'local note'),
            ],
            remote: [
                params,
                textField(TAG.issuer, T0, 'Github'),
                textField(TAG.accountName, T0 + 20 * MINUTE, 'new-name'),
                textField(TAG.note, T0 + 5 * MINUTE, 'remote note'),
            ],
            deleted: [false, false, false],
        },
        {
            name: 'same-time-larger-bytes-wins',
            note: '同一个字段、修改时间相同：取值的字节序大的。发行方 "Bank B" > "Bank A"；参数整体比较，remote 的算法字节是 2（SHA-256）> 1，所以四项一起取 remote 的，不会拼出别的组合',
            type: A,
            local: [
                paramsField(T0 + HOUR, 1, 8, 60, fromHex('ffffffffffffffffffffffffffffffffffffffff')),
                textField(TAG.issuer, T0 + HOUR, 'Bank A'),
            ],
            remote: [
                paramsField(T0 + HOUR, 2, 6, 30, fromHex('0000000000000000000000000000000000000000')),
                textField(TAG.issuer, T0 + HOUR, 'Bank B'),
            ],
            deleted: [false, false, false],
        },
        {
            name: 'same-time-prefix',
            note: '修改时间相同，一个值是另一个的前缀：短的算小，取长的 "alice2"',
            type: A,
            local: [params, textField(TAG.accountName, T0 + HOUR, 'alice2')],
            remote: [params, textField(TAG.accountName, T0 + HOUR, 'alice')],
            deleted: [false, false, false],
        },
        {
            name: 'one-side-only',
            note: '只有一边有的字段取那一边：local 有备注和不认识的标签 20，remote 有置顶和图标，合并后四个都在',
            type: A,
            local: [
                params,
                textField(TAG.note, T0 + MINUTE, '只在这台手机上写的备注'),
                field(20, T0 + MINUTE, utf8('x')),
            ],
            remote: [
                params,
                field(TAG.pinned, T0 + 2 * MINUTE, new Uint8Array([1])),
                textField(TAG.icon, T0 + 2 * MINUTE, 'letter'),
            ],
            deleted: [false, false, false],
        },
        {
            name: 'deleted-then-edited',
            note: '一边删了（T0+2 时）、另一边后来又改了账号名（T0+3 时）：合并结果里删除时间原样保留（不回写），但账号名比删除时间这个字段新，所以算没删。local 算删除、合并结果的删除时间不为 0 却不算删除，App 要提示主人',
            type: A,
            local: [params, textField(TAG.accountName, T0, 'alice'), deletedField(T0 + 2 * HOUR, T0 + 2 * HOUR)],
            remote: [params, textField(TAG.accountName, T0 + 3 * HOUR, 'alice-renamed')],
            deleted: [true, false, false],
        },
        {
            name: 'deleted-then-unknown-tag-edited',
            note: '删了之后，另一边（新版本的 App）只改了一个不认识的标签 30（T0+3 时）：不认识的标签也算「别的字段」，合并后算没删',
            type: A,
            local: [params, deletedField(T0 + 2 * HOUR, T0 + 2 * HOUR)],
            remote: [params, field(30, T0 + 3 * HOUR, utf8('newer app field'))],
            deleted: [true, false, false],
        },
        {
            name: 'deleted-after-edit',
            note: '改账号名（T0+3 时）在前、删除（T0+4 时）在后：账号名取 remote 的，但没有比删除更新的字段，仍算删除',
            type: A,
            local: [params, textField(TAG.accountName, T0, 'alice'), deletedField(T0 + 4 * HOUR, T0 + 4 * HOUR)],
            remote: [params, textField(TAG.accountName, T0 + 3 * HOUR, 'alice-renamed')],
            deleted: [true, false, true],
        },
        {
            name: 'deleted-same-time-as-edit',
            note: '改账号名和删除的修改时间相同（都是 T0+3 时）：不算「更新」，仍算删除',
            type: A,
            local: [params, textField(TAG.accountName, T0, 'alice'), deletedField(T0 + 3 * HOUR, T0 + 3 * HOUR)],
            remote: [params, textField(TAG.accountName, T0 + 3 * HOUR, 'alice-renamed')],
            deleted: [true, false, true],
        },
        {
            name: 'deleted-on-both-sides',
            note: '两边各删了一次（T0+2 时、T0+5 时）：删除时间取修改时间大的 remote，仍算删除',
            type: A,
            local: [params, deletedField(T0 + 2 * HOUR, T0 + 2 * HOUR)],
            remote: [params, deletedField(T0 + 5 * HOUR, T0 + 5 * HOUR)],
            deleted: [true, true, true],
        },
        {
            name: 'restored-elsewhere',
            note: '一边删了（T0+2 时），另一边从「最近删除」里主动恢复了（删除时间写回 0，T0+5 时）：删除时间取 remote 的 0，算没删。合并结果的删除时间是 0，不提示',
            type: A,
            local: [params, deletedField(T0 + 2 * HOUR, T0 + 2 * HOUR)],
            remote: [params, deletedField(T0 + 5 * HOUR, 0)],
            deleted: [true, false, false],
        },
        {
            name: 'unknown-tags',
            note: '不认识的标签也参与合并：标签 13 两边都有，取修改时间大的 remote；标签 99 只有 local 有，保留',
            type: A,
            local: [params, field(13, T0 + HOUR, utf8('L')), field(99, T0, fromHex('0102'))],
            remote: [params, field(13, T0 + 2 * HOUR, utf8('R'))],
            deleted: [false, false, false],
        },
        {
            name: 'settings-retention',
            note: '设置记录：两台手机都改了保留天数，取修改时间大的 local（3650 天），不管哪边的天数大',
            type: RECORD_TYPE.settings,
            local: [field(TAG.retentionDays, T0 + 2 * HOUR, uint16(3650))],
            remote: [field(TAG.retentionDays, T0 + HOUR, uint16(30))],
            deleted: [false, false, false],
        },
        {
            name: 'group',
            note: '分组：分组名两边都改了（remote 的新），排序键只在 local 改了',
            type: RECORD_TYPE.group,
            local: [textField(TAG.groupName, T0 + HOUR, '工作'), textField(TAG.sortKey, T0 + 3 * HOUR, 'a2')],
            remote: [textField(TAG.groupName, T0 + 2 * HOUR, '工作账号'), textField(TAG.sortKey, T0, 'a1')],
            deleted: [false, false, false],
        },
    ];
}

async function sideJson(
    what: string,
    record: OtpRecord,
    itemId: string,
    version: number,
): Promise<{ bytes: Bytes; json: Record<string, unknown> }> {
    const bytes = encodeChecked(what, record);
    const { json } = await makeEnvelope(what, OTP_KIND.item, ROOT.itemKey, fixedNonce(`merge/${what}`), bytes, {
        otpId: OTP_ID,
        itemId,
        version,
    });
    return {
        bytes,
        json: {
            version,
            deleted: isDeleted(record),
            fields: record.fields.map(fieldJson),
            record_hex: toHex(bytes),
            envelope: json,
        },
    };
}

async function generateMerge(): Promise<Array<Record<string, unknown>>> {
    const vectors = [];
    let n = 100;
    for (const input of mergeInputs()) {
        const itemId = input.type === RECORD_TYPE.group ? groupId(++n) : accountId(++n);
        const local: OtpRecord = { version: 1, type: input.type, fields: input.local };
        const remote: OtpRecord = { version: 1, type: input.type, fields: input.remote };
        const localSide = await sideJson(`${input.name}/local`, local, itemId, 4);
        const remoteSide = await sideJson(`${input.name}/remote`, remote, itemId, 5);
        const merged = mergeRecords(parseRecord(localSide.bytes), parseRecord(remoteSide.bytes));
        const reversed = mergeRecords(parseRecord(remoteSide.bytes), parseRecord(localSide.bytes));
        const mergedBytes = encodeChecked(`${input.name}/merged`, merged);
        check(sameBytes(encodeRecord(reversed), mergedBytes), `合并 ${input.name} 的结果与顺序有关`);
        const states = [isDeleted(local), isDeleted(remote), isDeleted(merged)];
        check(JSON.stringify(states) === JSON.stringify(input.deleted), `合并 ${input.name} 的「算不算删除」不对`);
        const prompt = ['deleted-then-edited', 'deleted-then-unknown-tag-edited'].includes(input.name);
        check(promptKeptAfterDelete(local, remote, merged) === prompt, `合并 ${input.name} 的提示不对`);
        vectors.push({
            name: input.name,
            note: input.note,
            item_id: itemId,
            record_type: input.type,
            record_type_name: RECORD_TYPE_NAMES[input.type],
            local: localSide.json,
            remote: remoteSide.json,
            merged: {
                version: 6,
                deleted: isDeleted(merged),
                prompt_kept_after_delete: promptKeptAfterDelete(local, remote, merged),
                fields: merged.fields.map(fieldJson),
                record_hex: toHex(mergedBytes),
            },
        });
    }
    return vectors;
}

/** 三份副本按任何顺序两两合并，结果都一样（第 9.6 节：交换律和结合律）。 */
async function generateMergeThreeWay(): Promise<Array<Record<string, unknown>>> {
    const params = paramsField(T0, 1, 6, 30, fixedBytes('merge-three/seed', 20));
    const cases: Array<{ name: string; note: string; inputs: Field[][]; deleted: boolean[] }> = [
        {
            name: 'deleted-then-edited-on-two-phones',
            note: 'a 在 T0+100 分删了（发行方是 T0+50 分写的），b 在 T0+110 分改了账号名，c 在 T0+130 分改了发行方。旧规则（回写删除时间）下，(a⊔b)⊔c 和 (a⊔c)⊔b 的删除字段修改时间不同；现在合并只逐字段取新，六种顺序的结果逐字节相同，都算没删',
            inputs: [
                [
                    params,
                    textField(TAG.issuer, T0 + 50 * MINUTE, 'Example'),
                    deletedField(T0 + 100 * MINUTE, T0 + 100 * MINUTE),
                ],
                [params, textField(TAG.accountName, T0 + 110 * MINUTE, 'alice-renamed')],
                [params, textField(TAG.issuer, T0 + 130 * MINUTE, 'Example Inc.')],
            ],
            deleted: [true, false, false, false],
        },
        {
            name: 'deleted-last',
            note: '和上一条一样，只是 a 删得最晚（T0+200 分）：六种顺序的结果都算删除',
            inputs: [
                [
                    params,
                    textField(TAG.issuer, T0 + 50 * MINUTE, 'Example'),
                    deletedField(T0 + 200 * MINUTE, T0 + 200 * MINUTE),
                ],
                [params, textField(TAG.accountName, T0 + 110 * MINUTE, 'alice-renamed')],
                [params, textField(TAG.issuer, T0 + 130 * MINUTE, 'Example Inc.')],
            ],
            deleted: [true, false, false, true],
        },
    ];
    const vectors = [];
    let n = 150;
    for (const c of cases) {
        const itemId = accountId(++n);
        const labels = ['a', 'b', 'c'];
        const records = c.inputs.map((fields) => account(fields));
        const sides = [];
        for (const [i, record] of records.entries())
            sides.push(await sideJson(`${c.name}/${labels[i]}`, record, itemId, 3));
        const orders = [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] as const;
        const results = orders.map(([x, y, z]) =>
            encodeRecord(mergeRecords(mergeRecords(records[x]!, records[y]!), records[z]!)),
        );
        check(
            results.every((r) => sameBytes(r, results[0]!)),
            `三方合并 ${c.name} 的结果与顺序有关`,
        );
        const merged = parseRecord(results[0]!);
        check(
            JSON.stringify([...records.map(isDeleted), isDeleted(merged)]) === JSON.stringify(c.deleted),
            `三方合并 ${c.name} 的「算不算删除」不对`,
        );
        vectors.push({
            name: c.name,
            note: c.note,
            item_id: itemId,
            record_type: RECORD_TYPE.account,
            inputs: sides.map((side, i) => ({ label: labels[i], ...side.json })),
            merged: {
                deleted: isDeleted(merged),
                fields: merged.fields.map(fieldJson),
                record_hex: toHex(results[0]!),
            },
        });
    }
    return vectors;
}

// ---------------------------------------------------------------- 换密钥（rekey）和恢复密钥槽

interface RekeyItemEntry {
    itemId: string;
    version: number;
    envelope: Uint8Array;
}

interface RekeyResult {
    json: Record<string, unknown>;
    oldSlot: Bytes;
    newSlot: Bytes;
    /** 请求里的条目（换密钥之后的版本号和信封） */
    entries: RekeyItemEntry[];
    itemListDigest: Bytes;
    /** 各条换密钥之前的信封，反例用来「换掉一条条目的信封」 */
    beforeEnvelopes: Map<string, Bytes>;
}

/**
 * 条目清单的摘要（第 9.8 节 rekey 的内容）：按 id 的字节序排好，每条拼上 id（36 字节 ASCII）‖ 版本号（8 字节大端）‖
 * 信封的 SHA-256（32 字节），整串再做 SHA-256。
 */
function itemListDigest(entries: RekeyItemEntry[]): { joined: Bytes; digest: Bytes } {
    const sorted = [...entries].sort((a, b) => compareBytes(utf8(a.itemId), utf8(b.itemId)));
    for (const entry of sorted) assertUuid(entry.itemId, 'item id');
    const joined = concat(...sorted.flatMap((e) => [utf8(e.itemId), uint64(BigInt(e.version)), sha256(e.envelope)]));
    check(joined.length === sorted.length * 76, '条目清单每条应当是 76 字节');
    return { joined, digest: sha256(joined) };
}

async function generateRekey(): Promise<RekeyResult> {
    const slotAad = { otpId: OTP_ID, itemId: RECOVERY_ITEM_ID, version: null };
    const oldSlot = await makeEnvelope(
        '启用时的恢复密钥槽',
        OTP_KIND.recoverySlot,
        RECOVERY.kek,
        fixedNonce('recovery-slot/main'),
        ROOT.root,
        slotAad,
        true,
    );
    const newSlot = await makeEnvelope(
        '换密钥后的恢复密钥槽',
        OTP_KIND.recoverySlot,
        RECOVERY_NEW.kek,
        fixedNonce('recovery-slot/rekeyed'),
        ROOT_NEW.root,
        slotAad,
        true,
    );
    await mustFail('旧的恢复 KEK 解新槽', () =>
        openOtp(OTP_KIND.recoverySlot, RECOVERY.kek, newSlot.envelope, slotAad),
    );

    // 三条条目：一条只是换了密钥重新加密；一条换密钥时选了「标成建议重新绑定」，多写了标签 11 = 1；
    // 一条在「最近删除」里：App 自动写入不碰算删除的条目，所以只换版本号，字段完全不变，也不写标签 11
    const rekeyAt = T0 + DAY;
    const markedSeed = fixedBytes('rekey/marked/seed', 32);
    const itemInputs = [
        {
            name: 'reencrypted',
            note: '只重新加密：记录不变，旧条目密钥、版本 7 → 新条目密钥、版本 8',
            itemId: accountId(9),
            version: 7,
            before: [paramsField(T0, 1, 6, 30, HELLO_SEED), textField(TAG.issuer, T0, 'Rekey Example')],
            after: [paramsField(T0, 1, 6, 30, HELLO_SEED), textField(TAG.issuer, T0, 'Rekey Example')],
        },
        {
            name: 'marked-rebind',
            note: '换密钥时选了「把现有的账号都标成建议重新绑定」：重新加密之前写入标签 11 = 1（修改时间是换密钥的时间 T0 加 1 天，比参数字段新，所以需要重新绑定）。版本 3 → 4',
            itemId: accountId(11),
            version: 3,
            before: [paramsField(T0, 2, 6, 30, markedSeed), textField(TAG.issuer, T0, 'Marked Example')],
            after: [
                paramsField(T0, 2, 6, 30, markedSeed),
                textField(TAG.issuer, T0, 'Marked Example'),
                field(TAG.rebind, rekeyAt, new Uint8Array([1])),
            ],
        },
        {
            name: 'deleted',
            note: '「最近删除」里的账号：同样选了标成建议重新绑定，但算删除的条目不碰，字段完全不变（不写标签 11），只有版本号 12 → 13',
            itemId: accountId(12),
            version: 12,
            before: [
                paramsField(T0, 1, 6, 30, fixedBytes('rekey/deleted/seed', 20)),
                textField(TAG.issuer, T0, 'Deleted Example'),
                deletedField(T0 + 12 * HOUR, T0 + 12 * HOUR),
            ],
            after: [
                paramsField(T0, 1, 6, 30, fixedBytes('rekey/deleted/seed', 20)),
                textField(TAG.issuer, T0, 'Deleted Example'),
                deletedField(T0 + 12 * HOUR, T0 + 12 * HOUR),
            ],
        },
    ];
    const items = [];
    const entries: RekeyItemEntry[] = [];
    const beforeEnvelopes = new Map<string, Bytes>();
    for (const input of itemInputs) {
        const sides: Record<string, unknown> = {};
        for (const [label, fields, key, version] of [
            ['before', input.before, ROOT.itemKey, input.version],
            ['after', input.after, ROOT_NEW.itemKey, input.version + 1],
        ] as const) {
            const record = account([...fields]);
            const bytes = encodeChecked(`换密钥的条目 ${input.name}/${label}`, record);
            check(isDeleted(record) === (input.name === 'deleted'), `换密钥的条目 ${input.name} 的「算不算删除」不对`);
            check(
                needsRebind(record) === (input.name === 'marked-rebind' && label === 'after'),
                `换密钥的条目 ${input.name} 的「需要重新绑定」不对`,
            );
            const aad = { otpId: OTP_ID, itemId: input.itemId, version };
            const { envelope, json } = await makeEnvelope(
                `换密钥的条目 ${input.name}/${label}`,
                OTP_KIND.item,
                key,
                fixedNonce(`rekey/item/${input.name}/${label}`),
                bytes,
                aad,
            );
            const otherKey = label === 'before' ? ROOT_NEW.itemKey : ROOT.itemKey;
            await mustFail(`换密钥的条目 ${input.name}/${label} 用另一把条目密钥解`, () =>
                openOtp(OTP_KIND.item, otherKey, envelope, aad),
            );
            if (label === 'before') beforeEnvelopes.set(input.itemId, envelope);
            else entries.push({ itemId: input.itemId, version, envelope });
            sides[label] = {
                version,
                deleted: isDeleted(record),
                needs_rebind: needsRebind(record),
                fields: record.fields.map(fieldJson),
                record_hex: toHex(bytes),
                envelope: json,
            };
        }
        items.push({ name: input.name, note: input.note, item_id: input.itemId, ...sides });
    }
    const deletedItem = itemInputs.find((i) => i.name === 'deleted')!;
    check(
        JSON.stringify(deletedItem.before.map(fieldJson)) === JSON.stringify(deletedItem.after.map(fieldJson)),
        '已删除的条目换密钥前后字段应当完全相同',
    );
    const list = itemListDigest(entries);
    const sortedEntries = [...entries].sort((a, b) => compareBytes(utf8(a.itemId), utf8(b.itemId)));

    const keySet = (root: RootKeys, recovery: RecoveryKeys, slot: EnvelopeJson): Record<string, unknown> => ({
        root_key_hex: toHex(root.root),
        item_key_hex: toHex(root.itemKey),
        root_sign_public_key_hex: toHex(root.signPublic),
        recovery_key_hex: toHex(recovery.key),
        recovery_kek_hex: toHex(recovery.kek),
        recovery_sign_public_key_hex: toHex(recovery.signPublic),
        recovery_slot: slot,
    });
    return {
        oldSlot: oldSlot.envelope,
        newSlot: newSlot.envelope,
        entries,
        itemListDigest: list.digest,
        beforeEnvelopes,
        json: {
            note: '一次换密钥（第 9.10 节）：根密钥和恢复密钥一起换，otp_id 不变。before 是启用时的那一套（enable 的签名内容用它的公钥和恢复密钥槽），after 是换密钥之后的（rekey 的签名内容用它的）。items 是条目在换密钥前后的记录和信封（旧条目密钥、版本 N → 新条目密钥、版本 N + 1）：一条只重新加密，一条标成了建议重新绑定（标签 11 = 1），一条在「最近删除」里（字段完全不变）。item_list 是 rekey 签名内容里的条目清单摘要',
            otp_id: OTP_ID,
            before: keySet(ROOT, RECOVERY, oldSlot.json),
            after: keySet(ROOT_NEW, RECOVERY_NEW, newSlot.json),
            items,
            item_list: {
                note: '条目清单的摘要（第 9.8 节 rekey 的内容最后一项）：items 里换密钥之后的那一份，按 id 的字节序排好，每条拼上 id（36 字节 ASCII）‖ 版本号（8 字节大端）‖ 信封的 SHA-256，joined_hex 是拼好的整串，digest_hex 是它的 SHA-256',
                entries: sortedEntries.map((e) => ({
                    item_id: e.itemId,
                    version: e.version,
                    envelope_sha256_hex: toHex(sha256(e.envelope)),
                })),
                joined_hex: toHex(list.joined),
                digest_hex: toHex(list.digest),
            },
        },
    };
}

// ---------------------------------------------------------------- 签名

interface Signer {
    role: 'root' | 'recovery' | 'old_root' | 'new_root' | 'new_recovery';
    seed: Bytes;
    publicKey: Bytes;
    secretKey: Bytes;
}

const signer = (role: Signer['role'], keys: RootKeys | RecoveryKeys): Signer => ({
    role,
    seed: keys.signSeed,
    publicKey: keys.signPublic,
    secretKey: keys.signSecret,
});

const challengeFor = (label: string): string => toBase64Url(fixedBytes(`challenge/${label}`, 24));

/** 256 个字符的挑战（上限），把 0x21 到 0x7E 里除了 | 以外的字符依次轮一遍。 */
const LONGEST_CHALLENGE = (() => {
    const chars = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)).filter(
        (c) => c !== '|',
    );
    return Array.from({ length: 256 }, (_, i) => chars[i % chars.length]).join('');
})();

function sign(message: string, who: Signer): Bytes {
    const signature = copyBytes(sodium.crypto_sign_detached(utf8(message), who.secretKey));
    check(sodium.crypto_sign_verify_detached(signature, utf8(message), who.publicKey), '签名自己验证不过');
    return signature;
}

interface ContentPart {
    name: string;
    bytes: Uint8Array;
}

function generateSignatures(rekey: RekeyResult): Array<Record<string, unknown>> {
    const enableContent: ContentPart[] = [
        { name: 'root_sign_public_key', bytes: ROOT.signPublic },
        { name: 'recovery_sign_public_key', bytes: RECOVERY.signPublic },
        { name: 'recovery_slot', bytes: rekey.oldSlot },
    ];
    const rekeyContent: ContentPart[] = [
        { name: 'new_root_sign_public_key', bytes: ROOT_NEW.signPublic },
        { name: 'new_recovery_sign_public_key', bytes: RECOVERY_NEW.signPublic },
        { name: 'new_recovery_slot', bytes: rekey.newSlot },
        { name: 'item_list_digest', bytes: rekey.itemListDigest },
    ];
    const inputs: Array<{
        name: string;
        purpose: SignPurpose;
        who: Signer;
        content: ContentPart[] | null;
        note: string;
        challenge?: string;
    }> = [
        {
            name: 'enable/root',
            purpose: 'enable',
            who: signer('root', ROOT),
            content: enableContent,
            note: '启用：根签名签一次。内容 = 根签名公钥 ‖ 恢复签名公钥 ‖ 恢复密钥槽（rekey.before 里的那三项）',
        },
        {
            name: 'enable/recovery',
            purpose: 'enable',
            who: signer('recovery', RECOVERY),
            content: enableContent,
            note: '启用：恢复签名签同一条消息',
        },
        {
            name: 'unlock/root',
            purpose: 'unlock',
            who: signer('root', ROOT),
            content: null,
            note: '解锁同步：根签名，内容为空（末尾的 | 保留）',
        },
        {
            name: 'unlock/root/challenge-256',
            purpose: 'unlock',
            who: signer('root', ROOT),
            content: null,
            challenge: LONGEST_CHALLENGE,
            note: '解锁同步，挑战取上限：256 个字符，0x21 到 0x7E 里除了 | 以外的字符依次轮一遍',
        },
        {
            name: 'recovery/recovery',
            purpose: 'recovery',
            who: signer('recovery', RECOVERY),
            content: null,
            note: '用恢复密钥取回恢复密钥槽：恢复签名',
        },
        {
            name: 'rekey/old_root',
            purpose: 'rekey',
            who: signer('old_root', ROOT),
            content: rekeyContent,
            note: '换密钥：旧的根签名。内容 = 新根签名公钥 ‖ 新恢复签名公钥 ‖ 新恢复密钥槽（rekey.after 里的那三项）‖ 条目清单的摘要（rekey.item_list.digest_hex，32 字节原始字节）',
        },
        {
            name: 'rekey/new_root',
            purpose: 'rekey',
            who: signer('new_root', ROOT_NEW),
            content: rekeyContent,
            note: '换密钥：新的根签名签同一条消息',
        },
        {
            name: 'rekey/new_recovery',
            purpose: 'rekey',
            who: signer('new_recovery', RECOVERY_NEW),
            content: rekeyContent,
            note: '换密钥：新的恢复签名签同一条消息',
        },
        { name: 'disable/root', purpose: 'disable', who: signer('root', ROOT), content: null, note: '停用：根签名' },
    ];
    const vectors = inputs.map((input) => {
        const challenge = input.challenge ?? challengeFor(input.purpose);
        const content = input.content === null ? null : concat(...input.content.map((p) => p.bytes));
        const message = signMessage(input.purpose, OTP_ID, challenge, content);
        return {
            name: input.name,
            note: input.note,
            purpose: input.purpose,
            signer: input.who.role,
            otp_id: OTP_ID,
            challenge,
            content_parts: (input.content ?? []).map((p) => ({ name: p.name, hex: toHex(p.bytes) })),
            content_hex: content === null ? null : toHex(content),
            content_sha256: content === null ? '' : toHex(sha256(content)),
            message_utf8: message,
            message_hex: toHex(utf8(message)),
            seed_hex: toHex(input.who.seed),
            public_key_hex: toHex(input.who.publicKey),
            signature_hex: toHex(sign(message, input.who)),
        };
    });
    check(new Set(vectors.map((v) => v.purpose)).size === SIGN_PURPOSES.length, '签名向量没有覆盖每种用途');
    check(LONGEST_CHALLENGE.length === 256 && !LONGEST_CHALLENGE.includes('|'), '最长的挑战不对');
    return vectors;
}

// ---------------------------------------------------------------- 换手机

const ESK_N = fixedKey('transfer/esk-n');
const ESK_O = fixedKey('transfer/esk-o');
const EPK_N = copyBytes(sodium.crypto_scalarmult_base(ESK_N));
const EPK_O = copyBytes(sodium.crypto_scalarmult_base(ESK_O));
const TRANSFER_S = fixedKey('transfer/s');

interface TransferResult {
    json: Record<string, unknown>;
    envelope: Bytes;
    k: Bytes;
    content: Bytes;
}

async function generateTransfer(): Promise<TransferResult> {
    check(sameBytes(x25519Ladder(ESK_N, X25519_BASE_POINT), EPK_N), '阶梯算出的公钥与 libsodium 不同');
    // 旧手机：扫码得到 epk_N 和 s，算共享值和 k，加密根密钥
    const qr = transferQr(INSTANCE_ID, TRANSFER_ID, EPK_N, TRANSFER_S);
    const scanned = parseTransferQr(qr);
    check(sameBytes(scanned.epkN, EPK_N) && sameBytes(scanned.s, TRANSFER_S), '二维码解不回原来的内容');
    check(qr.split(':')[4]!.length === 86, '二维码里的 base64url 应当是 86 个字符');
    const shared = x25519(ESK_O, scanned.epkN);
    check(sameBytes(shared, x25519Ladder(ESK_O, EPK_N)), '阶梯算出的共享值与 libsodium 不同');
    const info = transferInfo(scanned.epkN, EPK_O);
    const k = await hkdf(shared, scanned.s, info);
    const aad = { otpId: OTP_ID, itemId: TRANSFER_ID, version: null };
    const { envelope, json } = await makeEnvelope(
        '换手机的中转',
        OTP_KIND.transfer,
        k,
        fixedNonce('transfer/envelope'),
        ROOT.root,
        aad,
        true,
    );
    const content = concat(EPK_O, envelope);

    // 新手机：取走中转内容，用 esk_N 和 s 算出同一个 k，解开得到根密钥，再核对根签名公钥
    const epkO = content.subarray(0, 32);
    const sharedNew = x25519(ESK_N, epkO);
    check(sameBytes(sharedNew, shared), '两边算出的共享值不同');
    const kNew = await hkdf(sharedNew, TRANSFER_S, transferInfo(EPK_N, epkO));
    check(sameBytes(kNew, k), '两边算出的 k 不同');
    const root = await openOtp(OTP_KIND.transfer, kNew, content.subarray(32), aad);
    check(sameBytes(root, ROOT.root), '新手机解不出根密钥');
    const signPublic = signKeyPair(await deriveLabel(copyBytes(root), LABELS.sign)).publicKey;
    check(sameBytes(signPublic, ROOT.signPublic), '新手机派生的根签名公钥对不上');

    return {
        envelope,
        k,
        content,
        json: {
            note: '旧手机把根密钥（derivation.root_keys 的 main）转交给新手机的全过程',
            instance_id: INSTANCE_ID,
            transfer_id: TRANSFER_ID,
            otp_id: OTP_ID,
            root_key_hex: toHex(ROOT.root),
            root_sign_public_key_hex: toHex(ROOT.signPublic),
            esk_n_hex: toHex(ESK_N),
            epk_n_hex: toHex(EPK_N),
            s_hex: toHex(TRANSFER_S),
            qr_payload_hex: toHex(concat(EPK_N, TRANSFER_S)),
            qr_payload_base64url: toBase64Url(concat(EPK_N, TRANSFER_S)),
            qr_string: qr,
            esk_o_hex: toHex(ESK_O),
            epk_o_hex: toHex(EPK_O),
            shared_hex: toHex(shared),
            hkdf_salt_hex: toHex(TRANSFER_S),
            hkdf_info_hex: toHex(info),
            k_hex: toHex(k),
            envelope: json,
            transfer_content_hex: toHex(content),
            transfer_content_base64url: toBase64Url(content),
        },
    };
}

// ---------------------------------------------------------------- TOTP

const RFC6238_SEEDS: Record<AlgId, string> = {
    1: '12345678901234567890',
    2: '12345678901234567890123456789012',
    3: '1234567890123456789012345678901234567890123456789012345678901234',
};

/** RFC 6238 附录 B 的表（8 位，周期 30 秒）。SHA-256、SHA-512 的种子按勘误 2866 是 32、64 字节。 */
const RFC6238_TABLE: Array<{ time: number; counter: string; codes: Record<AlgId, string> }> = [
    { time: 59, counter: '0000000000000001', codes: { 1: '94287082', 2: '46119246', 3: '90693936' } },
    { time: 1111111109, counter: '00000000023523EC', codes: { 1: '07081804', 2: '68084774', 3: '25091201' } },
    { time: 1111111111, counter: '00000000023523ED', codes: { 1: '14050471', 2: '67062674', 3: '99943326' } },
    { time: 1234567890, counter: '000000000273EF07', codes: { 1: '89005924', 2: '91819424', 3: '93441116' } },
    { time: 2000000000, counter: '0000000003F940AA', codes: { 1: '69279037', 2: '90698825', 3: '38618901' } },
    { time: 20000000000, counter: '0000000027BC86AA', codes: { 1: '65353130', 2: '77737706', 3: '47863826' } },
];

interface TotpInput {
    name: string;
    note: string;
    alg: AlgId;
    digits: number;
    period: number;
    seed: Bytes;
    seedAscii: string | null;
    time: number;
}

async function totpVector(input: TotpInput): Promise<Record<string, unknown> & { code: string; counter_hex: string }> {
    const result = await totp(input.alg, input.digits, input.period, input.seed, input.time);
    return {
        name: input.name,
        note: input.note,
        algorithm: ALG_NAMES[input.alg]!,
        algorithm_id: input.alg,
        digits: input.digits,
        period: input.period,
        seed_hex: toHex(input.seed),
        seed_ascii: input.seedAscii,
        params_value_hex: toHex(paramsValue(input.alg, input.digits, input.period, input.seed)),
        unix_time: input.time,
        counter_hex: toHex(uint64(result.counter)),
        hmac_hex: toHex(result.mac),
        offset: result.offset,
        code: result.code,
    };
}

async function generateTotp(): Promise<{ rfc: unknown[]; extra: unknown[] }> {
    const rfc = [];
    for (const row of RFC6238_TABLE) {
        for (const alg of [1, 2, 3] as const) {
            const v = await totpVector({
                name: `rfc6238-${ALG_NAMES[alg]!.toLowerCase()}-${row.time}`,
                note: `RFC 6238 附录 B：T = ${row.counter}`,
                alg,
                digits: 8,
                period: 30,
                seed: utf8(RFC6238_SEEDS[alg]),
                seedAscii: RFC6238_SEEDS[alg],
                time: row.time,
            });
            check(v.code === row.codes[alg], `${v.name} 的结果是 ${v.code}，RFC 6238 附录 B 是 ${row.codes[alg]}`);
            check(v.counter_hex === row.counter.toLowerCase(), `${v.name} 的计数器与 RFC 不同`);
            rfc.push(v);
        }
    }
    check(rfc.length === 18, 'RFC 6238 附录 B 应当有 18 个向量');

    const sha1Seed = utf8(RFC6238_SEEDS[1]);
    const tSec = T0 / 1000;
    const extraInputs: TotpInput[] = [
        ...[59, 1234567890, 20000000000].map((time) => ({
            name: `sha1-6-digits-60s-${time}`,
            note:
                time === 59
                    ? '6 位、60 秒（SHA-1，RFC 6238 的 20 字节种子）。计数器是 0，结果与 RFC 4226 附录 D 的第 0 个 HOTP 值 755224 相同'
                    : '6 位、60 秒（SHA-1，RFC 6238 的 20 字节种子）',
            alg: 1 as const,
            digits: 6,
            period: 60,
            seed: sha1Seed,
            seedAscii: RFC6238_SEEDS[1],
            time,
        })),
        ...([2, 3] as const).map((alg) => ({
            name: `${ALG_NAMES[alg]!.toLowerCase()}-6-digits-60s-1234567890`,
            note: `6 位、60 秒（${ALG_NAMES[alg]}，RFC 6238 的 ${RFC6238_SEEDS[alg].length} 字节种子）`,
            alg,
            digits: 6,
            period: 60,
            seed: utf8(RFC6238_SEEDS[alg]),
            seedAscii: RFC6238_SEEDS[alg],
            time: 1234567890,
        })),
        {
            name: 'sha1-6-digits-30s-1111111109',
            note: '最常见的配置：6 位、30 秒。和 RFC 的 8 位结果是同一个数取不同的位数（07081804 → 081804）',
            alg: 1,
            digits: 6,
            period: 30,
            seed: sha1Seed,
            seedAscii: RFC6238_SEEDS[1],
            time: 1111111109,
        },
        {
            name: 'sha1-7-digits-30s-1234567890',
            note: '7 位',
            alg: 1,
            digits: 7,
            period: 30,
            seed: sha1Seed,
            seedAscii: RFC6238_SEEDS[1],
            time: 1234567890,
        },
        {
            name: 'hello-seed-window-end',
            note: '种子 JBSWY3DPEHPK3PXP，T0（2026-12-08T00:00:00Z）之后第 29 秒：还在第一个 30 秒的窗口里',
            alg: 1,
            digits: 6,
            period: 30,
            seed: HELLO_SEED,
            seedAscii: null,
            time: tSec + 29,
        },
        {
            name: 'hello-seed-window-start',
            note: '同上，第 30 秒：进入下一个窗口，计数器加 1',
            alg: 1,
            digits: 6,
            period: 30,
            seed: HELLO_SEED,
            seedAscii: null,
            time: tSec + 30,
        },
        {
            name: 'period-1-counter-over-32-bits',
            note: '周期 1 秒、时间 20000000000：计数器超过 2^32，检查 8 字节大端写满了高位',
            alg: 1,
            digits: 8,
            period: 1,
            seed: sha1Seed,
            seedAscii: RFC6238_SEEDS[1],
            time: 20000000000,
        },
        {
            name: 'period-3600',
            note: '周期 3600 秒（上限）',
            alg: 1,
            digits: 6,
            period: 3600,
            seed: sha1Seed,
            seedAscii: RFC6238_SEEDS[1],
            time: tSec,
        },
        {
            name: 'seed-1-byte',
            note: '种子只有 1 字节（下限）',
            alg: 1,
            digits: 6,
            period: 30,
            seed: new Uint8Array([0x42]),
            seedAscii: null,
            time: tSec,
        },
        ...([1, 2, 3] as const).map((alg) => ({
            name: `${ALG_NAMES[alg]!.toLowerCase()}-seed-128-bytes`,
            note:
                alg === 3
                    ? '种子 128 字节（上限），正好等于 SHA-512 的 HMAC 分组长度：不先做哈希'
                    : `种子 128 字节（上限），超过 ${ALG_NAMES[alg]} 的 HMAC 分组长度（64 字节）：HMAC 先把它哈希一次`,
            alg,
            digits: 6,
            period: 30,
            seed: fixedBytes('totp/seed-128', 128),
            seedAscii: null,
            time: tSec,
        })),
    ];
    const extra = [];
    for (const input of extraInputs) extra.push(await totpVector(input));
    const byName = new Map(extra.map((v) => [v.name, v]));
    check(byName.get('sha1-6-digits-30s-1111111109')?.code === '081804', '6 位的结果应当是 8 位结果的后 6 位');
    // 时间 59、周期 60 时计数器是 0，相当于 RFC 4226 附录 D 的第 0 个 HOTP 值
    check(byName.get('sha1-6-digits-60s-59')?.code === '755224', '计数器为 0 的结果应当等于 RFC 4226 附录 D 的 755224');
    check(
        BigInt(`0x${byName.get('hello-seed-window-start')!.counter_hex}`) ===
            BigInt(`0x${byName.get('hello-seed-window-end')!.counter_hex}`) + 1n,
        '窗口边界两侧的计数器应当差 1',
    );
    check(BigInt(`0x${byName.get('period-1-counter-over-32-bits')!.counter_hex}`) > 0xffffffffn, '计数器应当超过 2^32');
    return { rfc, extra };
}

// ---------------------------------------------------------------- 附加认证数据

async function generateAad(): Promise<{ valid: unknown[]; invalid: unknown[] }> {
    const validInputs: Array<{ name: string; note: string; kind: OtpKind; aad: OtpAad }> = [
        {
            name: 'item-version-1',
            note: '种类 8，新建时版本号为 1',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: accountId(1), version: 1 },
        },
        {
            name: 'item-largest-version',
            note: '种类 8，版本号取上限 9007199254740991（2^53 − 1）：十进制，没有千分位、没有科学计数法',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: accountId(1), version: Number.MAX_SAFE_INTEGER },
        },
        {
            name: 'recovery-slot',
            note: '种类 9：条目 id 固定是 recovery，版本号留空（末尾的 | 保留）',
            kind: 9,
            aad: { otpId: OTP_ID, itemId: RECOVERY_ITEM_ID, version: null },
        },
        {
            name: 'transfer',
            note: '种类 10：条目 id 是中转 id，版本号留空',
            kind: 10,
            aad: { otpId: OTP_ID, itemId: TRANSFER_ID, version: null },
        },
    ];
    const valid = validInputs.map((v) => {
        const text = otpAadText(v.kind, v.aad);
        return {
            name: v.name,
            note: v.note,
            kind: v.kind,
            aad: aadJson(v.aad),
            aad_utf8: text,
            aad_hex: toHex(utf8(text)),
        };
    });
    const item = accountId(1);
    const invalidInputs: Array<{ name: string; note: string; kind: number; aad: OtpAad }> = [
        {
            name: 'item-without-version',
            note: '种类 8 没给版本号',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: item, version: null },
        },
        {
            name: 'item-version-0',
            note: '种类 8 的版本号是 0（从 1 开始）',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: item, version: 0 },
        },
        {
            name: 'item-version-2-pow-53',
            note: '种类 8 的版本号是 9007199254740992（2^53），超出上限',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: item, version: Number.MAX_SAFE_INTEGER + 1 },
        },
        {
            name: 'recovery-slot-with-version',
            note: '种类 9 带了版本号',
            kind: 9,
            aad: { otpId: OTP_ID, itemId: RECOVERY_ITEM_ID, version: 1 },
        },
        {
            name: 'transfer-with-version',
            note: '种类 10 带了版本号',
            kind: 10,
            aad: { otpId: OTP_ID, itemId: TRANSFER_ID, version: 1 },
        },
        {
            name: 'recovery-slot-other-item-id',
            note: '种类 9 的条目 id 不是 recovery',
            kind: 9,
            aad: { otpId: OTP_ID, itemId: item, version: null },
        },
        {
            name: 'item-id-recovery-for-kind-8',
            note: '种类 8 的条目 id 写成 recovery：只有种类 9 用它，其它种类的条目 id 必须是 UUID',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: RECOVERY_ITEM_ID, version: 1 },
        },
        { name: 'empty-otp-id', note: 'otp_id 是空串', kind: 8, aad: { otpId: '', itemId: item, version: 1 } },
        {
            name: 'otp-id-uppercase',
            note: 'otp_id 是大写的 UUID',
            kind: 8,
            aad: { otpId: OTP_ID.toUpperCase(), itemId: item, version: 1 },
        },
        {
            name: 'otp-id-without-hyphens',
            note: 'otp_id 没有短横线（32 个字符）',
            kind: 8,
            aad: { otpId: OTP_ID.replaceAll('-', ''), itemId: item, version: 1 },
        },
        {
            name: 'otp-id-with-separator',
            note: 'otp_id 后面接了 |',
            kind: 8,
            aad: { otpId: `${OTP_ID}|x`, itemId: item, version: 1 },
        },
        {
            name: 'item-id-uppercase',
            note: '种类 8 的条目 id 是大写的 UUID',
            kind: 8,
            aad: { otpId: OTP_ID, itemId: item.toUpperCase(), version: 1 },
        },
        {
            name: 'empty-transfer-id',
            note: '种类 10 的中转 id 是空串',
            kind: 10,
            aad: { otpId: OTP_ID, itemId: '', version: null },
        },
        {
            name: 'transfer-id-braced',
            note: '种类 10 的中转 id 带了花括号',
            kind: 10,
            aad: { otpId: OTP_ID, itemId: `{${TRANSFER_ID}}`, version: null },
        },
        {
            name: 'kind-7',
            note: '种类 7 不是验证码器的种类（属于私密笔记本，附加认证数据是第 5.2 节的格式）',
            kind: 7,
            aad: { otpId: OTP_ID, itemId: item, version: null },
        },
        { name: 'kind-11', note: '种类 11 是预留的', kind: 11, aad: { otpId: OTP_ID, itemId: item, version: null } },
    ];
    const invalid = [];
    for (const v of invalidInputs) {
        await mustFail(`附加认证数据反例 ${v.name}`, () => otpAadText(v.kind, v.aad));
        invalid.push({ name: v.name, note: v.note, kind: v.kind, aad: aadJson(v.aad) });
    }
    return { valid, invalid };
}

// ---------------------------------------------------------------- 反例：信封

const withByte = (bytes: Uint8Array, index: number, change: (byte: number) => number): Bytes => {
    const out = copyBytes(bytes);
    const at = index < 0 ? out.length + index : index;
    out[at] = change(out[at]!) & 0xff;
    return out;
};
const flip = (bytes: Uint8Array, index: number): Bytes => withByte(bytes, index, (b) => b ^ 0x01);

interface EnvelopeBase {
    name: string;
    note: string;
    kind: OtpKind;
    key: Bytes;
    aad: OtpAad;
    plaintext: Uint8Array;
    envelope: Bytes;
}

async function generateNegativeEnvelopes(
    transfer: TransferResult,
    rekey: RekeyResult,
): Promise<{ bases: unknown[]; cases: unknown[] }> {
    const itemPlain = encodeChecked(
        '反例的基准',
        account([paramsField(T0, 1, 6, 30, HELLO_SEED), textField(TAG.issuer, T0, 'Example')]),
    );
    const itemAad = { otpId: OTP_ID, itemId: accountId(200), version: 3 };
    const item: EnvelopeBase = {
        name: 'item',
        note: '种类 8：一条账号，版本号 3',
        kind: OTP_KIND.item,
        key: ROOT.itemKey,
        aad: itemAad,
        plaintext: itemPlain,
        envelope: await sealOtp(OTP_KIND.item, ROOT.itemKey, fixedNonce('negative/item'), itemPlain, itemAad),
    };
    const recoveryAad = { otpId: OTP_ID, itemId: RECOVERY_ITEM_ID, version: null };
    const recovery: EnvelopeBase = {
        name: 'recovery-slot',
        note: '种类 9：启用时的恢复密钥槽（rekey.before.recovery_slot）',
        kind: OTP_KIND.recoverySlot,
        key: RECOVERY.kek,
        aad: recoveryAad,
        plaintext: ROOT.root,
        envelope: rekey.oldSlot,
    };
    const transferAad = { otpId: OTP_ID, itemId: TRANSFER_ID, version: null };
    const transferBase: EnvelopeBase = {
        name: 'transfer',
        note: '种类 10：换手机的中转（就是 transfer 里的那个信封）',
        kind: OTP_KIND.transfer,
        key: transfer.k,
        aad: transferAad,
        plaintext: ROOT.root,
        envelope: transfer.envelope,
    };
    const bases = [item, recovery, transferBase];

    const shared = x25519(ESK_O, EPK_N);
    const swappedKey = await hkdf(shared, TRANSFER_S, transferInfo(EPK_O, EPK_N));
    const unsaltedKey = await hkdf(shared, new Uint8Array(0), transferInfo(EPK_N, EPK_O));

    interface Case {
        name: string;
        note: string;
        base: EnvelopeBase;
        kind?: OtpKind;
        key?: Bytes;
        aad?: OtpAad;
        envelope?: Bytes;
    }
    const inputs: Case[] = [
        {
            name: 'item-other-otp-id',
            note: '换 otp_id：搬到别的验证码器下',
            base: item,
            aad: { ...itemAad, otpId: OTHER_OTP_ID },
        },
        {
            name: 'item-other-item-id',
            note: '换条目 id：把这一条的密文当成另一条的来解',
            base: item,
            aad: { ...itemAad, itemId: accountId(201) },
        },
        {
            name: 'item-newer-version',
            note: '换版本号：版本 3 的密文配上版本 4',
            base: item,
            aad: { ...itemAad, version: 4 },
        },
        {
            name: 'item-older-version',
            note: '换版本号：版本 3 的密文配上版本 2',
            base: item,
            aad: { ...itemAad, version: 2 },
        },
        {
            name: 'item-opened-as-recovery-slot',
            note: '换种类：把条目的信封原样当成恢复密钥槽来解（信封里的种类编号仍是 8，期望的是 9）',
            base: item,
            kind: OTP_KIND.recoverySlot,
            aad: recoveryAad,
        },
        {
            name: 'item-relabelled-as-recovery-slot',
            note: '换种类：把信封里的种类编号也改成 9。文件头对上了，但附加认证数据不同，认证不通过',
            base: item,
            kind: OTP_KIND.recoverySlot,
            aad: recoveryAad,
            envelope: withByte(item.envelope, 3, () => OTP_KIND.recoverySlot),
        },
        {
            name: 'item-relabelled-as-transfer',
            note: '换种类：种类编号改成 10，附加认证数据按种类 10 拼（条目 id 不变，版本号留空）',
            base: item,
            kind: OTP_KIND.transfer,
            aad: { ...itemAad, version: null },
            envelope: withByte(item.envelope, 3, () => OTP_KIND.transfer),
        },
        {
            name: 'item-ciphertext-byte-changed',
            note: '改一个字节：密文的第 1 个字节（偏移 28）',
            base: item,
            envelope: flip(item.envelope, 28),
        },
        {
            name: 'item-tag-byte-changed',
            note: '改一个字节：认证标签的最后 1 个字节',
            base: item,
            envelope: flip(item.envelope, -1),
        },
        {
            name: 'item-nonce-byte-changed',
            note: '改一个字节：nonce 的第 1 个字节（偏移 4）',
            base: item,
            envelope: flip(item.envelope, 4),
        },
        {
            name: 'item-bad-magic',
            note: '魔数不对：第 1 个字节从 "S" 改成 "s"',
            base: item,
            envelope: withByte(item.envelope, 0, () => 0x73),
        },
        {
            name: 'item-unknown-format-version',
            note: '信封的格式版本改成 2',
            base: item,
            envelope: withByte(item.envelope, 2, () => 2),
        },
        { name: 'item-truncated', note: '截断：少了最后 1 个字节', base: item, envelope: item.envelope.slice(0, -1) },
        {
            name: 'item-trailing-byte',
            note: '末尾多了 1 个字节',
            base: item,
            envelope: concat(item.envelope, new Uint8Array([0])),
        },
        {
            name: 'item-root-key-used-directly',
            note: '密钥不对：直接用根密钥解（条目密钥是根密钥经 HKDF 派生的）',
            base: item,
            key: ROOT.root,
        },
        {
            name: 'item-rekeyed-item-key',
            note: '密钥不对：用换密钥之后的新条目密钥解旧的信封',
            base: item,
            key: ROOT_NEW.itemKey,
        },
        {
            name: 'recovery-slot-other-otp-id',
            note: '换 otp_id：别的验证码器的恢复密钥槽',
            base: recovery,
            aad: { ...recoveryAad, otpId: OTHER_OTP_ID },
        },
        {
            name: 'recovery-slot-rekeyed-kek',
            note: '密钥不对：用新恢复密钥的 KEK 解旧的槽',
            base: recovery,
            key: RECOVERY_NEW.kek,
        },
        {
            name: 'recovery-slot-relabelled-as-transfer',
            note: '换种类：恢复密钥槽改成种类 10，附加认证数据按种类 10 拼（条目 id 用中转 id）',
            base: recovery,
            kind: OTP_KIND.transfer,
            aad: transferAad,
            envelope: withByte(recovery.envelope, 3, () => OTP_KIND.transfer),
        },
        {
            name: 'recovery-slot-relabelled-as-item',
            note: '换种类：恢复密钥槽改成种类 8，附加认证数据按种类 8 拼（条目 id 用一条账号的，版本号 1）',
            base: recovery,
            kind: OTP_KIND.item,
            aad: { otpId: OTP_ID, itemId: accountId(200), version: 1 },
            envelope: withByte(recovery.envelope, 3, () => OTP_KIND.item),
        },
        {
            name: 'transfer-other-transfer-id',
            note: '换条目 id：配上另一个中转 id',
            base: transferBase,
            aad: { ...transferAad, itemId: OTHER_TRANSFER_ID },
        },
        {
            name: 'transfer-other-otp-id',
            note: '换 otp_id',
            base: transferBase,
            aad: { ...transferAad, otpId: OTHER_OTP_ID },
        },
        {
            name: 'transfer-relabelled-as-recovery-slot',
            note: '换种类：中转的信封改成种类 9，附加认证数据按种类 9 拼（条目 id 是 recovery）',
            base: transferBase,
            kind: OTP_KIND.recoverySlot,
            aad: recoveryAad,
            envelope: withByte(transferBase.envelope, 3, () => OTP_KIND.recoverySlot),
        },
        {
            name: 'transfer-key-with-public-keys-swapped',
            note: '密钥不对：k 的 info 里两把公钥的顺序反了（epk_O ‖ epk_N）',
            base: transferBase,
            key: swappedKey,
        },
        {
            name: 'transfer-key-without-salt',
            note: '密钥不对：算 k 时漏了盐 s（盐为空）',
            base: transferBase,
            key: unsaltedKey,
        },
    ];

    const baseJson = [];
    for (const base of bases) {
        check(
            sameBytes(await openOtp(base.kind, base.key, base.envelope, base.aad), base.plaintext),
            `反例的基准 ${base.name} 自己解不开`,
        );
        baseJson.push({
            name: base.name,
            note: base.note,
            kind: base.kind,
            kind_name: KIND_NAMES[base.kind],
            key_hex: toHex(base.key),
            aad: aadJson(base.aad),
            aad_utf8: otpAadText(base.kind, base.aad),
            plaintext_hex: toHex(base.plaintext),
            envelope_hex: toHex(base.envelope),
        });
    }
    const cases = [];
    for (const input of inputs) {
        const kind = input.kind ?? input.base.kind;
        const key = input.key ?? input.base.key;
        const aad = input.aad ?? input.base.aad;
        const envelope = input.envelope ?? input.base.envelope;
        await mustFail(`信封反例 ${input.name}`, () => openOtp(kind, key, envelope, aad));
        cases.push({
            name: input.name,
            note: input.note,
            base: input.base.name,
            kind,
            kind_name: KIND_NAMES[kind],
            key_hex: toHex(key),
            aad: aadJson(aad),
            aad_utf8: otpAadText(kind, aad),
            envelope_hex: toHex(envelope),
        });
    }
    return { bases: baseJson, cases };
}

// ---------------------------------------------------------------- 反例：记录

async function generateNegativeRecords(): Promise<{ envelope: unknown; cases: unknown[] }> {
    const base = [
        paramsField(T0, 1, 6, 30, HELLO_SEED),
        textField(TAG.issuer, T0, 'Example'),
        textField(TAG.accountName, T0, 'alice'),
    ];
    const [params, issuer, name] = base as [Field, Field, Field];
    const A = RECORD_TYPE.account;
    const G = RECORD_TYPE.group;
    const content = (fields: Field[], type: number = A, version = 1): Bytes => rawContent(version, type, fields);
    const padded = (fields: Field[], type: number = A, version = 1): Bytes => pad(content(fields, type, version));
    const baseContent = content(base);
    const basePadded = pad(baseContent);
    // 账号名 "alice" 是最后一个字段，它的长度字段在 0x80 前面第 7、6 个字节
    const nameLengthAt = baseContent.length - 5 - 2;
    const withNameLength = (length: number): Bytes => {
        const out = copyBytes(basePadded);
        new DataView(out.buffer).setUint16(nameLengthAt, length, false);
        return out;
    };
    // 填充前正好 256 字节：2 + 参数字段（11 + 14）+ 备注字段（11 + 218）
    const exactBlock = content([params, textField(TAG.note, T0, noteOfLength(218))]);
    check(exactBlock.length === 256, '凑整块的记录长度不对');
    // 填充前 4096 字节：比最长的记录多 1 字节
    const tooLargeFields = [
        paramsField(T0, 3, 8, 30, fixedBytes('record/max/seed', 128)),
        textField(TAG.note, T0, noteOfLength(2000)),
    ];
    tooLargeFields.push(field(99, T0, new Uint8Array(4096 - content(tooLargeFields).length - FIELD_HEADER_BYTES)));
    const tooLarge = padded(tooLargeFields);
    check(content(tooLargeFields).length === 4096 && tooLarge.length === 4352, '超长记录的长度不对');
    const withParams = (alg: number, digits: number, period: number, seed: Uint8Array): Bytes =>
        padded([paramsField(T0, alg, digits, period, seed), issuer, name]);
    const withIssuer = (value: Uint8Array): Bytes => padded([params, field(TAG.issuer, T0, value), name]);
    const withField = (tag: number, value: Uint8Array): Bytes => padded([params, field(tag, T0, value)]);

    const inputs: Array<{ name: string; note: string; bytes: Bytes }> = [
        {
            name: 'duplicate-tag',
            note: '标签重复：发行方出现了两次',
            bytes: padded([params, issuer, textField(TAG.issuer, T0, 'Other'), name]),
        },
        {
            name: 'tags-out-of-order',
            note: '乱序：账号名（3）写在发行方（2）前面',
            bytes: padded([params, name, issuer]),
        },
        {
            name: 'padding-marker-missing',
            note: '填充不对：字段之后直接是 0x00，没有 0x80（0x00 也不是合法的标签）',
            bytes: concat(baseContent, new Uint8Array(256 - baseContent.length)),
        },
        {
            name: 'padding-nonzero-after-marker',
            note: '填充不对：0x80 之后最后一个字节是 0x01',
            bytes: withByte(basePadded, -1, () => 1),
        },
        {
            name: 'padding-wrong-marker',
            note: '填充不对：第一个填充字节是 0x81 而不是 0x80',
            bytes: withByte(basePadded, baseContent.length, () => 0x81),
        },
        {
            name: 'padding-length-not-multiple-of-256',
            note: '填充不对：补到 300 字节，不是 256 的整数倍',
            bytes: concat(baseContent, new Uint8Array([0x80]), new Uint8Array(300 - baseContent.length - 1)),
        },
        {
            name: 'padding-longer-than-one-block',
            note: '多补了一块：0x80 之后多补了一整块 0x00（512 字节）。填充只能是 1 到 256 字节',
            bytes: concat(basePadded, new Uint8Array(256)),
        },
        {
            name: 'padding-absent-at-exact-block',
            note: '填充不对：字段正好结束在 256 字节处，没有补那一整块（应当是 512 字节）',
            bytes: exactBlock,
        },
        {
            name: 'length-past-end',
            note: '长度不对：账号名的长度写成 4000，超出了整条记录',
            bytes: withNameLength(4000),
        },
        {
            name: 'length-too-short',
            note: '长度不对：账号名 "alice" 的长度写成 4。多出来的 "e"（0x65）被当成下一个字段的标签，它后面的 0x80、0x00… 被当成修改时间和长度，再往后是标签 0',
            bytes: withNameLength(4),
        },
        {
            name: 'length-swallows-marker',
            note: '长度不对：账号名的长度写成 6，把 0x80 也算进了值里（值不是合法的 UTF-8），后面紧跟的是 0x00',
            bytes: withNameLength(6),
        },
        { name: 'account-without-params', note: '缺必须的字段：账号没有参数', bytes: padded([issuer, name]) },
        {
            name: 'group-without-name',
            note: '缺必须的字段：分组没有分组名',
            bytes: padded([textField(TAG.sortKey, T0, 'a1')], G),
        },
        { name: 'record-type-4', note: '未知的记录类型 4', bytes: padded(base, 4) },
        { name: 'record-type-0', note: '未知的记录类型 0', bytes: padded(base, 0) },
        { name: 'format-version-2', note: '记录的格式版本是 2（不认识）', bytes: padded(base, A, 2) },
        { name: 'format-version-0', note: '记录的格式版本是 0', bytes: padded(base, A, 0) },
        { name: 'tag-0', note: '标签 0', bytes: padded([field(0, T0, utf8('x')), params, issuer, name]) },
        {
            name: 'tag-128',
            note: '标签 128：这个字节就是 0x80，解析时被当成填充的开头，后面跟着非 0 的字节',
            bytes: padded([...base, field(128, T0, utf8('x'))]),
        },
        { name: 'tag-255', note: '标签 255', bytes: padded([...base, field(255, T0, utf8('x'))]) },
        { name: 'record-too-large', note: '记录超过 4096 字节：填充前 4096 字节，补齐后 4352 字节', bytes: tooLarge },
        { name: 'empty-record', note: '空的明文（0 字节）', bytes: new Uint8Array(0) },
        { name: 'params-digits-5', note: '字段超出范围：位数 5', bytes: withParams(1, 5, 30, HELLO_SEED) },
        { name: 'params-digits-9', note: '字段超出范围：位数 9', bytes: withParams(1, 9, 30, HELLO_SEED) },
        { name: 'params-period-0', note: '字段超出范围：周期 0', bytes: withParams(1, 6, 0, HELLO_SEED) },
        { name: 'params-period-3601', note: '字段超出范围：周期 3601 秒', bytes: withParams(1, 6, 3601, HELLO_SEED) },
        { name: 'params-algorithm-0', note: '字段超出范围：算法 0', bytes: withParams(0, 6, 30, HELLO_SEED) },
        { name: 'params-algorithm-4', note: '字段超出范围：算法 4', bytes: withParams(4, 6, 30, HELLO_SEED) },
        {
            name: 'params-empty-seed',
            note: '字段超出范围：种子是空的（参数只有 4 字节）',
            bytes: withParams(1, 6, 30, new Uint8Array(0)),
        },
        {
            name: 'params-seed-129-bytes',
            note: '字段超出范围：种子 129 字节',
            bytes: withParams(1, 6, 30, fixedBytes('negative/seed-129', 129)),
        },
        {
            name: 'params-too-short',
            note: '字段超出范围：参数只有 3 字节，连周期都不完整',
            bytes: padded([field(TAG.params, T0, fromHex('010600')), issuer, name]),
        },
        { name: 'issuer-256-bytes', note: '字段超出范围：发行方 256 字节', bytes: withIssuer(utf8('I'.repeat(256))) },
        {
            name: 'account-name-256-bytes',
            note: '字段超出范围：账号名 256 字节（85 个三字节的汉字加 1 个字母，只有 86 个字符，按字节算超了）',
            bytes: padded([params, issuer, textField(TAG.accountName, T0, `${'名'.repeat(85)}x`)]),
        },
        {
            name: 'note-2001-bytes',
            note: '字段超出范围：备注 2001 字节',
            bytes: withField(TAG.note, utf8(noteOfLength(2001))),
        },
        {
            name: 'group-name-empty',
            note: '字段超出范围：分组名是空串（分组名至少 1 字节）',
            bytes: padded([textField(TAG.groupName, T0, '')], G),
        },
        {
            name: 'group-name-256-bytes',
            note: '字段超出范围：分组名 256 字节',
            bytes: padded([textField(TAG.groupName, T0, 'G'.repeat(256))], G),
        },
        {
            name: 'group-id-not-uuid',
            note: '所属分组不是 UUID：写成了分组名 "work"',
            bytes: withField(TAG.groupId, utf8('work')),
        },
        {
            name: 'group-id-uppercase',
            note: '所属分组是大写的 UUID',
            bytes: withField(TAG.groupId, utf8(GROUP_WORK.toUpperCase())),
        },
        {
            name: 'sort-key-empty',
            note: '排序键是空串（至少 1 个字符；没有排序键时不写这个字段）',
            bytes: withField(TAG.sortKey, new Uint8Array(0)),
        },
        {
            name: 'sort-key-65-chars',
            note: '排序键 65 个字符',
            bytes: withField(TAG.sortKey, utf8(`${LONGEST_SORT_KEY}0`)),
        },
        {
            name: 'sort-key-punctuation',
            note: '排序键含 0-9A-Za-z 以外的字符："a-1"',
            bytes: withField(TAG.sortKey, utf8('a-1')),
        },
        {
            name: 'sort-key-non-ascii',
            note: '排序键含非 ASCII 的字符："aé"',
            bytes: withField(TAG.sortKey, utf8('aé')),
        },
        { name: 'icon-256-bytes', note: '图标 256 字节', bytes: withField(TAG.icon, utf8(`pack:${'n'.repeat(251)}`)) },
        { name: 'pinned-2', note: '字段超出范围：置顶是 2', bytes: withField(TAG.pinned, new Uint8Array([2])) },
        {
            name: 'rebind-2',
            note: '字段超出范围：建议重新绑定（标签 11）是 2',
            bytes: withField(TAG.rebind, new Uint8Array([2])),
        },
        {
            name: 'rebind-two-bytes',
            note: '长度不对：建议重新绑定有 2 个字节',
            bytes: withField(TAG.rebind, new Uint8Array([0, 1])),
        },
        {
            name: 'rebind-empty',
            note: '长度不对：建议重新绑定是空的（0 字节）',
            bytes: withField(TAG.rebind, new Uint8Array(0)),
        },
        {
            name: 'pinned-two-bytes',
            note: '长度不对：置顶有 2 个字节',
            bytes: withField(TAG.pinned, new Uint8Array([0, 1])),
        },
        {
            name: 'deleted-at-7-bytes',
            note: '长度不对：删除时间只有 7 个字节',
            bytes: withField(TAG.deletedAt, new Uint8Array(7)),
        },
        { name: 'issuer-invalid-utf8', note: 'UTF-8 不合法：发行方是单独的 0xff', bytes: withIssuer(fromHex('ff')) },
        {
            name: 'issuer-overlong-utf8',
            note: 'UTF-8 不合法：过长编码的 "/"（0xc0 0xaf）',
            bytes: withIssuer(fromHex('c0af')),
        },
        {
            name: 'note-surrogate-utf8',
            note: 'UTF-8 不合法：备注里有编码成 UTF-8 的代理项 U+D800（0xed 0xa0 0x80）',
            bytes: withField(TAG.note, fromHex('41eda080')),
        },
        {
            name: 'group-with-params',
            note: '记录类型和字段对不上：分组带了参数',
            bytes: padded([params, textField(TAG.groupName, T0, '工作')], G),
        },
        {
            name: 'group-with-issuer',
            note: '记录类型和字段对不上：分组带了发行方',
            bytes: padded([issuer, textField(TAG.groupName, T0, '工作')], G),
        },
        {
            name: 'group-with-rebind',
            note: '记录类型和字段对不上：分组带了建议重新绑定（标签 11 只用于账号）',
            bytes: padded([textField(TAG.groupName, T0, '工作'), field(TAG.rebind, T0, new Uint8Array([1]))], G),
        },
        {
            name: 'account-with-group-name',
            note: '记录类型和字段对不上：账号带了分组名',
            bytes: padded([params, issuer, textField(TAG.groupName, T0, '工作')]),
        },
        {
            name: 'account-with-retention',
            note: '记录类型和字段对不上：账号带了保留天数（标签 12 只用于设置记录）',
            bytes: padded([params, issuer, field(TAG.retentionDays, T0, uint16(90))]),
        },
        {
            name: 'group-with-retention',
            note: '记录类型和字段对不上：分组带了保留天数',
            bytes: padded([textField(TAG.groupName, T0, '工作'), field(TAG.retentionDays, T0, uint16(90))], G),
        },
        {
            name: 'settings-with-deleted-at',
            note: '记录类型和字段对不上：设置记录带了删除时间（设置记录不会被删除）',
            bytes: padded([deletedField(T0, T0)], RECORD_TYPE.settings),
        },
        {
            name: 'settings-with-issuer',
            note: '记录类型和字段对不上：设置记录带了发行方',
            bytes: padded([issuer], RECORD_TYPE.settings),
        },
        {
            name: 'retention-29',
            note: '字段超出范围：保留天数 29（最少 30）',
            bytes: padded([field(TAG.retentionDays, T0, uint16(29))], RECORD_TYPE.settings),
        },
        {
            name: 'retention-3651',
            note: '字段超出范围：保留天数 3651（最多 3650）',
            bytes: padded([field(TAG.retentionDays, T0, uint16(3651))], RECORD_TYPE.settings),
        },
        {
            name: 'retention-one-byte',
            note: '字段超出范围：保留天数只有 1 字节（应当是 2 字节大端）',
            bytes: padded([field(TAG.retentionDays, T0, new Uint8Array([90]))], RECORD_TYPE.settings),
        },
    ];
    // 每条都用同一把条目密钥、同一组附加认证数据加密，只有 nonce 不同
    const aad = { otpId: OTP_ID, itemId: accountId(300), version: 1 };
    const cases = [];
    for (const input of inputs) {
        await mustFail(`记录反例 ${input.name}`, () => parseRecord(input.bytes));
        const nonce = fixedNonce(`negative/record/${input.name}`);
        const { envelope } = await makeEnvelope(
            `记录反例 ${input.name}`,
            OTP_KIND.item,
            ROOT.itemKey,
            nonce,
            input.bytes,
            aad,
        );
        cases.push({
            name: input.name,
            note: input.note,
            record_bytes: input.bytes.length,
            record_hex: toHex(input.bytes),
            nonce_hex: toHex(nonce),
            envelope_hex: toHex(envelope),
        });
    }
    return {
        envelope: {
            note: '下面每一条的 envelope_hex 都是用这里的密钥和附加认证数据、各自的 nonce_hex 加密 record_hex 得到的信封',
            kind: OTP_KIND.item,
            kind_name: KIND_NAMES[OTP_KIND.item],
            key_hex: toHex(ROOT.itemKey),
            aad: aadJson(aad),
            aad_utf8: otpAadText(OTP_KIND.item, aad),
        },
        cases,
    };
}

/** 合并时必须报错（或者根本走不到合并）的两份记录。 */
async function generateNegativeMerge(): Promise<unknown[]> {
    const itemId = accountId(400);
    const accountRecord = account([paramsField(T0, 1, 6, 30, HELLO_SEED), textField(TAG.issuer, T0, 'Example')]);
    const accountBytes = encodeChecked('合并反例的账号', accountRecord);
    const groupBytes = encodeChecked('合并反例的分组', group([textField(TAG.groupName, T0 + HOUR, '工作')]));
    const version2Bytes = pad(rawContent(2, RECORD_TYPE.account, accountRecord.fields));
    await mustFail('合并账号和分组', () => mergeRecords(parseRecord(accountBytes), parseRecord(groupBytes)));
    await mustFail('解析格式版本 2 的记录', () => parseRecord(version2Bytes));
    // 格式版本 2 的记录解析不了，合并函数也不该接受：直接拿解析结构造一份来试
    await mustFail('合并格式版本不同的记录', () => mergeRecords(accountRecord, { ...accountRecord, version: 2 }));
    const side = async (label: string, bytes: Bytes, version: number): Promise<unknown> => ({
        version,
        record_hex: toHex(bytes),
        envelope: (
            await makeEnvelope(
                `合并反例 ${label}`,
                OTP_KIND.item,
                ROOT.itemKey,
                fixedNonce(`negative/merge/${label}`),
                bytes,
                {
                    otpId: OTP_ID,
                    itemId,
                    version,
                },
            )
        ).json,
    });
    return [
        {
            name: 'record-type-mismatch',
            note: '同一个条目 id，local 是账号、remote 是分组：两份的记录类型不同，合并必须报错',
            local: await side('type/local', accountBytes, 4),
            remote: await side('type/remote', groupBytes, 5),
        },
        {
            name: 'remote-format-version-2',
            note: 'remote 是格式版本 2 的记录（新版本 App 写的）：解析不了，也就不能合并。按第 9.5 节，旧版本 App 保留密文、只读、提示升级，推送冲突时也不覆盖',
            local: await side('version/local', accountBytes, 4),
            remote: await side('version/remote', version2Bytes, 5),
        },
    ];
}

// ---------------------------------------------------------------- 反例：恢复密钥

async function generateNegativeRecoveryKeys(): Promise<unknown[]> {
    const display = RECOVERY.display;
    const compact = display.replaceAll('-', '');
    const group = (text: string): string => text.match(/.{1,5}/g)!.join('-');
    const replaceAt = (text: string, index: number, symbol: string): string =>
        text.slice(0, index) + symbol + text.slice(index + 1);
    const next = (symbol: string, step: number): string => CROCKFORD[(CROCKFORD.indexOf(symbol) + step) % 32]!;
    const vaultStyle = await formatRecoveryKey(RECOVERY.key);
    check(vaultStyle !== display, '两种校验和碰巧相同，换一把恢复密钥');
    const inputs = [
        {
            name: 'vault-recovery-key',
            note: '同一个 32 字节按第 4.1 节（私密笔记本）算校验和的写法：校验和对不上，必须拒绝。它按第 4.1 节是合法的，App 据此提示「这是私密笔记本的恢复密钥」',
            input: vaultStyle,
        },
        {
            name: 'one-character-changed',
            note: '第 8 个字符换成了字符表里的下一个：两种算法的校验和都对不上',
            input: group(replaceAt(compact, 7, next(compact[7]!, 1))),
        },
        {
            name: 'padding-bit-set',
            note: '最后一个字符的最低位置 1：填充位不为 0',
            input: group(replaceAt(compact, 54, next(compact[54]!, 1))),
        },
        { name: 'too-short', note: '少了最后一个字符（54 个）', input: group(compact.slice(0, 54)) },
    ];
    const vectors = [];
    for (const input of inputs) {
        await mustFail(`恢复密钥反例 ${input.name}`, () => parseOtpRecoveryKey(input.input));
        vectors.push({ ...input, valid_as_vault_recovery_key: await validAsVaultRecoveryKey(input.input) });
    }
    check(vectors[0]!.valid_as_vault_recovery_key, '私密笔记本的写法按第 4.1 节应当是合法的');
    check(
        vectors.slice(1).every((v) => !v.valid_as_vault_recovery_key),
        '其余反例按第 4.1 节也应当不合法',
    );
    return vectors;
}

// ---------------------------------------------------------------- 反例：X25519 小阶点、二维码

/** 小阶点：和任何私钥做 X25519 结果都是全零。 */
const LOW_ORDER_POINTS: Array<{ name: string; note: string; hex: string }> = [
    { name: 'zero', note: 'u = 0（全零的公钥）', hex: '00'.repeat(32) },
    { name: 'one', note: 'u = 1', hex: `01${'00'.repeat(31)}` },
    {
        name: 'order-8-a',
        note: '阶为 8 的点之一',
        hex: 'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800',
    },
    {
        name: 'order-8-b',
        note: '阶为 8 的点之二',
        hex: '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157',
    },
    { name: 'p-minus-1', note: 'u = p − 1', hex: `ec${'ff'.repeat(30)}7f` },
    { name: 'p', note: 'u = p（非规范的写法，等于 0）', hex: `ed${'ff'.repeat(30)}7f` },
    { name: 'p-plus-1', note: 'u = p + 1（非规范的写法，等于 1）', hex: `ee${'ff'.repeat(30)}7f` },
    {
        name: 'zero-high-bit-set',
        note: 'u = 0 但最高位置 1：解码时最高位被忽略（RFC 7748 第 5 节），仍是 0',
        hex: `${'00'.repeat(31)}80`,
    },
];

async function generateLowOrder(transfer: TransferResult): Promise<unknown[]> {
    const vectors = [];
    const zero = '00'.repeat(32);
    for (const point of LOW_ORDER_POINTS) {
        const u = fromHex(point.hex);
        check(
            toHex(x25519Ladder(ESK_O, u)) === zero && toHex(x25519Ladder(ESK_N, u)) === zero,
            `${point.name} 的共享值不是全零`,
        );
        await mustFail(`低阶点 ${point.name}`, () => x25519(ESK_O, u));
        vectors.push({
            name: `old-phone-${point.name}`,
            note: `第 2 步，旧手机：二维码里的 epk_N 是${point.note}。共享值全零，必须中止，不能加密根密钥`,
            side: 'old_phone',
            private_key_hex: toHex(ESK_O),
            public_key_hex: point.hex,
            shared_hex: zero,
            qr_string: transferQr(INSTANCE_ID, TRANSFER_ID, u, TRANSFER_S),
            transfer_content_hex: null,
        });
    }
    for (const point of LOW_ORDER_POINTS.filter((p) => p.name === 'zero' || p.name === 'order-8-a')) {
        const u = fromHex(point.hex);
        await mustFail(`低阶点 ${point.name}（新手机）`, () => x25519(ESK_N, u));
        vectors.push({
            name: `new-phone-${point.name}`,
            note: `第 3 步，新手机：中转内容开头的 epk_O 被换成了${point.note}（后面是原来的信封）。共享值全零，必须中止`,
            side: 'new_phone',
            private_key_hex: toHex(ESK_N),
            public_key_hex: point.hex,
            shared_hex: zero,
            qr_string: null,
            transfer_content_hex: toHex(concat(u, transfer.content.subarray(32))),
        });
    }
    return vectors;
}

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

async function generateNegativeQr(transfer: TransferResult): Promise<unknown[]> {
    const qr = transfer.json.qr_string as string;
    const parts = qr.split(':');
    const payload = parts[4]!;
    const replacePart = (index: number, value: string): string =>
        parts.map((p, i) => (i === index ? value : p)).join(':');
    // 64 字节 = 85 个字符 + 第 86 个字符的高 2 位；第 86 个字符的低 4 位是填充
    const last = BASE64URL_ALPHABET.indexOf(payload[85]!);
    const paddingSet = `${payload.slice(0, 85)}${BASE64URL_ALPHABET[(last & 0b110000) | 0b0001]}`;
    const inputs = [
        { name: 'wrong-prefix', note: '前缀不对', qr_string: replacePart(0, 'securenote-otp-transfr') },
        {
            name: 'uppercase-prefix',
            note: '前缀是大写的（区分大小写）',
            qr_string: replacePart(0, QR_PREFIX.toUpperCase()),
        },
        { name: 'unknown-version', note: '版本是 2（不认识）', qr_string: replacePart(1, '2') },
        { name: 'version-leading-zero', note: '版本写成 "01"（必须逐字节相同）', qr_string: replacePart(1, '01') },
        {
            name: 'instance-id-uppercase',
            note: 'instance_id 是大写的 UUID',
            qr_string: replacePart(2, INSTANCE_ID.toUpperCase()),
        },
        { name: 'transfer-id-not-uuid', note: '中转 id 不是 UUID', qr_string: replacePart(3, 'transfer-1') },
        { name: 'empty-transfer-id', note: '中转 id 是空串', qr_string: replacePart(3, '') },
        {
            name: 'payload-85-chars',
            note: 'base64url 少了一个字符（85 个）',
            qr_string: replacePart(4, payload.slice(0, 85)),
        },
        { name: 'payload-87-chars', note: 'base64url 多了一个字符（87 个）', qr_string: replacePart(4, `${payload}A`) },
        { name: 'payload-with-padding', note: 'base64url 带了 "=" 填充', qr_string: replacePart(4, `${payload}==`) },
        {
            name: 'payload-standard-base64',
            note: '用了标准 Base64 的 "+"（base64url 里没有它）',
            qr_string: replacePart(4, `+${payload.slice(1)}`),
        },
        {
            name: 'payload-nonzero-padding-bits',
            note: '最后一个字符的填充位（低 4 位）不为 0：宽松的解码器解出的 64 字节和原来一样，但解码后再编码和原文不同，必须拒绝',
            qr_string: replacePart(4, paddingSet),
        },
        {
            name: 'missing-part',
            note: '少了中转 id 一段（只有 4 段）',
            qr_string: [parts[0], parts[1], parts[2], parts[4]].join(':'),
        },
        { name: 'extra-part', note: '多了一段（6 段）', qr_string: `${qr}:extra` },
    ];
    check(
        sameBytes(new Uint8Array(Buffer.from(paddingSet, 'base64url')), concat(EPK_N, TRANSFER_S)),
        '填充位不为 0 的写法应当解出同样的字节',
    );
    for (const input of inputs) await mustFail(`二维码反例 ${input.name}`, () => parseTransferQr(input.qr_string));
    return inputs;
}

// ---------------------------------------------------------------- 反例：签名

/** Ed25519 的 8 个小阶点（规范编码）。 */
const SMALL_ORDER_ED25519: Array<{ name: string; note: string; hex: string }> = [
    { name: 'identity', note: '单位元（阶 1）', hex: `01${'00'.repeat(31)}` },
    { name: 'order-2', note: '阶 2（y = −1）', hex: `ec${'ff'.repeat(30)}7f` },
    { name: 'order-4-a', note: '阶 4（y = 0，x 为偶）', hex: '00'.repeat(32) },
    { name: 'order-4-b', note: '阶 4（y = 0，x 为奇）', hex: `${'00'.repeat(31)}80` },
    { name: 'order-8-a', note: '阶 8', hex: 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a' },
    { name: 'order-8-b', note: '阶 8', hex: 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa' },
    { name: 'order-8-c', note: '阶 8', hex: '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05' },
    { name: 'order-8-d', note: '阶 8', hex: '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85' },
];

async function generateNegativeSignatures(
    signatures: Array<Record<string, unknown>>,
    rekey: RekeyResult,
): Promise<{ signatures: unknown[]; smallOrderKeys: unknown[]; messages: unknown[] }> {
    const find = (name: string): Record<string, unknown> => signatures.find((s) => s.name === name)!;
    const unlock = find('unlock/root');
    const enableRoot = find('enable/root');
    const unlockSig = fromHex(unlock.signature_hex as string);
    const challenge = unlock.challenge as string;
    const rootPublic = toHex(ROOT.signPublic);

    // S + L：数学上满足验证等式（L·B 是单位元），不检查 S < L 的实现会接受
    const s = littleEndianToBig(unlockSig.subarray(32));
    const sPlusL = concat(unlockSig.subarray(0, 32), bigToLittleEndian(s + ED25519_L));
    // 小阶公钥：A 取单位元时 [k]A 是单位元，取 R = [S]B 的签名对任何消息都满足等式
    const forgedS = bigToLittleEndian(littleEndianToBig(fixedBytes('forged/s', 32)) % ED25519_L);
    const forged = concat(copyBytes(sodium.crypto_scalarmult_ed25519_base_noclamp(forgedS)), forgedS);
    const enableOtherSlot = [ROOT.signPublic, RECOVERY.signPublic, rekey.newSlot];
    // 换掉 rekey 里一条条目的信封：marked-rebind 那一条换成它换密钥之前的信封（版本号仍写换密钥之后的）
    const rekeyOldRoot = find('rekey/old_root');
    const markedId = accountId(11);
    const tamperedEntries = rekey.entries.map((e) =>
        e.itemId === markedId ? { ...e, envelope: rekey.beforeEnvelopes.get(markedId)! } : e,
    );
    const tamperedDigest = itemListDigest(tamperedEntries).digest;
    check(!sameBytes(tamperedDigest, rekey.itemListDigest), '换了条目信封后摘要应当变化');
    const rekeyTampered = concat(ROOT_NEW.signPublic, RECOVERY_NEW.signPublic, rekey.newSlot, tamperedDigest);

    const inputs = [
        {
            name: 'unlock-signature-for-disable',
            note: '解锁的签名拿去当停用的签名（挑战相同，用途不同）',
            based_on: 'unlock/root',
            public_key_hex: rootPublic,
            message_utf8: signMessage('disable', OTP_ID, challenge, null),
            signature_hex: toHex(unlockSig),
        },
        {
            name: 'unlock-signature-other-otp-id',
            note: '解锁的签名配上别的 otp_id',
            based_on: 'unlock/root',
            public_key_hex: rootPublic,
            message_utf8: signMessage('unlock', OTHER_OTP_ID, challenge, null),
            signature_hex: toHex(unlockSig),
        },
        {
            name: 'unlock-signature-other-challenge',
            note: '解锁的签名配上另一个挑战',
            based_on: 'unlock/root',
            public_key_hex: rootPublic,
            message_utf8: signMessage('unlock', OTP_ID, challengeFor('unlock/next'), null),
            signature_hex: toHex(unlockSig),
        },
        {
            name: 'enable-signature-other-slot',
            note: '启用时根签名的那一份，内容里的恢复密钥槽被换成了另一个（服务端或中间人换了槽）',
            based_on: 'enable/root',
            public_key_hex: rootPublic,
            message_utf8: signMessage('enable', OTP_ID, enableRoot.challenge as string, concat(...enableOtherSlot)),
            signature_hex: enableRoot.signature_hex as string,
        },
        {
            name: 'rekey-item-envelope-replaced',
            note: '换密钥时旧根签名的那一份，请求里 marked-rebind 那一条的信封被换成了它换密钥之前的信封（id 和版本号不变）：条目清单的摘要变了，签名验不过',
            based_on: 'rekey/old_root',
            public_key_hex: toHex(ROOT.signPublic),
            message_utf8: signMessage('rekey', OTP_ID, rekeyOldRoot.challenge as string, rekeyTampered),
            signature_hex: rekeyOldRoot.signature_hex as string,
        },
        {
            name: 'root-signature-with-recovery-key',
            note: '启用时根签名的那一份，用恢复签名的公钥验证',
            based_on: 'enable/root',
            public_key_hex: toHex(RECOVERY.signPublic),
            message_utf8: enableRoot.message_utf8 as string,
            signature_hex: enableRoot.signature_hex as string,
        },
        {
            name: 'signature-bit-flipped',
            note: '签名的第 1 个字节改了 1 位',
            based_on: 'unlock/root',
            public_key_hex: rootPublic,
            message_utf8: unlock.message_utf8 as string,
            signature_hex: toHex(flip(unlockSig, 0)),
        },
        {
            name: 's-plus-l',
            note: '把解锁签名的 S 换成 S + L：验证等式照样成立，但 S ≥ L，必须拒绝（RFC 8032 第 5.1.7 节）',
            based_on: 'unlock/root',
            public_key_hex: rootPublic,
            message_utf8: unlock.message_utf8 as string,
            signature_hex: toHex(sPlusL),
        },
        {
            name: 'small-order-public-key',
            note: '公钥是单位元（小阶点），签名取 R = [S]B：不检查小阶公钥的实现会接受任何消息的这种签名，必须拒绝',
            based_on: null,
            public_key_hex: SMALL_ORDER_ED25519[0]!.hex,
            message_utf8: unlock.message_utf8 as string,
            signature_hex: toHex(forged),
        },
    ];
    for (const input of inputs) {
        check(
            !sodium.crypto_sign_verify_detached(
                fromHex(input.signature_hex),
                utf8(input.message_utf8),
                fromHex(input.public_key_hex),
            ),
            `签名反例 ${input.name} 本应验证失败`,
        );
    }
    for (const point of SMALL_ORDER_ED25519) {
        check(!sodium.crypto_core_ed25519_is_valid_point(fromHex(point.hex)), `${point.name} 本应不是合法的公钥`);
    }
    const smallOrderKeys = SMALL_ORDER_ED25519.map((p) => ({
        name: p.name,
        note: `${p.note}：启用和换密钥时上传这样的签名公钥，服务端必须拒绝`,
        public_key_hex: p.hex,
    }));

    const someContent = toHex(ROOT.signPublic);
    const messages = [
        {
            name: 'challenge-with-separator',
            note: '挑战里有 |',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge: 'abc|def',
            content_hex: null,
        },
        {
            name: 'challenge-non-ascii',
            note: '挑战里有非 ASCII 的字符',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge: '挑战abc',
            content_hex: null,
        },
        {
            name: 'challenge-with-space',
            note: '挑战里有空格（0x20 不在 0x21 到 0x7E 里）',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge: 'abc def',
            content_hex: null,
        },
        {
            name: 'challenge-empty',
            note: '挑战是空串',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge: '',
            content_hex: null,
        },
        {
            name: 'challenge-257-chars',
            note: '挑战 257 个字符',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge: `${LONGEST_CHALLENGE}A`,
            content_hex: null,
        },
        {
            name: 'unknown-purpose',
            note: '旧的用途名 rotate-recovery 已经不存在（改成了 rekey）',
            purpose: 'rotate-recovery',
            otp_id: OTP_ID,
            challenge,
            content_hex: null,
        },
        {
            name: 'otp-id-uppercase',
            note: 'otp_id 是大写的 UUID',
            purpose: 'unlock',
            otp_id: OTP_ID.toUpperCase(),
            challenge,
            content_hex: null,
        },
        {
            name: 'unlock-with-content',
            note: 'unlock 不带内容，却给了内容',
            purpose: 'unlock',
            otp_id: OTP_ID,
            challenge,
            content_hex: someContent,
        },
        {
            name: 'enable-without-content',
            note: 'enable 必须带内容，却没给',
            purpose: 'enable',
            otp_id: OTP_ID,
            challenge,
            content_hex: null,
        },
    ];
    for (const m of messages) {
        await mustFail(`签名消息反例 ${m.name}`, () =>
            signMessage(m.purpose, m.otp_id, m.challenge, m.content_hex === null ? null : fromHex(m.content_hex)),
        );
    }
    return { signatures: inputs, smallOrderKeys, messages };
}

// ---------------------------------------------------------------- 写出

const records = await generateRecords();
const merge = await generateMerge();
const mergeThreeWay = await generateMergeThreeWay();
const rekey = await generateRekey();
const signatures = generateSignatures(rekey);
const transfer = await generateTransfer();
const totpVectors = await generateTotp();
const aad = await generateAad();
const recoveryInputs = await generateRecoveryInputs();
const negativeEnvelopes = await generateNegativeEnvelopes(transfer, rekey);
const negativeRecords = await generateNegativeRecords();
const negativeMerge = await generateNegativeMerge();
const negativeRecoveryKeys = await generateNegativeRecoveryKeys();
const lowOrder = await generateLowOrder(transfer);
const negativeQr = await generateNegativeQr(transfer);
const negativeSignatures = await generateNegativeSignatures(signatures, rekey);

writeJson('otp.json', {
    description:
        '验证码器的测试向量：派生、恢复密钥的写法、条目的记录（编码、填充、信封）、合并（含三方）、换密钥和恢复密钥槽、签名、换手机、TOTP，以及反例。规范见 docs/06-crypto-spec.md 第 9 节（覆盖范围见第 9.11 节）。TypeScript 的核对在 packages/crypto/test/otp-vectors.test.ts；App 的测试经 FFI 调 OTPWard 读同一份文件。',
    provenance:
        '由 packages/crypto/scripts/generate-otp-vectors.ts 生成：XChaCha20-Poly1305、Ed25519、X25519 用 libsodium-wrappers-sumo，HKDF、HMAC 用 WebCrypto，记录的编解码、合并规则、附加认证数据、恢复密钥的校验和、签名消息、二维码和 TOTP 写在脚本里。packages/crypto/test/otp-vectors.test.ts 用 Node 自带的 OpenSSL（外加手写的 HChaCha20）和另写的一份记录编解码、合并规则逐条重新算一遍核对，不引用生成脚本、libsodium 和 packages/crypto/src。totp.rfc6238_appendix_b 在生成时与 RFC 6238 附录 B 的表逐个比对过。密钥、nonce、种子都由固定标签的 SHA-256 得出，只是测试数据。',
    conventions: {
        encoding:
            '*_hex 是小写十六进制；*_base64url 是同一段字节的无填充 Base64URL；*_utf8 是字符串本身，按 UTF-8 编码就是对应的字节。modified_at 是 Unix 毫秒，unix_time 是 Unix 秒',
        ids: '所有 id（otp_id、条目 id、中转 id、instance_id、分组 id）都是小写、带短横线的 36 个字符的 UUID；种类 9 的条目 id 是固定的 recovery',
        envelope:
            '信封对象（envelope）：用 key_hex、nonce_hex 和附加认证数据加密，得到 envelope_hex。aad 是附加认证数据的各字段（version 为 null 表示留空），aad_utf8 是按 format.aad_template 拼出的字符串：实现应当自己从字段拼出来再比较。用 key_hex 和 aad 解开 envelope_hex 应当得到明文：records、merge、rekey.items 里是同一层的 record_hex，恢复密钥槽和 transfer 里是根密钥。envelope_base64url 只在恢复密钥槽和 transfer 里给',
        derivation:
            'derivation：item_key_hex = HKDF(root_key_hex, hkdf_info.otp_item)，sign_seed_hex = HKDF(root_key_hex, hkdf_info.otp_sign)；kek_hex = HKDF(recovery_key_hex, hkdf_info.otp_recovery_kek)，恢复的 sign_seed_hex = HKDF(recovery_key_hex, hkdf_info.otp_recovery_sign)。sign_public_key_hex 是种子按 RFC 8032 第 5.1.5 节生成的 Ed25519 公钥。display 是恢复密钥的显示写法：编码和第 4.1 节相同，校验和 checksum_hex = SHA-256(format.recovery_checksum_prefix 的 UTF-8 ‖ 32 字节) 的前 2 字节',
        recovery_key_inputs:
            'recovery_key_inputs：按第 4.1 节的放宽规则解析 input，应当得到 key_hex。negative.recovery_keys：解析必须失败；valid_as_vault_recovery_key 为 true 表示它按第 4.1 节（私密笔记本的校验和）是合法的，App 据此提示「这是私密笔记本的恢复密钥」',
        records:
            'records：fields（按标签升序）编码成 record_hex（含填充），再加密成 envelope（种类 8）。content_bytes 是填充之前的长度（格式版本、记录类型和全部字段），padding_bytes 是 0x80 加若干个 0x00 的长度（1 到 256）。反过来，解析 record_hex 应当得到同样的 fields，重新编码应当得到同样的字节。deleted 是按第 9.6 节由记录推出的「算不算删除」；needs_rebind 是按第 9.5 节推出的「需要重新绑定」（标签 11 是 1，而且修改时间比标签 1 的新；分组没有标签 11，总是 false）',
        fields: '字段对象：tag、modified_at、value_hex 是编码进记录的内容。name、value_utf8、value_int、params 只是方便阅读的解读：文本字段给 value_utf8，置顶、删除时间、建议重新绑定给 value_int，参数给 params，三者只出现一个；不认识的标签 name 是 unknown，只有 value_hex',
        merge: 'merge：local、remote 是同一条目的两份记录，按第 9.6 节逐字段取新，得到 merged（合并不改写任何字段，删除时间也不回写）。merge(local, remote) 和 merge(remote, local) 都应当等于 merged.record_hex。deleted 是各自推出的「算不算删除」。merged.prompt_kept_after_delete 是第 9.6 节的提示条件：local 或 remote 算删除，而 merged 的删除时间不为 0 却不算删除（别处主动恢复、删除时间写回 0 的不提示）。version 是信封的附加认证数据里的版本号：local 是想推送的版本，remote 是服务端的版本，merged 是合并后重新加密要用的「remote 的版本加 1」。local、remote 各带一个信封；合并结果正式加密时用随机 nonce，向量里只给记录',
        merge_three_way:
            'merge_three_way：三份副本（inputs 的 a、b、c）按六种顺序做 (x ⊔ y) ⊔ z，结果都应当等于 merged.record_hex',
        rekey: 'rekey：before 是启用时的密钥和恢复密钥槽（恢复 KEK 加密根密钥，种类 9，条目 id 固定是 recovery，版本号留空），after 是换密钥之后的。items 的每一条有 before、after 两份（各自的记录、信封、推出来的 deleted 和 needs_rebind）：reencrypted 的记录不变，marked-rebind 换密钥时多写了标签 11 = 1，deleted 在「最近删除」里、字段完全不变。item_list 是 after 那一份的条目清单摘要：按 id 的字节序排，每条 id（36 字节 ASCII）‖ 版本号（8 字节大端）‖ 信封的 SHA-256，整串的 SHA-256 是 digest_hex',
        signatures:
            'signatures：content_hex 是 content_parts 依次直接拼接的字节（不带内容的用途为 null），content_sha256 是它的 SHA-256（不带内容时为空串）；message_utf8 按 format.sign_message_template 拼出。用 seed_hex 生成的 Ed25519 私钥签它，结果是 signature_hex（签名是确定的），用 public_key_hex 验证应当通过。signer：root、recovery 是启用时的两把，old_root、new_root、new_recovery 是换密钥时的三把',
        transfer:
            'transfer：新手机生成 esk_n/epk_n 和 s，二维码是 qr_string（qr_payload = epk_n ‖ s）；旧手机生成 esk_o/epk_o，shared = X25519(esk_o, epk_n) = X25519(esk_n, epk_o)，k = HKDF-SHA256(salt = s, ikm = shared, info = hkdf_info_hex)，hkdf_info_hex 是 "securenote/v1/otp-transfer" 的 UTF-8 后面直接接 epk_n 和 epk_o；中转内容 transfer_content = epk_o ‖ envelope（种类 10，密钥 k，明文是根密钥）。新手机解出根密钥后派生根签名公钥，应当等于 root_sign_public_key_hex',
        x25519: 'X25519 的私钥（esk_*_hex、private_key_hex）是原样的 32 字节随机数，使用时按 RFC 7748 第 5 节截断（clamp）；公钥是 u 坐标的 32 字节小端',
        totp: 'totp：counter = floor(unix_time / period)，写成 8 字节大端（counter_hex）；hmac_hex = HMAC(algorithm, seed, counter)；按 RFC 4226 第 5.3 节动态截断（offset 是取 4 字节的起点），对 10^digits 取余，左边补 0 到 digits 位，得到 code。params_value_hex 是同样的参数编码成记录里参数字段（标签 1）的值。rfc6238_appendix_b 是 RFC 6238 附录 B 的全部 18 个（按勘误 2866，SHA-256、SHA-512 的种子是 32、64 字节）；extra 是另加的：6 位和 60 秒、7 位、窗口边界、计数器超过 32 位、种子长度的上下限',
        aad: 'aad.valid：按 kind 和 aad 拼出的字符串应当等于 aad_utf8。aad.invalid：拼附加认证数据时必须报错（种类和字段对不上、版本号超出 1 到 2^53 − 1、id 不是小写带短横线的 UUID、不是验证码器的种类），不能悄悄忽略',
        negative:
            'negative 的每一组都要先验证基准能正常解开，再验证反例全部失败。envelope_cases：按 kind、key_hex、aad 解开 envelope_hex，必须失败。records：record_hex 不是规范的记录，解析必须报错；envelope_hex 是用 record_envelope 里的密钥和附加认证数据、这一条的 nonce_hex 加密它得到的信封，能解开，但解出的明文解析必须报错。merge：两份信封都能解开，但不能合并（记录类型不同时合并报错；格式版本不认识时解析就失败）。x25519_low_order：用 private_key_hex 和 public_key_hex 做 X25519，共享值是全零，必须中止（old_phone：扫到 qr_string 之后；new_phone：取到 transfer_content_hex 之后）。transfer_qr：解析 qr_string 必须报错。signatures：用 public_key_hex 验证 message_utf8 的 signature_hex，必须失败；based_on 是它从哪一条签名改出来的。ed25519_small_order_public_keys：作为签名公钥上传时必须拒绝。sign_messages：拼签名消息时必须报错',
    },
    format: {
        envelope_layout:
            '信封 = 魔数（2 字节）‖ 格式版本（1 字节）‖ 种类编号（1 字节）‖ nonce（24 字节）‖ 密文 ‖ 认证标签（16 字节）',
        magic_hex: '534e',
        version: 1,
        nonce_bytes: 24,
        tag_bytes: 16,
        cipher: 'XChaCha20-Poly1305（IETF）',
        kinds: { otp_item: 8, otp_recovery_slot: 9, otp_transfer: 10 },
        aad_template: 'securenote/v1|<kind>|<otp_id>|<item_id>|<version>',
        aad_rules:
            '种类 8 必须带版本号（不带前导零的十进制，1 到 2^53 − 1），种类 9、10 必须留空（末尾的 | 保留）；种类 9 的条目 id 固定是 recovery，种类 8、10 的条目 id 和 otp_id 是小写带短横线的 UUID',
        hkdf: 'HKDF-SHA256（RFC 5869），输出 32 字节。除 otp_transfer 外盐为空，info 就是 hkdf_info 里的字符串；otp_transfer 的盐和 info 见 conventions.transfer',
        hkdf_info: {
            otp_item: `${HKDF_INFO_PREFIX}${LABELS.item}`,
            otp_sign: `${HKDF_INFO_PREFIX}${LABELS.sign}`,
            otp_recovery_kek: `${HKDF_INFO_PREFIX}${LABELS.recoveryKek}`,
            otp_recovery_sign: `${HKDF_INFO_PREFIX}${LABELS.recoverySign}`,
            otp_transfer: `${HKDF_INFO_PREFIX}${LABELS.transfer}`,
        },
        recovery_checksum_prefix: RECOVERY_CHECK_LABEL,
        record: {
            layout: '记录 = 格式版本（1 字节）‖ 记录类型（1 字节）‖ 字段 … ‖ 填充',
            field_layout:
                '字段 = 标签（1 字节，1 到 127）‖ 修改时间（8 字节，无符号大端，Unix 毫秒）‖ 长度（2 字节，无符号大端）‖ 值',
            padding:
                '字段之后追加一个 0x80，再补 0x00 到整条记录是 256 的整数倍；字段正好结束在 256 的整数倍时也补满一整块。所以填充是 1 到 256 字节',
            format_version: RECORD_FORMAT_VERSION,
            block_bytes: BLOCK_BYTES,
            max_bytes: MAX_RECORD_BYTES,
            record_types: { account: RECORD_TYPE.account, group: RECORD_TYPE.group, settings: RECORD_TYPE.settings },
            tags: {
                params: TAG.params,
                issuer: TAG.issuer,
                account_name: TAG.accountName,
                group_name: TAG.groupName,
                group_id: TAG.groupId,
                sort_key: TAG.sortKey,
                pinned: TAG.pinned,
                note: TAG.note,
                icon: TAG.icon,
                deleted_at: TAG.deletedAt,
                rebind_suggested: TAG.rebind,
                retention_days: TAG.retentionDays,
            },
            params_layout:
                '参数 = 算法（1 字节：1 SHA-1、2 SHA-256、3 SHA-512）‖ 位数（1 字节，6 到 8）‖ 周期（2 字节大端，1 到 3600 秒）‖ 种子（1 到 128 字节）',
            value_rules:
                '发行方、账号名、图标：UTF-8，0 到 255 字节（图标不认识的写法不报错）；分组名：UTF-8，1 到 255 字节；所属分组：UUID 或空串；排序键：1 到 64 个 0-9A-Za-z；置顶、建议重新绑定（只用于账号）：1 字节 0 或 1；备注：UTF-8，0 到 2000 字节；删除时间：8 字节；保留天数（只用于设置记录）：2 字节大端，30 到 3650。设置记录只认保留天数，没有必须的字段',
        },
        sign_message_template: 'securenote/v1|otp-sign|<purpose>|<otp_id>|<challenge>|<content_sha256>',
        sign_challenge: '1 到 256 个 0x21 到 0x7E 的字符，不含 |',
        sign_purposes: {
            enable: '根签名、恢复签名各签一次；内容 = 根签名公钥 ‖ 恢复签名公钥 ‖ 恢复密钥槽',
            unlock: '根签名；不带内容',
            recovery: '恢复签名；不带内容',
            rekey: '旧的根签名、新的根签名、新的恢复签名；内容 = 新根签名公钥 ‖ 新恢复签名公钥 ‖ 新恢复密钥槽 ‖ 条目清单的摘要（32 字节）',
            disable: '根签名；不带内容',
        },
        transfer_qr_template: 'securenote-otp-transfer:1:<instance_id>:<transfer_id>:<base64url(epk_N ‖ s)>',
        transfer_content: '中转内容 = epk_O（32 字节）‖ 种类 10 的信封',
    },
    derivation: generateDerivation(),
    recovery_key_inputs: recoveryInputs,
    records,
    merge,
    merge_three_way: mergeThreeWay,
    rekey: rekey.json,
    signatures,
    transfer: transfer.json,
    totp: { rfc6238_appendix_b: totpVectors.rfc, extra: totpVectors.extra },
    aad,
    negative: {
        envelope_bases: negativeEnvelopes.bases,
        envelope_cases: negativeEnvelopes.cases,
        record_envelope: negativeRecords.envelope,
        records: negativeRecords.cases,
        merge: negativeMerge,
        recovery_keys: negativeRecoveryKeys,
        x25519_low_order: lowOrder,
        transfer_qr: negativeQr,
        signatures: negativeSignatures.signatures,
        ed25519_small_order_public_keys: negativeSignatures.smallOrderKeys,
        sign_messages: negativeSignatures.messages,
    },
});

const summary = {
    'derivation.root_keys': 2,
    'derivation.recovery_keys': 2,
    recovery_key_inputs: recoveryInputs.length,
    records: records.length,
    merge: merge.length,
    merge_three_way: mergeThreeWay.length,
    signatures: signatures.length,
    'totp.rfc6238_appendix_b': totpVectors.rfc.length,
    'totp.extra': totpVectors.extra.length,
    'aad.valid': aad.valid.length,
    'aad.invalid': aad.invalid.length,
    'negative.envelope_cases': negativeEnvelopes.cases.length,
    'negative.records': negativeRecords.cases.length,
    'negative.merge': negativeMerge.length,
    'negative.recovery_keys': negativeRecoveryKeys.length,
    'negative.x25519_low_order': lowOrder.length,
    'negative.transfer_qr': negativeQr.length,
    'negative.signatures': negativeSignatures.signatures.length,
    'negative.ed25519_small_order_public_keys': negativeSignatures.smallOrderKeys.length,
    'negative.sign_messages': negativeSignatures.messages.length,
};
process.stdout.write(`验证码器的测试向量已写入 ${VECTORS_DIR}otp.json\n${JSON.stringify(summary, null, 4)}\n`);
