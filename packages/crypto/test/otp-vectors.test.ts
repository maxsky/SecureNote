// 独立核对验证码器的测试向量（packages/shared/vectors/otp.json，docs/06-crypto-spec.md 第 9 节）。
//
// 向量由 scripts/generate-otp-vectors.ts 用 libsodium 和 WebCrypto 生成。这里是第二套实现，
// 只读 JSON，全部重新算一遍：
//   - HKDF、HMAC、Ed25519、X25519 用 Node 自带的 node:crypto（OpenSSL）；
//   - XChaCha20-Poly1305 = 手写的 HChaCha20（draft-irtf-cfrg-xchacha 第 2.2 节）+ OpenSSL 的 ChaCha20-Poly1305；
//   - 附加认证数据、信封头、记录的编解码和填充、合并规则、恢复密钥的写法、签名消息、二维码、TOTP 都在这里另写一份；
//   - Ed25519 的「拒绝 S ≥ L 和小阶公钥」自己再查一遍（BigInt 写的 Edwards 曲线运算），不依赖 OpenSSL 的版本。
// 不引用生成脚本、libsodium 和 src/ 里的任何函数，否则就不独立了。
import { isUtf8 } from 'node:buffer';
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    createHmac,
    createPrivateKey,
    createPublicKey,
    diffieHellman,
    hkdfSync,
    type KeyObject,
    sign,
    verify,
} from 'node:crypto';
import otpJson from '@securenote/shared/vectors/otp.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------- 向量文件的结构

interface AadJson {
    otp_id: string;
    item_id: string;
    version: number | null;
}

interface EnvelopeJson {
    kind: number;
    kind_name: string;
    key_hex: string;
    aad: AadJson;
    aad_utf8: string;
    nonce_hex: string;
    envelope_hex: string;
    envelope_base64url?: string;
}

interface FieldJson {
    tag: number;
    name: string;
    modified_at: number;
    value_hex: string;
    value_utf8?: string;
    value_int?: number;
    params?: { algorithm: string; algorithm_id: number; digits: number; period: number; seed_hex: string };
}

interface RecordSide {
    version: number;
    deleted: boolean;
    fields: FieldJson[];
    record_hex: string;
    envelope: EnvelopeJson;
}

interface KeySet {
    root_key_hex: string;
    item_key_hex: string;
    root_sign_public_key_hex: string;
    recovery_key_hex: string;
    recovery_kek_hex: string;
    recovery_sign_public_key_hex: string;
    recovery_slot: EnvelopeJson;
}

interface RekeyItemSide {
    version: number;
    deleted: boolean;
    needs_rebind: boolean;
    fields: FieldJson[];
    record_hex: string;
    envelope: EnvelopeJson;
}

interface TotpVector {
    name: string;
    algorithm: string;
    algorithm_id: number;
    digits: number;
    period: number;
    seed_hex: string;
    seed_ascii: string | null;
    params_value_hex: string;
    unix_time: number;
    counter_hex: string;
    hmac_hex: string;
    offset: number;
    code: string;
}

interface OtpVectors {
    format: {
        magic_hex: string;
        version: number;
        kinds: { otp_item: number; otp_recovery_slot: number; otp_transfer: number };
        aad_template: string;
        hkdf_info: Record<string, string>;
        recovery_checksum_prefix: string;
        record: {
            block_bytes: number;
            max_bytes: number;
            tags: Record<string, number>;
            record_types: Record<string, number>;
        };
        sign_message_template: string;
        transfer_qr_template: string;
    };
    derivation: {
        root_keys: Array<{
            name: string;
            root_key_hex: string;
            item_key_hex: string;
            sign_seed_hex: string;
            sign_public_key_hex: string;
        }>;
        recovery_keys: Array<{
            name: string;
            recovery_key_hex: string;
            checksum_hex: string;
            display: string;
            kek_hex: string;
            sign_seed_hex: string;
            sign_public_key_hex: string;
        }>;
    };
    recovery_key_inputs: Array<{ name: string; note: string; input: string; key_hex: string }>;
    records: Array<{
        name: string;
        note: string;
        item_id: string;
        record_type: number;
        deleted: boolean;
        needs_rebind: boolean;
        fields: FieldJson[];
        content_bytes: number;
        padding_bytes: number;
        record_bytes: number;
        record_hex: string;
        envelope: EnvelopeJson;
    }>;
    merge: Array<{
        name: string;
        note: string;
        item_id: string;
        record_type: number;
        local: RecordSide;
        remote: RecordSide;
        merged: {
            version: number;
            deleted: boolean;
            prompt_kept_after_delete: boolean;
            fields: FieldJson[];
            record_hex: string;
        };
    }>;
    merge_three_way: Array<{
        name: string;
        note: string;
        item_id: string;
        record_type: number;
        inputs: Array<RecordSide & { label: string }>;
        merged: { deleted: boolean; fields: FieldJson[]; record_hex: string };
    }>;
    rekey: {
        otp_id: string;
        before: KeySet;
        after: KeySet;
        items: Array<{ name: string; note: string; item_id: string; before: RekeyItemSide; after: RekeyItemSide }>;
        item_list: {
            entries: Array<{ item_id: string; version: number; envelope_sha256_hex: string }>;
            joined_hex: string;
            digest_hex: string;
        };
    };
    signatures: Array<{
        name: string;
        purpose: string;
        signer: string;
        otp_id: string;
        challenge: string;
        content_parts: Array<{ name: string; hex: string }>;
        content_hex: string | null;
        content_sha256: string;
        message_utf8: string;
        message_hex: string;
        seed_hex: string;
        public_key_hex: string;
        signature_hex: string;
    }>;
    transfer: {
        instance_id: string;
        transfer_id: string;
        otp_id: string;
        root_key_hex: string;
        root_sign_public_key_hex: string;
        esk_n_hex: string;
        epk_n_hex: string;
        s_hex: string;
        qr_payload_hex: string;
        qr_payload_base64url: string;
        qr_string: string;
        esk_o_hex: string;
        epk_o_hex: string;
        shared_hex: string;
        hkdf_salt_hex: string;
        hkdf_info_hex: string;
        k_hex: string;
        envelope: EnvelopeJson;
        transfer_content_hex: string;
        transfer_content_base64url: string;
    };
    totp: { rfc6238_appendix_b: TotpVector[]; extra: TotpVector[] };
    aad: {
        valid: Array<{ name: string; kind: number; aad: AadJson; aad_utf8: string; aad_hex: string }>;
        invalid: Array<{ name: string; kind: number; aad: AadJson }>;
    };
    negative: {
        envelope_bases: Array<{
            name: string;
            kind: number;
            key_hex: string;
            aad: AadJson;
            aad_utf8: string;
            plaintext_hex: string;
            envelope_hex: string;
        }>;
        envelope_cases: Array<{
            name: string;
            note: string;
            base: string;
            kind: number;
            key_hex: string;
            aad: AadJson;
            aad_utf8: string;
            envelope_hex: string;
        }>;
        record_envelope: { kind: number; key_hex: string; aad: AadJson; aad_utf8: string };
        records: Array<{
            name: string;
            note: string;
            record_bytes: number;
            record_hex: string;
            nonce_hex: string;
            envelope_hex: string;
        }>;
        merge: Array<{
            name: string;
            note: string;
            local: { version: number; record_hex: string; envelope: EnvelopeJson };
            remote: { version: number; record_hex: string; envelope: EnvelopeJson };
        }>;
        recovery_keys: Array<{ name: string; note: string; input: string; valid_as_vault_recovery_key: boolean }>;
        x25519_low_order: Array<{
            name: string;
            side: string;
            private_key_hex: string;
            public_key_hex: string;
            shared_hex: string;
            qr_string: string | null;
            transfer_content_hex: string | null;
        }>;
        transfer_qr: Array<{ name: string; note: string; qr_string: string }>;
        signatures: Array<{
            name: string;
            note: string;
            based_on: string | null;
            public_key_hex: string;
            message_utf8: string;
            signature_hex: string;
        }>;
        ed25519_small_order_public_keys: Array<{ name: string; note: string; public_key_hex: string }>;
        sign_messages: Array<{
            name: string;
            note: string;
            purpose: string;
            otp_id: string;
            challenge: string;
            content_hex: string | null;
        }>;
    };
}

const V: OtpVectors = otpJson;

// ---------------------------------------------------------------- 小工具

const hex = (text: string): Buffer => Buffer.from(text, 'hex');
const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const text = (value: string): Buffer => Buffer.from(value, 'utf8');
const sha256 = (bytes: Uint8Array): Buffer => createHash('sha256').update(bytes).digest();
const littleEndian = (bytes: Uint8Array): bigint => BigInt(`0x${Buffer.from(bytes).reverse().toString('hex') || '0'}`);
const toLittleEndian = (n: bigint): Buffer => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkUuid(value: string): void {
    if (!UUID.test(value)) throw new Error(`${JSON.stringify(value)} is not a lowercase hyphenated UUID`);
}

// ---------------------------------------------------------------- XChaCha20-Poly1305

const rotl = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0;

/** HChaCha20（draft-irtf-cfrg-xchacha 第 2.2 节）：32 字节密钥 + 16 字节 nonce → 32 字节子密钥。 */
function hchacha20(key: Uint8Array, nonce16: Uint8Array): Buffer {
    const k = Buffer.from(key);
    const n = Buffer.from(nonce16);
    const s = new Uint32Array(16);
    s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
    for (let i = 0; i < 8; i++) s[4 + i] = k.readUInt32LE(4 * i);
    for (let i = 0; i < 4; i++) s[12 + i] = n.readUInt32LE(4 * i);
    const quarter = (a: number, b: number, c: number, d: number): void => {
        s[a] = s[a]! + s[b]!;
        s[d] = rotl(s[d]! ^ s[a]!, 16);
        s[c] = s[c]! + s[d]!;
        s[b] = rotl(s[b]! ^ s[c]!, 12);
        s[a] = s[a]! + s[b]!;
        s[d] = rotl(s[d]! ^ s[a]!, 8);
        s[c] = s[c]! + s[d]!;
        s[b] = rotl(s[b]! ^ s[c]!, 7);
    };
    for (let round = 0; round < 10; round++) {
        quarter(0, 4, 8, 12);
        quarter(1, 5, 9, 13);
        quarter(2, 6, 10, 14);
        quarter(3, 7, 11, 15);
        quarter(0, 5, 10, 15);
        quarter(1, 6, 11, 12);
        quarter(2, 7, 8, 13);
        quarter(3, 4, 9, 14);
    }
    // 只取第一行和最后一行（不加回初始状态）
    const out = Buffer.alloc(32);
    for (let i = 0; i < 4; i++) {
        out.writeUInt32LE(s[i]!, 4 * i);
        out.writeUInt32LE(s[12 + i]!, 16 + 4 * i);
    }
    return out;
}

/** XChaCha20-Poly1305 = HChaCha20 算子密钥，再用 IETF ChaCha20-Poly1305，nonce 是 4 个 0x00 ‖ nonce[16..24]。 */
function xchachaParts(key: Uint8Array, nonce: Uint8Array): { subkey: Buffer; iv: Buffer } {
    if (key.length !== 32 || nonce.length !== 24) throw new Error('bad key or nonce length');
    return { subkey: hchacha20(key, nonce.subarray(0, 16)), iv: Buffer.concat([Buffer.alloc(4), nonce.subarray(16)]) };
}

function xchachaSeal(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Buffer {
    const { subkey, iv } = xchachaParts(key, nonce);
    const cipher = createCipheriv('chacha20-poly1305', subkey, iv, { authTagLength: 16 });
    cipher.setAAD(aad, { plaintextLength: plaintext.length });
    return Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

function xchachaOpen(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Buffer {
    if (sealed.length < 16) throw new Error('shorter than the tag');
    const { subkey, iv } = xchachaParts(key, nonce);
    const decipher = createDecipheriv('chacha20-poly1305', subkey, iv, { authTagLength: 16 });
    decipher.setAAD(aad, { plaintextLength: sealed.length - 16 });
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
}

// ---------------------------------------------------------------- 附加认证数据和信封（第 9.4 节）

function buildAad(kind: number, aad: AadJson): string {
    checkUuid(aad.otp_id);
    switch (kind) {
        case 8:
            checkUuid(aad.item_id);
            if (aad.version === null || !Number.isSafeInteger(aad.version) || aad.version < 1) {
                throw new Error('kind 8 needs a version from 1 to 2^53 - 1');
            }
            return ['securenote/v1', '8', aad.otp_id, aad.item_id, aad.version.toString(10)].join('|');
        case 9:
        case 10:
            if (kind === 9 && aad.item_id !== 'recovery') throw new Error('kind 9 uses the item id "recovery"');
            if (kind === 10) checkUuid(aad.item_id);
            if (aad.version !== null) throw new Error(`kind ${kind} has no version`);
            return ['securenote/v1', String(kind), aad.otp_id, aad.item_id, ''].join('|');
        default:
            throw new Error(`kind ${kind} is not an authenticator kind`);
    }
}

function sealEnvelope(kind: number, key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: AadJson): Buffer {
    const sealed = xchachaSeal(key, nonce, plaintext, text(buildAad(kind, aad)));
    return Buffer.concat([Buffer.from([0x53, 0x4e, 0x01, kind]), nonce, sealed]);
}

function openEnvelope(kind: number, key: Uint8Array, envelope: Uint8Array, aad: AadJson): Buffer {
    const aadBytes = text(buildAad(kind, aad));
    const header = Buffer.from(envelope.subarray(0, 4));
    if (envelope.length < 44 || !header.equals(Buffer.from([0x53, 0x4e, 0x01, kind]))) throw new Error('bad header');
    return xchachaOpen(key, envelope.subarray(4, 28), envelope.subarray(28), aadBytes);
}

const sealJson = (e: EnvelopeJson, plaintext: Uint8Array): Buffer =>
    sealEnvelope(e.kind, hex(e.key_hex), hex(e.nonce_hex), plaintext, e.aad);
const openJson = (e: EnvelopeJson): Buffer => openEnvelope(e.kind, hex(e.key_hex), hex(e.envelope_hex), e.aad);

// ---------------------------------------------------------------- 记录（第 9.5 节）

interface Field {
    tag: number;
    modifiedAt: bigint;
    value: Buffer;
}

interface OtpRecord {
    version: number;
    type: number;
    fields: Field[];
}

const utf8Within = (min: number, max: number) => (v: Buffer) => isUtf8(v) && v.length >= min && v.length <= max;
const zeroOrOne = (v: Buffer): boolean => v.length === 1 && v[0]! <= 1;

/** 第 9.5 节的字段表：哪种记录能用（1 账号、2 分组、3 设置），值是否合规。13 到 127 是不认识的标签，什么值都收。 */
const KNOWN_FIELDS: Record<number, { types: number[]; valid: (v: Buffer) => boolean }> = {
    1: {
        types: [1],
        valid: (v) =>
            v.length >= 5 &&
            v.length <= 132 &&
            [1, 2, 3].includes(v[0]!) &&
            v[1]! >= 6 &&
            v[1]! <= 8 &&
            v.readUInt16BE(2) >= 1 &&
            v.readUInt16BE(2) <= 3600,
    },
    2: { types: [1], valid: utf8Within(0, 255) },
    3: { types: [1], valid: utf8Within(0, 255) },
    4: { types: [2], valid: utf8Within(1, 255) },
    5: { types: [1], valid: (v) => v.length === 0 || UUID.test(v.toString('latin1')) },
    6: { types: [1, 2], valid: (v) => /^[0-9A-Za-z]{1,64}$/.test(v.toString('latin1')) },
    7: { types: [1], valid: zeroOrOne },
    8: { types: [1], valid: utf8Within(0, 2000) },
    9: { types: [1], valid: utf8Within(0, 255) },
    10: { types: [1, 2], valid: (v) => v.length === 8 },
    11: { types: [1], valid: zeroOrOne },
    12: { types: [3], valid: (v) => v.length === 2 && v.readUInt16BE(0) >= 30 && v.readUInt16BE(0) <= 3650 },
};
/** 必须有的字段；设置记录没有 */
const REQUIRED_FIELD: Record<number, number | undefined> = { 1: 1, 2: 4, 3: undefined };

function checkRecord(record: OtpRecord): void {
    if (record.version !== 1) throw new Error('unknown record format version');
    if (![1, 2, 3].includes(record.type)) throw new Error('unknown record type');
    record.fields.forEach((f, i) => {
        if (f.tag < 1 || f.tag > 127) throw new Error(`tag ${f.tag} is out of range`);
        if (i > 0 && f.tag <= record.fields[i - 1]!.tag) throw new Error('tags must be strictly ascending');
        const known = KNOWN_FIELDS[f.tag];
        if (known !== undefined && !known.types.includes(record.type)) throw new Error(`tag ${f.tag} is not allowed`);
        if (known !== undefined && !known.valid(f.value)) throw new Error(`tag ${f.tag} has a bad value`);
    });
    const required = REQUIRED_FIELD[record.type];
    if (required !== undefined && !record.fields.some((f) => f.tag === required)) {
        throw new Error('a required field is missing');
    }
}

function encodeRecord(record: OtpRecord): Buffer {
    checkRecord(record);
    const parts: Uint8Array[] = [Buffer.from([record.version, record.type])];
    for (const f of record.fields) {
        const head = Buffer.alloc(11);
        head[0] = f.tag;
        head.writeBigUInt64BE(f.modifiedAt, 1);
        head.writeUInt16BE(f.value.length, 9);
        parts.push(head, f.value);
    }
    const body = Buffer.concat(parts);
    const total = (Math.floor(body.length / 256) + 1) * 256;
    if (total > 4096) throw new Error('the record is longer than 4096 bytes');
    return Buffer.concat([body, Buffer.from([0x80]), Buffer.alloc(total - body.length - 1)]);
}

function parseRecord(bytes: Buffer): OtpRecord {
    if (bytes.length === 0 || bytes.length > 4096 || bytes.length % 256 !== 0) throw new Error('bad record length');
    const fields: Field[] = [];
    let at = 2;
    while (bytes[at] !== 0x80) {
        if (at + 11 > bytes.length) throw new Error('a field runs past the end');
        const length = bytes.readUInt16BE(at + 9);
        if (at + 11 + length > bytes.length) throw new Error('a value runs past the end');
        fields.push({
            tag: bytes[at]!,
            modifiedAt: bytes.readBigUInt64BE(at + 1),
            value: Buffer.from(bytes.subarray(at + 11, at + 11 + length)),
        });
        at += 11 + length;
    }
    const padding = bytes.subarray(at);
    if (padding.length > 256 || padding.subarray(1).some((b) => b !== 0)) throw new Error('bad padding');
    const record = { version: bytes[0]!, type: bytes[1]!, fields };
    checkRecord(record);
    return record;
}

const fieldFromJson = (f: FieldJson): Field => ({
    tag: f.tag,
    modifiedAt: BigInt(f.modified_at),
    value: hex(f.value_hex),
});
const fieldsToJson = (fields: Field[]): Array<{ tag: number; modified_at: number; value_hex: string }> =>
    fields.map((f) => ({ tag: f.tag, modified_at: Number(f.modifiedAt), value_hex: toHex(f.value) }));
const recordFromJson = (type: number, fields: FieldJson[]): OtpRecord => ({
    version: 1,
    type,
    fields: fields.map(fieldFromJson),
});

/** 向量里的 value_utf8、value_int、params 是 value_hex 的解读，两者要对得上。 */
function checkFieldReading(f: FieldJson): void {
    const value = hex(f.value_hex);
    const textTags = [2, 3, 4, 5, 6, 8, 9];
    expect(f.value_utf8 === undefined ? undefined : toHex(text(f.value_utf8)), `tag ${f.tag}`).toBe(
        textTags.includes(f.tag) ? f.value_hex : undefined,
    );
    const int =
        f.tag === 7 || f.tag === 11
            ? value[0]
            : f.tag === 10
              ? Number(value.readBigUInt64BE(0))
              : f.tag === 12
                ? value.readUInt16BE(0)
                : undefined;
    expect(f.value_int, `tag ${f.tag}`).toBe(int);
    if (f.tag === 1) {
        expect(f.params).toEqual({
            algorithm: ['SHA1', 'SHA256', 'SHA512'][value[0]! - 1],
            algorithm_id: value[0],
            digits: value[1],
            period: value.readUInt16BE(2),
            seed_hex: toHex(value.subarray(4)),
        });
    } else {
        expect(f.params).toBeUndefined();
    }
}

// ---------------------------------------------------------------- 合并和「算不算删除」（第 9.6 节）

/** 逐字段取新（包括不认识的标签）：修改时间大的胜出；相同时值按字节比较，大的胜出。什么都不回写。 */
function mergeRecords(a: OtpRecord, b: OtpRecord): OtpRecord {
    if (a.version !== b.version || a.type !== b.type) throw new Error('records of different format versions or types');
    const tags = [...new Set([...a.fields, ...b.fields].map((f) => f.tag))].sort((x, y) => x - y);
    const fields = tags.map((tag) =>
        [a, b]
            .flatMap((r) => r.fields.filter((f) => f.tag === tag))
            .reduce((best, f) =>
                f.modifiedAt > best.modifiedAt ||
                (f.modifiedAt === best.modifiedAt && Buffer.compare(f.value, best.value) > 0)
                    ? f
                    : best,
            ),
    );
    const record = { version: a.version, type: a.type, fields };
    checkRecord(record);
    return record;
}

function isDeleted(record: OtpRecord): boolean {
    const deleted = record.fields.find((f) => f.tag === 10);
    if (deleted === undefined || deleted.value.readBigUInt64BE(0) === 0n) return false;
    return record.fields.every((f) => f.tag === 10 || f.modifiedAt <= deleted.modifiedAt);
}

/** 合并后要不要提示：有一边算删除，合并结果的删除时间不为 0 却不算删除。 */
function promptKeptAfterDelete(local: OtpRecord, remote: OtpRecord, merged: OtpRecord): boolean {
    const deletedAt = merged.fields.find((f) => f.tag === 10)?.value.readBigUInt64BE(0) ?? 0n;
    return (isDeleted(local) || isDeleted(remote)) && deletedAt !== 0n && !isDeleted(merged);
}

/** 需要重新绑定：标签 11 是 1，而且它的修改时间严格大于标签 1 的。 */
function needsRebind(record: OtpRecord): boolean {
    const rebind = record.fields.find((f) => f.tag === 11);
    const params = record.fields.find((f) => f.tag === 1);
    return (
        rebind !== undefined && rebind.value[0] === 1 && (params === undefined || rebind.modifiedAt > params.modifiedAt)
    );
}

/** rekey 的条目清单摘要：按 id 的字节序排，每条 id（36 字节）‖ 版本号（8 字节大端）‖ 信封的 SHA-256，整串的 SHA-256。 */
function itemListJoined(items: Array<{ id: string; version: number; envelope: Buffer }>): Buffer {
    const sorted = [...items].sort((a, b) => Buffer.compare(Buffer.from(a.id, 'ascii'), Buffer.from(b.id, 'ascii')));
    return Buffer.concat(
        sorted.map((item) => {
            checkUuid(item.id);
            const version = Buffer.alloc(8);
            version.writeBigUInt64BE(BigInt(item.version));
            return Buffer.concat([Buffer.from(item.id, 'ascii'), version, sha256(item.envelope)]);
        }),
    );
}

// ---------------------------------------------------------------- 曲线运算（BigInt）

const P = (1n << 255n) - 19n;
const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const mod = (x: bigint): bigint => ((x % P) + P) % P;

function power(base: bigint, exponent: bigint): bigint {
    let result = 1n;
    for (let b = mod(base), e = exponent; e > 0n; e >>= 1n, b = mod(b * b)) if (e & 1n) result = mod(result * b);
    return result;
}

const invert = (x: bigint): bigint => power(x, P - 2n);

// RFC 7748 第 5 节的蒙哥马利阶梯。OpenSSL 不肯给出全零的结果，向量里写的全零由它核对
function x25519Ladder(secret: Uint8Array, u: Uint8Array): Buffer {
    const k = Buffer.from(secret);
    k[0] = k[0]! & 0xf8;
    k[31] = (k[31]! & 0x7f) | 0x40;
    const scalar = littleEndian(k);
    const x1 = mod(littleEndian(u) & ((1n << 255n) - 1n));
    let x2 = 1n;
    let z2 = 0n;
    let x3 = x1;
    let z3 = 1n;
    for (let t = 254; t >= 0; t--) {
        const bit = (scalar >> BigInt(t)) & 1n;
        if (bit) [x2, x3, z2, z3] = [x3, x2, z3, z2];
        const a = mod(x2 + z2);
        const b = mod(x2 - z2);
        const c = mod(x3 + z3);
        const d = mod(x3 - z3);
        const da = mod(d * a);
        const cb = mod(c * b);
        const aa = mod(a * a);
        const bb = mod(b * b);
        const e = mod(aa - bb);
        [x3, z3] = [mod((da + cb) * (da + cb)), mod(x1 * mod((da - cb) * (da - cb)))];
        [x2, z2] = [mod(aa * bb), mod(e * (aa + 121665n * e))];
        if (bit) [x2, x3, z2, z3] = [x3, x2, z3, z2];
    }
    return toLittleEndian(mod(x2 * invert(z2)));
}

// Ed25519 的曲线 −x² + y² = 1 + d·x²·y²（仿射坐标，加法公式对所有点都成立）
type Point = readonly [bigint, bigint];
const D = mod(-121665n * invert(121666n));
const SQRT_M1 = power(2n, (P - 1n) / 4n);
const IDENTITY: Point = [0n, 1n];

/** RFC 8032 第 5.1.3 节的解码。不是合法的点时返回 null。 */
function decodePoint(bytes: Uint8Array): Point | null {
    const raw = Buffer.from(bytes);
    const sign = raw[31]! >> 7;
    raw[31] = raw[31]! & 0x7f;
    const y = littleEndian(raw);
    if (y >= P) return null;
    const u = mod(y * y - 1n);
    const v = mod(D * y * y + 1n);
    let x = mod(u * power(v, 3n) * power(u * power(v, 7n), (P - 5n) / 8n));
    if (mod(v * x * x) !== u) {
        if (mod(v * x * x) !== mod(-u)) return null;
        x = mod(x * SQRT_M1);
    }
    if (x === 0n && sign === 1) return null;
    return [Number(x & 1n) === sign ? x : mod(-x), y];
}

const encodePoint = ([x, y]: Point): string => {
    const out = toLittleEndian(y);
    out[31] = out[31]! | (Number(x & 1n) << 7);
    return out.toString('hex');
};

function addPoints([x1, y1]: Point, [x2, y2]: Point): Point {
    const t = mod(D * x1 * x2 * y1 * y2);
    return [mod((x1 * y2 + y1 * x2) * invert(1n + t)), mod((y1 * y2 + x1 * x2) * invert(1n - t))];
}

function multiply(n: bigint, point: Point): Point {
    let result = IDENTITY;
    for (let q = point, k = n; k > 0n; k >>= 1n, q = addPoints(q, q)) if (k & 1n) result = addPoints(result, q);
    return result;
}

const BASE_POINT = decodePoint(toLittleEndian(mod(4n * invert(5n))))!;

/** 小阶点：乘以 8（余因子）之后是单位元。 */
function isSmallOrder(publicKey: Uint8Array): boolean {
    const point = decodePoint(publicKey);
    return point !== null && encodePoint(multiply(8n, point)) === encodePoint(IDENTITY);
}

/**
 * 不加额外检查的验证等式 [S]B = R + [k]A（cofactorless）。只用来说明反例「对宽松的实现确实成立」：
 * 正式的验证在下面的 ed25519Verify 里。
 */
function laxEquationHolds(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
    const a = decodePoint(publicKey);
    const r = decodePoint(signature.subarray(0, 32));
    if (a === null || r === null) return false;
    const digest = createHash('sha512').update(signature.subarray(0, 32)).update(publicKey).update(message).digest();
    const k = littleEndian(digest) % L;
    return (
        encodePoint(multiply(littleEndian(signature.subarray(32)), BASE_POINT)) ===
        encodePoint(addPoints(r, multiply(k, a)))
    );
}

// ---------------------------------------------------------------- 密钥：HKDF、Ed25519、X25519

const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array): Buffer =>
    Buffer.from(hkdfSync('sha256', ikm, salt, info, 32));
const hkdfLabel = (ikm: Uint8Array, label: string): Buffer =>
    hkdf(ikm, Buffer.alloc(0), text(`securenote/v1/${label}`));

// 原始的 32 字节私钥套上 PKCS#8 的固定前缀导入（RFC 8410）；公钥用 JWK 的 OKP 格式导入
const PKCS8_PREFIX = {
    ed25519: hex('302e020100300506032b657004220420'),
    x25519: hex('302e020100300506032b656e04220420'),
};
const privateKey = (type: 'ed25519' | 'x25519', raw: Uint8Array): KeyObject =>
    createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX[type], raw]), format: 'der', type: 'pkcs8' });
const publicKey = (crv: 'Ed25519' | 'X25519', raw: Uint8Array): KeyObject =>
    createPublicKey({ key: { kty: 'OKP', crv, x: Buffer.from(raw).toString('base64url') }, format: 'jwk' });
const rawPublicOf = (key: KeyObject): Buffer =>
    Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x!, 'base64url');

const ed25519Public = (seed: Uint8Array): Buffer => rawPublicOf(privateKey('ed25519', seed));
const ed25519Sign = (seed: Uint8Array, message: Uint8Array): Buffer => sign(null, message, privateKey('ed25519', seed));

/** 第 9.1 节的验证：RFC 8032 第 5.1.7 节，并拒绝 S ≥ L 和小阶的公钥。后两条自己查，不依赖 OpenSSL。 */
function ed25519Verify(publicRaw: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
    if (publicRaw.length !== 32 || signature.length !== 64) return false;
    if (littleEndian(signature.subarray(32)) >= L) return false;
    if (decodePoint(publicRaw) === null || isSmallOrder(publicRaw)) return false;
    return verify(null, message, publicKey('Ed25519', publicRaw), signature);
}

const x25519Public = (secret: Uint8Array): Buffer => rawPublicOf(privateKey('x25519', secret));

/** X25519，共享值全零时中止（第 9.9 节）。OpenSSL 遇到全零会自己报错，这里两种情况都算中止。 */
function x25519Agree(secret: Uint8Array, peer: Uint8Array): Buffer {
    let shared: Buffer;
    try {
        shared = diffieHellman({ privateKey: privateKey('x25519', secret), publicKey: publicKey('X25519', peer) });
    } catch (cause) {
        throw new Error('X25519 failed', { cause });
    }
    if (shared.every((b) => b === 0)) throw new Error('the X25519 shared value is all zero');
    return shared;
}

// ---------------------------------------------------------------- 恢复密钥（第 9.10 节）

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const otpChecksum = (key: Uint8Array): Buffer =>
    sha256(Buffer.concat([text('securenote/v1/otp-recovery-check'), key])).subarray(0, 2);
const vaultChecksum = (key: Uint8Array): Buffer => sha256(key).subarray(0, 2);

function recoveryDisplay(key: Uint8Array, checksum: Buffer): string {
    // 34 字节 = 272 位，后面补 3 个 0 凑成 275 位 = 55 个字符
    let n = BigInt(`0x${toHex(Buffer.concat([key, checksum]))}`) << 3n;
    let chars = '';
    for (let i = 0; i < 55; i++, n >>= 5n) chars = CROCKFORD[Number(n & 31n)]! + chars;
    return chars.match(/.{5}/g)!.join('-');
}

/** 第 4.1 节的放宽规则：忽略空白和短横线，不分大小写，O 当 0，I、L 当 1。返回 32 字节的密钥和 2 字节的校验和。 */
function decodeRecovery(input: string): { key: Buffer; checksum: Buffer } {
    let n = 0n;
    let count = 0;
    for (const ch of input.replace(/[\s-]/g, '')) {
        const folded = ({ O: '0', I: '1', L: '1' } as Record<string, string>)[ch.toUpperCase()] ?? ch.toUpperCase();
        const value = ch.length === 1 && /^[A-Za-z0-9]$/.test(ch) ? CROCKFORD.indexOf(folded) : -1;
        if (value < 0) throw new Error(`unknown character ${JSON.stringify(ch)}`);
        n = (n << 5n) | BigInt(value);
        count++;
    }
    if (count !== 55) throw new Error('wrong length');
    if ((n & 7n) !== 0n) throw new Error('padding bits are not zero');
    const payload = Buffer.from((n >> 3n).toString(16).padStart(68, '0'), 'hex');
    return { key: payload.subarray(0, 32), checksum: payload.subarray(32) };
}

function parseOtpRecovery(input: string): Buffer {
    const { key, checksum } = decodeRecovery(input);
    if (!checksum.equals(otpChecksum(key))) throw new Error('checksum mismatch');
    return key;
}

function validAsVaultRecovery(input: string): boolean {
    try {
        const { key, checksum } = decodeRecovery(input);
        return checksum.equals(vaultChecksum(key));
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------- 签名消息、二维码、TOTP

const PURPOSES = new Set(['enable', 'unlock', 'recovery', 'rekey', 'disable']);
const WITH_CONTENT = new Set(['enable', 'rekey']);

function signMessage(purpose: string, otpId: string, challenge: string, content: Buffer | null): string {
    if (!PURPOSES.has(purpose)) throw new Error(`unknown purpose ${purpose}`);
    checkUuid(otpId);
    if (!/^[!-~]{1,256}$/.test(challenge) || challenge.includes('|')) {
        throw new Error('the challenge must be 1 to 256 printable ASCII characters without "|"');
    }
    if (WITH_CONTENT.has(purpose) !== (content !== null)) throw new Error(`content does not match purpose ${purpose}`);
    const digest = content === null ? '' : sha256(content).toString('hex');
    return ['securenote/v1', 'otp-sign', purpose, otpId, challenge, digest].join('|');
}

function parseQr(qr: string): { instanceId: string; transferId: string; epkN: Buffer; s: Buffer } {
    const parts = qr.split(':');
    if (parts.length !== 5 || parts[0] !== 'securenote-otp-transfer' || parts[1] !== '1') {
        throw new Error('not a transfer QR code');
    }
    const [, , instanceId, transferId, payload] = parts as [string, string, string, string, string];
    checkUuid(instanceId);
    checkUuid(transferId);
    if (!/^[A-Za-z0-9_-]{86}$/.test(payload)) throw new Error('bad payload');
    const bytes = Buffer.from(payload, 'base64url');
    if (bytes.length !== 64 || bytes.toString('base64url') !== payload) throw new Error('non-canonical payload');
    return { instanceId, transferId, epkN: bytes.subarray(0, 32), s: bytes.subarray(32) };
}

const HMAC_NAMES: Record<number, string> = { 1: 'sha1', 2: 'sha256', 3: 'sha512' };

function totp(algId: number, digits: number, period: number, seed: Buffer, unixTime: number) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(unixTime / period)));
    const mac = createHmac(HMAC_NAMES[algId]!, seed).update(counter).digest();
    const offset = mac[mac.length - 1]! & 0x0f;
    const code = ((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).toString().padStart(digits, '0');
    return { counter, mac, offset, code };
}

const mainRoot = V.derivation.root_keys.find((r) => r.name === 'main')!;
const rekeyedRoot = V.derivation.root_keys.find((r) => r.name === 'rekeyed')!;
const mainRecovery = V.derivation.recovery_keys.find((r) => r.name === 'main')!;
const rekeyedRecovery = V.derivation.recovery_keys.find((r) => r.name === 'rekeyed')!;

// ================================================================ 测试

describe('XChaCha20-Poly1305 本身（draft-irtf-cfrg-xchacha-03）', () => {
    it('HChaCha20：第 2.2.1 节的测试向量', () => {
        const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
        const nonce = hex('000000090000004a0000000031415927');
        expect(toHex(hchacha20(key, nonce))).toBe('82413b4227b27bfed30e42508a877d73a0f9e4d58a74a853c12ec41326d3ecdc');
    });

    it('XChaCha20-Poly1305：附录 A.3.1 的测试向量', () => {
        const key = hex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
        const nonce = hex('404142434445464748494a4b4c4d4e4f5051525354555657');
        const aad = hex('50515253c0c1c2c3c4c5c6c7');
        const plaintext = text(
            "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.",
        );
        const expected =
            'bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb731c7f1b0b4aa6440bf3a82f4eda7e39ae64c6708c54c216cb96b72e1213b4522f8c9ba40db5d945b11b69b982c1bb9e3f3fac2bc369488f76b2383565d3fff921f9664c97637da9768812f615c68b13b52e' +
            'c0875924c1c7987947deafd8780acf49';
        expect(toHex(xchachaSeal(key, nonce, plaintext, aad))).toBe(expected);
        expect(xchachaOpen(key, nonce, hex(expected), aad).equals(plaintext)).toBe(true);
        expect(() => xchachaOpen(key, nonce, hex(expected), hex('50'))).toThrow();
    });
});

// 生成脚本的 HKDF、HMAC 用的是 WebCrypto，在 Node 里底下同样是 OpenSSL，两边不算独立。
// 所以这几种基础算法先用各自 RFC 里公开的向量核对一遍（HMAC 由下面 RFC 6238 附录 B 的 TOTP 覆盖）。
describe('基础算法本身（各 RFC 的测试向量）', () => {
    const ikm = Buffer.alloc(22, 0x0b);

    it('HKDF-SHA256：RFC 5869 附录 A.1（有盐）和 A.3（盐和 info 都为空）', () => {
        const caseOne = hkdfSync('sha256', ikm, hex('000102030405060708090a0b0c'), hex('f0f1f2f3f4f5f6f7f8f9'), 42);
        expect(toHex(Buffer.from(caseOne))).toBe(
            '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
        );
        const caseThree = hkdfSync('sha256', ikm, Buffer.alloc(0), Buffer.alloc(0), 42);
        expect(toHex(Buffer.from(caseThree))).toBe(
            '8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8',
        );
    });

    it('Ed25519：RFC 8032 第 7.1 节 TEST 1（种子 → 公钥，空消息的签名），手写的曲线运算也对', () => {
        const seed = hex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
        const publicHex = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
        expect(toHex(ed25519Public(seed))).toBe(publicHex);
        const signature = ed25519Sign(seed, Buffer.alloc(0));
        expect(toHex(signature)).toBe(
            'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
        );
        expect(ed25519Verify(hex(publicHex), Buffer.alloc(0), signature)).toBe(true);
        expect(laxEquationHolds(hex(publicHex), Buffer.alloc(0), signature)).toBe(true);
        expect(encodePoint(BASE_POINT)).toBe(`58${'66'.repeat(31)}`);
        expect(encodePoint(multiply(L, BASE_POINT))).toBe(encodePoint(IDENTITY));
    });

    it('X25519：RFC 7748 第 6.1 节（OpenSSL 和手写的阶梯都要对）', () => {
        const alice = hex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
        const bob = hex('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb');
        const alicePublic = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a';
        const bobPublic = 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f';
        const shared = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742';
        expect(toHex(x25519Public(alice))).toBe(alicePublic);
        expect(toHex(x25519Public(bob))).toBe(bobPublic);
        expect(toHex(x25519Agree(alice, hex(bobPublic)))).toBe(shared);
        expect(toHex(x25519Agree(bob, hex(alicePublic)))).toBe(shared);
        expect(toHex(x25519Ladder(alice, hex(bobPublic)))).toBe(shared);
        expect(toHex(x25519Ladder(bob, hex(`09${'00'.repeat(31)}`)))).toBe(bobPublic);
    });
});

describe('向量文件本身', () => {
    it('常量与规范第 9 节一致', () => {
        expect(V.format.magic_hex).toBe('534e');
        expect(V.format.version).toBe(1);
        expect(V.format.kinds).toEqual({ otp_item: 8, otp_recovery_slot: 9, otp_transfer: 10 });
        expect(V.format.aad_template).toBe('securenote/v1|<kind>|<otp_id>|<item_id>|<version>');
        expect(V.format.hkdf_info).toEqual({
            otp_item: 'securenote/v1/otp-item',
            otp_sign: 'securenote/v1/otp-sign',
            otp_recovery_kek: 'securenote/v1/otp-recovery-kek',
            otp_recovery_sign: 'securenote/v1/otp-recovery-sign',
            otp_transfer: 'securenote/v1/otp-transfer',
        });
        expect(V.format.recovery_checksum_prefix).toBe('securenote/v1/otp-recovery-check');
        expect(V.format.record.block_bytes).toBe(256);
        expect(V.format.record.max_bytes).toBe(4096);
        expect(Object.values(V.format.record.tags)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        expect(V.format.record.record_types).toEqual({ account: 1, group: 2, settings: 3 });
        expect(V.format.sign_message_template).toBe(
            'securenote/v1|otp-sign|<purpose>|<otp_id>|<challenge>|<content_sha256>',
        );
        expect(V.format.transfer_qr_template).toBe(
            'securenote-otp-transfer:1:<instance_id>:<transfer_id>:<base64url(epk_N ‖ s)>',
        );
    });

    it('覆盖第 9.11 节表里的每一部分', () => {
        const names = (list: Array<{ name: string }>): string[] => list.map((v) => v.name);
        expect(names(V.records)).toEqual(
            expect.arrayContaining([
                'account-full',
                'account-minimal',
                'group',
                'account-unknown-tags',
                'account-deleted',
            ]),
        );
        expect(names(V.merge)).toEqual(
            expect.arrayContaining(['same-time-larger-bytes-wins', 'one-side-only', 'deleted-then-edited']),
        );
        expect(V.merge_three_way.length).toBeGreaterThan(0);
        expect(new Set(V.signatures.map((s) => s.purpose))).toEqual(PURPOSES);
        expect(V.totp.rfc6238_appendix_b).toHaveLength(18);
        expect(V.totp.extra.some((t) => t.digits === 6 && t.period === 60)).toBe(true);
        expect(names(V.negative.envelope_cases)).toEqual(
            expect.arrayContaining([
                'item-other-otp-id',
                'item-other-item-id',
                'item-newer-version',
                'item-relabelled-as-recovery-slot',
                'item-ciphertext-byte-changed',
            ]),
        );
        expect(names(V.aad.invalid)).toEqual(expect.arrayContaining(['item-version-0', 'otp-id-uppercase']));
        expect(names(V.negative.records)).toEqual(
            expect.arrayContaining([
                'duplicate-tag',
                'tags-out-of-order',
                'padding-nonzero-after-marker',
                'padding-longer-than-one-block',
                'length-past-end',
                'account-without-params',
                'record-type-4',
                'params-digits-9',
                'group-with-rebind',
                'rebind-2',
                'account-with-retention',
                'settings-with-deleted-at',
                'retention-29',
                'retention-3651',
            ]),
        );
        expect(V.negative.x25519_low_order.some((c) => c.side === 'new_phone')).toBe(true);
        expect(names(V.negative.signatures)).toEqual(
            expect.arrayContaining(['s-plus-l', 'small-order-public-key', 'rekey-item-envelope-replaced']),
        );
        expect(
            V.records.some((r) => r.needs_rebind) &&
                V.records.some((r) => r.name === 'account-rebind-cleared-by-new-seed'),
        ).toBe(true);
        expect(V.merge.find((m) => m.name === 'restored-elsewhere')!.merged.prompt_kept_after_delete).toBe(false);
        // 设置记录（保留天数）：有正例、合并、反例
        expect(names(V.records)).toEqual(expect.arrayContaining(['settings-retention', 'settings-empty']));
        expect(V.records.find((r) => r.name === 'settings-retention')!.record_type).toBe(3);
        expect(names(V.merge)).toEqual(expect.arrayContaining(['settings-retention']));
        expect(V.negative.recovery_keys.some((c) => c.valid_as_vault_recovery_key)).toBe(true);
    });
});

describe('派生', () => {
    for (const root of V.derivation.root_keys) {
        it(`根密钥 ${root.name}：条目密钥、根签名种子和公钥`, () => {
            const key = hex(root.root_key_hex);
            expect(toHex(hkdfLabel(key, 'otp-item'))).toBe(root.item_key_hex);
            expect(toHex(hkdfLabel(key, 'otp-sign'))).toBe(root.sign_seed_hex);
            expect(toHex(ed25519Public(hex(root.sign_seed_hex)))).toBe(root.sign_public_key_hex);
        });
    }
    for (const recovery of V.derivation.recovery_keys) {
        it(`恢复密钥 ${recovery.name}：显示字符串（带区分的校验和）、恢复 KEK、恢复签名种子和公钥`, () => {
            const key = hex(recovery.recovery_key_hex);
            expect(toHex(otpChecksum(key))).toBe(recovery.checksum_hex);
            expect(recoveryDisplay(key, otpChecksum(key))).toBe(recovery.display);
            expect(parseOtpRecovery(recovery.display).equals(key)).toBe(true);
            expect(toHex(hkdfLabel(key, 'otp-recovery-kek'))).toBe(recovery.kek_hex);
            expect(toHex(hkdfLabel(key, 'otp-recovery-sign'))).toBe(recovery.sign_seed_hex);
            expect(toHex(ed25519Public(hex(recovery.sign_seed_hex)))).toBe(recovery.sign_public_key_hex);
        });
    }
    for (const v of V.recovery_key_inputs) {
        it(`恢复密钥的宽松写法 ${v.name}：${v.note}`, () => {
            expect(toHex(parseOtpRecovery(v.input))).toBe(v.key_hex);
        });
    }
});

describe('记录：字段 → 记录字节（含填充）→ 信封', () => {
    for (const v of V.records) {
        it(`${v.name}：${v.note}`, () => {
            const encoded = encodeRecord(recordFromJson(v.record_type, v.fields));
            expect(toHex(encoded)).toBe(v.record_hex);
            expect(encoded.length).toBe(v.record_bytes);
            expect(v.content_bytes + v.padding_bytes).toBe(v.record_bytes);
            expect(encoded[v.content_bytes]).toBe(0x80);
            expect(v.padding_bytes).toBeGreaterThanOrEqual(1);
            expect(v.padding_bytes).toBeLessThanOrEqual(256);

            const parsed = parseRecord(hex(v.record_hex));
            expect(parsed.type).toBe(v.record_type);
            expect(fieldsToJson(parsed.fields)).toEqual(fieldsToJson(v.fields.map(fieldFromJson)));
            expect(toHex(encodeRecord(parsed))).toBe(v.record_hex);
            expect(isDeleted(parsed)).toBe(v.deleted);
            expect(needsRebind(parsed)).toBe(v.needs_rebind);
            v.fields.forEach(checkFieldReading);

            expect(v.envelope.kind).toBe(8);
            expect(v.envelope.key_hex).toBe(mainRoot.item_key_hex);
            expect(v.envelope.aad.item_id).toBe(v.item_id);
            expect(buildAad(8, v.envelope.aad)).toBe(v.envelope.aad_utf8);
            expect(toHex(sealJson(v.envelope, encoded))).toBe(v.envelope.envelope_hex);
            expect(toHex(openJson(v.envelope))).toBe(v.record_hex);
        });
    }
});

describe('合并：两份记录 → 合并结果', () => {
    for (const v of V.merge) {
        it(`${v.name}：${v.note}`, () => {
            const local = parseRecord(hex(v.local.record_hex));
            const remote = parseRecord(hex(v.remote.record_hex));
            for (const side of [v.local, v.remote]) {
                expect(toHex(encodeRecord(recordFromJson(v.record_type, side.fields)))).toBe(side.record_hex);
                expect(buildAad(8, side.envelope.aad)).toBe(side.envelope.aad_utf8);
                expect(toHex(sealJson(side.envelope, hex(side.record_hex)))).toBe(side.envelope.envelope_hex);
                expect(toHex(openJson(side.envelope))).toBe(side.record_hex);
            }
            expect(isDeleted(local)).toBe(v.local.deleted);
            expect(isDeleted(remote)).toBe(v.remote.deleted);

            // 与顺序无关
            for (const merged of [mergeRecords(local, remote), mergeRecords(remote, local)]) {
                expect(toHex(encodeRecord(merged))).toBe(v.merged.record_hex);
                expect(isDeleted(merged)).toBe(v.merged.deleted);
                expect(promptKeptAfterDelete(local, remote, merged)).toBe(v.merged.prompt_kept_after_delete);
            }
            expect(fieldsToJson(parseRecord(hex(v.merged.record_hex)).fields)).toEqual(
                fieldsToJson(v.merged.fields.map(fieldFromJson)),
            );
            v.merged.fields.forEach(checkFieldReading);
            expect(v.merged.version).toBe(v.remote.version + 1);
        });
    }

    it('删了又改：合并结果里的删除时间原样保留，只是推出来不算删除', () => {
        const v = V.merge.find((m) => m.name === 'deleted-then-edited')!;
        const deletedAt = (fields: FieldJson[]): FieldJson | undefined => fields.find((f) => f.tag === 10);
        expect(deletedAt(v.merged.fields)).toEqual(deletedAt(v.local.fields));
        expect([v.local.deleted, v.remote.deleted, v.merged.deleted]).toEqual([true, false, false]);
    });
});

describe('三方合并：按任何顺序合并，结果都一样', () => {
    const orders = [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
    ] as const;
    for (const v of V.merge_three_way) {
        it(`${v.name}：${v.note}`, () => {
            expect(v.inputs.map((i) => i.label)).toEqual(['a', 'b', 'c']);
            const records = v.inputs.map((input) => {
                expect(toHex(openJson(input.envelope))).toBe(input.record_hex);
                const record = parseRecord(hex(input.record_hex));
                expect(isDeleted(record)).toBe(input.deleted);
                return record;
            });
            for (const [x, y, z] of orders) {
                const merged = mergeRecords(mergeRecords(records[x]!, records[y]!), records[z]!);
                expect(toHex(encodeRecord(merged)), `${x}${y}${z}`).toBe(v.merged.record_hex);
                expect(isDeleted(merged)).toBe(v.merged.deleted);
            }
            // 右结合也一样
            const rightFirst = mergeRecords(records[0]!, mergeRecords(records[1]!, records[2]!));
            expect(toHex(encodeRecord(rightFirst))).toBe(v.merged.record_hex);
        });
    }
});

describe('换密钥（rekey）和恢复密钥槽', () => {
    const r = V.rekey;

    it('换密钥前后的两套密钥和派生结果对得上', () => {
        expect(r.before.root_key_hex).toBe(mainRoot.root_key_hex);
        expect(r.after.root_key_hex).toBe(rekeyedRoot.root_key_hex);
        expect(r.before.recovery_key_hex).toBe(mainRecovery.recovery_key_hex);
        expect(r.after.recovery_key_hex).toBe(rekeyedRecovery.recovery_key_hex);
        for (const set of [r.before, r.after]) {
            const root = hex(set.root_key_hex);
            const recovery = hex(set.recovery_key_hex);
            expect(toHex(hkdfLabel(root, 'otp-item'))).toBe(set.item_key_hex);
            expect(toHex(ed25519Public(hkdfLabel(root, 'otp-sign')))).toBe(set.root_sign_public_key_hex);
            expect(toHex(hkdfLabel(recovery, 'otp-recovery-kek'))).toBe(set.recovery_kek_hex);
            expect(toHex(ed25519Public(hkdfLabel(recovery, 'otp-recovery-sign')))).toBe(
                set.recovery_sign_public_key_hex,
            );
        }
    });

    for (const [label, set] of [
        ['before', r.before],
        ['after', r.after],
    ] as const) {
        it(`恢复密钥槽（种类 9）：${label}`, () => {
            const slot = set.recovery_slot;
            expect(slot.key_hex).toBe(set.recovery_kek_hex);
            expect(slot.aad).toEqual({ otp_id: r.otp_id, item_id: 'recovery', version: null });
            expect(buildAad(9, slot.aad)).toBe(slot.aad_utf8);
            const envelope = sealJson(slot, hex(set.root_key_hex));
            expect(toHex(envelope)).toBe(slot.envelope_hex);
            expect(envelope.toString('base64url')).toBe(slot.envelope_base64url);
            expect(toHex(openJson(slot))).toBe(set.root_key_hex);
        });
    }

    it('旧恢复密钥解不开新槽，新恢复密钥解不开旧槽', () => {
        const slotAad = { otp_id: r.otp_id, item_id: 'recovery', version: null };
        expect(() =>
            openEnvelope(9, hex(r.before.recovery_kek_hex), hex(r.after.recovery_slot.envelope_hex), slotAad),
        ).toThrow();
        expect(() =>
            openEnvelope(9, hex(r.after.recovery_kek_hex), hex(r.before.recovery_slot.envelope_hex), slotAad),
        ).toThrow();
    });

    for (const item of r.items) {
        it(`条目 ${item.name}：${item.note}`, () => {
            expect(item.before.envelope.key_hex).toBe(r.before.item_key_hex);
            expect(item.after.envelope.key_hex).toBe(r.after.item_key_hex);
            expect(item.after.version).toBe(item.before.version + 1);
            for (const side of [item.before, item.after]) {
                expect(side.envelope.aad).toEqual({ otp_id: r.otp_id, item_id: item.item_id, version: side.version });
                expect(toHex(encodeRecord(recordFromJson(1, side.fields)))).toBe(side.record_hex);
                expect(toHex(sealJson(side.envelope, hex(side.record_hex)))).toBe(side.envelope.envelope_hex);
                expect(toHex(openJson(side.envelope))).toBe(side.record_hex);
                const record = parseRecord(hex(side.record_hex));
                expect(isDeleted(record)).toBe(side.deleted);
                expect(needsRebind(record)).toBe(side.needs_rebind);
            }
            const crossed = { ...item.before.envelope, key_hex: r.after.item_key_hex };
            expect(() => openJson(crossed)).toThrow();
            const rebind = (fields: FieldJson[]): number | undefined => fields.find((f) => f.tag === 11)?.value_int;
            expect(rebind(item.before.fields)).toBeUndefined();
            if (item.before.deleted) {
                // App 自动写入不碰算删除的条目：字段完全不变，只换版本号
                expect(item.after.fields).toEqual(item.before.fields);
                expect(item.after.deleted).toBe(true);
            } else {
                expect(item.after.needs_rebind).toBe(rebind(item.after.fields) === 1);
            }
        });
    }

    it('换密钥覆盖了三种条目：只重新加密、标成建议重新绑定、在「最近删除」里', () => {
        const kinds = r.items.map((i) => [i.before.deleted, i.after.needs_rebind]);
        expect(kinds).toEqual(
            expect.arrayContaining([
                [false, false],
                [false, true],
                [true, false],
            ]),
        );
    });

    it('条目清单的摘要', () => {
        const joined = itemListJoined(
            r.items.map((i) => ({
                id: i.item_id,
                version: i.after.version,
                envelope: hex(i.after.envelope.envelope_hex),
            })),
        );
        expect(toHex(joined)).toBe(r.item_list.joined_hex);
        expect(joined.length).toBe(76 * r.items.length);
        expect(toHex(sha256(joined))).toBe(r.item_list.digest_hex);
        const sorted = [...r.item_list.entries].sort((a, b) => (a.item_id < b.item_id ? -1 : 1));
        expect(r.item_list.entries).toEqual(sorted);
    });
});

describe('签名：每种用途的消息（含内容的哈希）→ 签名', () => {
    const seeds: Record<string, string> = {
        root: mainRoot.sign_seed_hex,
        recovery: mainRecovery.sign_seed_hex,
        old_root: mainRoot.sign_seed_hex,
        new_root: rekeyedRoot.sign_seed_hex,
        new_recovery: rekeyedRecovery.sign_seed_hex,
    };
    const r = V.rekey;
    const expectedContent: Record<string, string[] | null> = {
        enable: [
            r.before.root_sign_public_key_hex,
            r.before.recovery_sign_public_key_hex,
            r.before.recovery_slot.envelope_hex,
        ],
        rekey: [
            r.after.root_sign_public_key_hex,
            r.after.recovery_sign_public_key_hex,
            r.after.recovery_slot.envelope_hex,
            toHex(
                sha256(
                    itemListJoined(
                        r.items.map((i) => ({
                            id: i.item_id,
                            version: i.after.version,
                            envelope: hex(i.after.envelope.envelope_hex),
                        })),
                    ),
                ),
            ),
        ],
        unlock: null,
        recovery: null,
        disable: null,
    };

    for (const v of V.signatures) {
        it(v.name, () => {
            const expected = expectedContent[v.purpose];
            expect(v.content_parts.map((p) => p.hex)).toEqual(expected ?? []);
            const content = expected === null || expected === undefined ? null : hex(expected.join(''));
            expect(content === null ? null : toHex(content)).toBe(v.content_hex);
            expect(content === null ? '' : toHex(sha256(content))).toBe(v.content_sha256);
            const message = signMessage(v.purpose, v.otp_id, v.challenge, content);
            expect(message).toBe(v.message_utf8);
            expect(toHex(text(message))).toBe(v.message_hex);
            expect(v.seed_hex).toBe(seeds[v.signer]);
            expect(toHex(ed25519Public(hex(v.seed_hex)))).toBe(v.public_key_hex);
            expect(toHex(ed25519Sign(hex(v.seed_hex), text(message)))).toBe(v.signature_hex);
            expect(ed25519Verify(hex(v.public_key_hex), text(message), hex(v.signature_hex))).toBe(true);
        });
    }

    it('rekey 由旧根签名、新根签名、新恢复签名各签一次同一条消息', () => {
        const rekey = V.signatures.filter((s) => s.purpose === 'rekey');
        expect(rekey.map((s) => s.signer).sort()).toEqual(['new_recovery', 'new_root', 'old_root']);
        expect(new Set(rekey.map((s) => s.message_utf8)).size).toBe(1);
    });
});

describe('换手机', () => {
    const t = V.transfer;

    it('两对临时密钥、二维码', () => {
        expect(toHex(x25519Public(hex(t.esk_n_hex)))).toBe(t.epk_n_hex);
        expect(toHex(x25519Public(hex(t.esk_o_hex)))).toBe(t.epk_o_hex);
        expect(t.qr_payload_hex).toBe(t.epk_n_hex + t.s_hex);
        expect(hex(t.qr_payload_hex).toString('base64url')).toBe(t.qr_payload_base64url);
        expect(t.qr_payload_base64url).toHaveLength(86);
        expect(t.qr_string).toBe(
            `securenote-otp-transfer:1:${t.instance_id}:${t.transfer_id}:${t.qr_payload_base64url}`,
        );
        const scanned = parseQr(t.qr_string);
        expect(scanned.instanceId).toBe(t.instance_id);
        expect(scanned.transferId).toBe(t.transfer_id);
        expect(toHex(scanned.epkN)).toBe(t.epk_n_hex);
        expect(toHex(scanned.s)).toBe(t.s_hex);
    });

    it('旧手机：共享值、k、中转内容', () => {
        const shared = x25519Agree(hex(t.esk_o_hex), hex(t.epk_n_hex));
        expect(toHex(shared)).toBe(t.shared_hex);
        expect(toHex(x25519Ladder(hex(t.esk_o_hex), hex(t.epk_n_hex)))).toBe(t.shared_hex);
        const info = Buffer.concat([text('securenote/v1/otp-transfer'), hex(t.epk_n_hex), hex(t.epk_o_hex)]);
        expect(toHex(info)).toBe(t.hkdf_info_hex);
        expect(t.hkdf_salt_hex).toBe(t.s_hex);
        const k = hkdf(shared, hex(t.s_hex), info);
        expect(toHex(k)).toBe(t.k_hex);
        expect(t.envelope.key_hex).toBe(t.k_hex);
        expect(t.envelope.aad).toEqual({ otp_id: t.otp_id, item_id: t.transfer_id, version: null });
        expect(buildAad(10, t.envelope.aad)).toBe(t.envelope.aad_utf8);
        const envelope = sealJson(t.envelope, hex(t.root_key_hex));
        expect(toHex(envelope)).toBe(t.envelope.envelope_hex);
        expect(envelope.toString('base64url')).toBe(t.envelope.envelope_base64url);
        const content = Buffer.concat([hex(t.epk_o_hex), envelope]);
        expect(toHex(content)).toBe(t.transfer_content_hex);
        expect(content.toString('base64url')).toBe(t.transfer_content_base64url);
    });

    it('新手机：取走中转内容，解出根密钥，核对根签名公钥', () => {
        const scanned = parseQr(t.qr_string);
        const content = hex(t.transfer_content_hex);
        const epkO = content.subarray(0, 32);
        const shared = x25519Agree(hex(t.esk_n_hex), epkO);
        expect(toHex(shared)).toBe(t.shared_hex);
        const k = hkdf(shared, scanned.s, Buffer.concat([text('securenote/v1/otp-transfer'), scanned.epkN, epkO]));
        const root = openEnvelope(10, k, content.subarray(32), {
            otp_id: t.otp_id,
            item_id: t.transfer_id,
            version: null,
        });
        expect(toHex(root)).toBe(t.root_key_hex);
        expect(toHex(ed25519Public(hkdfLabel(root, 'otp-sign')))).toBe(t.root_sign_public_key_hex);
        expect(t.root_sign_public_key_hex).toBe(mainRoot.sign_public_key_hex);
    });
});

describe('TOTP', () => {
    // RFC 6238 附录 B 的表，再写一遍（不信任 JSON 里的期望值）
    const RFC6238: Array<[number, string, string, string]> = [
        [59, '94287082', '46119246', '90693936'],
        [1111111109, '07081804', '68084774', '25091201'],
        [1111111111, '14050471', '67062674', '99943326'],
        [1234567890, '89005924', '91819424', '93441116'],
        [2000000000, '69279037', '90698825', '38618901'],
        [20000000000, '65353130', '77737706', '47863826'],
    ];
    const RFC_SEEDS = [
        '12345678901234567890',
        '12345678901234567890123456789012',
        '1234567890123456789012345678901234567890123456789012345678901234',
    ];

    it('RFC 6238 附录 B 的 18 个全部在，种子按勘误 2866', () => {
        const expected = RFC6238.flatMap(([time, ...codes]) =>
            codes.map((code, i) => ({ time, alg: i + 1, code, seed: RFC_SEEDS[i] })),
        );
        const actual = V.totp.rfc6238_appendix_b.map((v) => ({
            time: v.unix_time,
            alg: v.algorithm_id,
            code: v.code,
            seed: v.seed_ascii,
        }));
        expect(actual).toEqual(expected);
        for (const v of V.totp.rfc6238_appendix_b) {
            expect(v.digits).toBe(8);
            expect(v.period).toBe(30);
            expect(hex(v.seed_hex).toString('latin1')).toBe(v.seed_ascii);
        }
    });

    for (const v of [...V.totp.rfc6238_appendix_b, ...V.totp.extra]) {
        it(v.name, () => {
            const seed = hex(v.seed_hex);
            const result = totp(v.algorithm_id, v.digits, v.period, seed, v.unix_time);
            expect(toHex(result.counter)).toBe(v.counter_hex);
            expect(toHex(result.mac)).toBe(v.hmac_hex);
            expect(result.offset).toBe(v.offset);
            expect(result.code).toBe(v.code);
            expect(v.algorithm).toBe(['SHA1', 'SHA256', 'SHA512'][v.algorithm_id - 1]);
            // 参数字段的值：算法 ‖ 位数 ‖ 周期（2 字节大端）‖ 种子
            const params = Buffer.concat([
                Buffer.from([v.algorithm_id, v.digits, v.period >> 8, v.period & 0xff]),
                seed,
            ]);
            expect(toHex(params)).toBe(v.params_value_hex);
            expect(KNOWN_FIELDS[1]!.valid(params)).toBe(true);
        });
    }

    it('计数器为 0 时与 RFC 4226 附录 D 的第 0 个 HOTP 值一致', () => {
        const v = V.totp.extra.find(
            (t) => t.counter_hex === '0000000000000000' && t.algorithm_id === 1 && t.digits === 6,
        )!;
        expect(v.seed_ascii).toBe('12345678901234567890');
        expect(v.code).toBe('755224');
    });
});

describe('附加认证数据', () => {
    for (const v of V.aad.valid) {
        it(`拼出 ${v.name}`, () => {
            expect(buildAad(v.kind, v.aad)).toBe(v.aad_utf8);
            expect(toHex(text(v.aad_utf8))).toBe(v.aad_hex);
        });
    }
    for (const v of V.aad.invalid) {
        it(`拒绝 ${v.name}`, () => {
            expect(() => buildAad(v.kind, v.aad)).toThrow();
        });
    }
});

describe('反例', () => {
    describe('信封：先确认基准能解开，再确认反例全部失败', () => {
        for (const base of V.negative.envelope_bases) {
            it(`基准 ${base.name}`, () => {
                expect(buildAad(base.kind, base.aad)).toBe(base.aad_utf8);
                expect(toHex(openEnvelope(base.kind, hex(base.key_hex), hex(base.envelope_hex), base.aad))).toBe(
                    base.plaintext_hex,
                );
            });
        }
        for (const c of V.negative.envelope_cases) {
            it(`${c.name}：${c.note}`, () => {
                expect(V.negative.envelope_bases.some((b) => b.name === c.base)).toBe(true);
                expect(buildAad(c.kind, c.aad)).toBe(c.aad_utf8);
                expect(() => openEnvelope(c.kind, hex(c.key_hex), hex(c.envelope_hex), c.aad)).toThrow();
            });
        }
    });

    describe('不规范的记录：信封能解开，记录解析必须报错', () => {
        const e = V.negative.record_envelope;
        it('信封的附加认证数据', () => {
            expect(buildAad(e.kind, e.aad)).toBe(e.aad_utf8);
        });
        for (const c of V.negative.records) {
            it(`${c.name}：${c.note}`, () => {
                const bytes = hex(c.record_hex);
                expect(bytes.length).toBe(c.record_bytes);
                const envelope = sealEnvelope(e.kind, hex(e.key_hex), hex(c.nonce_hex), bytes, e.aad);
                expect(toHex(envelope)).toBe(c.envelope_hex);
                expect(openEnvelope(e.kind, hex(e.key_hex), envelope, e.aad).equals(bytes)).toBe(true);
                expect(() => parseRecord(bytes)).toThrow();
            });
        }
    });

    describe('不能合并的两份记录', () => {
        for (const c of V.negative.merge) {
            it(`${c.name}：${c.note}`, () => {
                expect(toHex(openJson(c.local.envelope))).toBe(c.local.record_hex);
                expect(toHex(openJson(c.remote.envelope))).toBe(c.remote.record_hex);
                const local = parseRecord(hex(c.local.record_hex));
                expect(() => mergeRecords(local, parseRecord(hex(c.remote.record_hex)))).toThrow();
            });
        }
        it('格式版本不同的两份，合并函数本身也报错', () => {
            const local = parseRecord(hex(V.negative.merge[0]!.local.record_hex));
            expect(() => mergeRecords(local, { ...local, version: 2 })).toThrow();
        });
    });

    describe('恢复密钥：解析必须失败', () => {
        for (const c of V.negative.recovery_keys) {
            it(`${c.name}：${c.note}`, () => {
                expect(() => parseOtpRecovery(c.input)).toThrow();
                expect(validAsVaultRecovery(c.input)).toBe(c.valid_as_vault_recovery_key);
            });
        }
        it('私密笔记本的写法就是同一个 32 字节按第 4.1 节算校验和', () => {
            const vault = V.negative.recovery_keys.find((c) => c.name === 'vault-recovery-key')!;
            const key = hex(mainRecovery.recovery_key_hex);
            expect(vault.input).toBe(recoveryDisplay(key, vaultChecksum(key)));
        });
    });

    describe('X25519 的小阶点：共享值全零，两边都必须中止', () => {
        const t = V.transfer;
        for (const c of V.negative.x25519_low_order) {
            it(c.name, () => {
                expect(c.shared_hex).toBe('00'.repeat(32));
                expect(toHex(x25519Ladder(hex(c.private_key_hex), hex(c.public_key_hex)))).toBe(c.shared_hex);
                expect(() => x25519Agree(hex(c.private_key_hex), hex(c.public_key_hex))).toThrow();
                if (c.side === 'old_phone') {
                    // 二维码本身格式正确，扫出来的 epk_N 就是这个点
                    expect(c.private_key_hex).toBe(t.esk_o_hex);
                    const scanned = parseQr(c.qr_string!);
                    expect(toHex(scanned.epkN)).toBe(c.public_key_hex);
                    expect(() => x25519Agree(hex(t.esk_o_hex), scanned.epkN)).toThrow();
                } else {
                    expect(c.side).toBe('new_phone');
                    expect(c.private_key_hex).toBe(t.esk_n_hex);
                    const content = hex(c.transfer_content_hex!);
                    expect(toHex(content.subarray(0, 32))).toBe(c.public_key_hex);
                    expect(toHex(content.subarray(32))).toBe(t.envelope.envelope_hex);
                    expect(() => x25519Agree(hex(t.esk_n_hex), content.subarray(0, 32))).toThrow();
                }
            });
        }
    });

    describe('二维码：解析必须报错', () => {
        for (const c of V.negative.transfer_qr) {
            it(`${c.name}：${c.note}`, () => {
                expect(() => parseQr(c.qr_string)).toThrow();
            });
        }
        it('填充位不为 0 的写法，宽松的解码器会解出同样的字节', () => {
            const c = V.negative.transfer_qr.find((q) => q.name === 'payload-nonzero-padding-bits')!;
            expect(toHex(Buffer.from(c.qr_string.split(':')[4]!, 'base64url'))).toBe(V.transfer.qr_payload_hex);
        });
    });

    describe('签名：验证必须失败', () => {
        for (const c of V.negative.signatures) {
            it(`${c.name}：${c.note}`, () => {
                expect(ed25519Verify(hex(c.public_key_hex), text(c.message_utf8), hex(c.signature_hex))).toBe(false);
            });
        }

        it('S + L：宽松的验证等式照样成立，S 换回 mod L 就是原来那个合法的签名', () => {
            const c = V.negative.signatures.find((s) => s.name === 's-plus-l')!;
            const original = V.signatures.find((s) => s.name === c.based_on)!;
            const signature = hex(c.signature_hex);
            expect(littleEndian(signature.subarray(32))).toBeGreaterThanOrEqual(L);
            expect(laxEquationHolds(hex(c.public_key_hex), text(c.message_utf8), signature)).toBe(true);
            const reduced = Buffer.concat([
                signature.subarray(0, 32),
                toLittleEndian(littleEndian(signature.subarray(32)) % L),
            ]);
            expect(toHex(reduced)).toBe(original.signature_hex);
        });

        it('换掉 rekey 里一条条目的信封：消息里的条目清单摘要跟着变，原来的签名验不过', () => {
            const c = V.negative.signatures.find((s) => s.name === 'rekey-item-envelope-replaced')!;
            const original = V.signatures.find((s) => s.name === c.based_on)!;
            const r = V.rekey;
            const marked = r.items.find((i) => i.name === 'marked-rebind')!;
            const tampered = itemListJoined(
                r.items.map((i) => ({
                    id: i.item_id,
                    version: i.after.version,
                    envelope: hex((i === marked ? i.before : i.after).envelope.envelope_hex),
                })),
            );
            const content = Buffer.concat([
                hex(r.after.root_sign_public_key_hex),
                hex(r.after.recovery_sign_public_key_hex),
                hex(r.after.recovery_slot.envelope_hex),
                sha256(tampered),
            ]);
            expect(signMessage('rekey', original.otp_id, original.challenge, content)).toBe(c.message_utf8);
            expect(c.signature_hex).toBe(original.signature_hex);
            expect(ed25519Verify(hex(c.public_key_hex), text(c.message_utf8), hex(c.signature_hex))).toBe(false);
        });

        it('小阶公钥：宽松的验证等式照样成立', () => {
            const c = V.negative.signatures.find((s) => s.name === 'small-order-public-key')!;
            expect(isSmallOrder(hex(c.public_key_hex))).toBe(true);
            expect(laxEquationHolds(hex(c.public_key_hex), text(c.message_utf8), hex(c.signature_hex))).toBe(true);
        });

        for (const c of V.negative.ed25519_small_order_public_keys) {
            it(`小阶的签名公钥 ${c.name}：${c.note}`, () => {
                const point = decodePoint(hex(c.public_key_hex));
                expect(point).not.toBeNull();
                expect(encodePoint(point!)).toBe(c.public_key_hex);
                expect(isSmallOrder(hex(c.public_key_hex))).toBe(true);
            });
        }

        it('8 个小阶点互不相同，正常的公钥不是小阶点', () => {
            expect(new Set(V.negative.ed25519_small_order_public_keys.map((c) => c.public_key_hex)).size).toBe(8);
            for (const v of V.signatures) expect(isSmallOrder(hex(v.public_key_hex)), v.name).toBe(false);
        });

        for (const c of V.negative.sign_messages) {
            it(`拼签名消息时拒绝 ${c.name}：${c.note}`, () => {
                const content = c.content_hex === null ? null : hex(c.content_hex);
                expect(() => signMessage(c.purpose, c.otp_id, c.challenge, content)).toThrow();
            });
        }
    });
});
