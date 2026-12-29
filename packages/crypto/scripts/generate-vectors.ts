// 生成跨端共用的测试向量（docs/06-crypto-spec.md 第 8 节），写到 packages/shared/vectors/。
//
// 运行：yarn workspace @securenote/crypto vectors
//
// 向量里的密钥、nonce、盐都是由固定的标签算出来的（SHA-256），所以每次运行的结果完全相同，
// 重新生成后 git diff 应当是空的。它们只是测试数据，不能用在任何真实的地方。
//
// 这个脚本是唯一会用到 src/internal/ 里「指定 nonce」函数的非测试代码。
// 测试（test/ 下的各个 *.test.ts）只读生成好的 JSON，不引用这个脚本。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    argon2id,
    CHUNK_CIPHER_BYTES,
    CHUNK_PLAIN_BYTES,
    CHUNK_TAG_BYTES,
    chunkCount,
    cipherSize,
    decryptBytes,
    decryptChunk,
    DEFAULT_KDF_PARAMS,
    derivePrfKek,
    deriveRecoveryKeys,
    deriveVaultPasswordKeys,
    encryptBytes,
    ENVELOPE_KIND,
    type EnvelopeAad,
    type EnvelopeKind,
    formatRecoveryKey,
    HKDF_INFO_PREFIX,
    hkdfSha256,
    type KdfParams,
    LOGIN_AUTH_LABEL,
    NONCE_PREFIX_BYTES,
    openEnvelope,
    parseRecoveryKey,
    plainSize,
    PRF_KEK_LABEL,
    RECOVERY_AUTH_LABEL,
    RECOVERY_KEK_LABEL,
    toBase64Url,
    unwrapVaultKey,
    VAULT_AUTH_LABEL,
    VAULT_KEK_LABEL,
} from '../src';
import { encodeEnvelopeAad } from '../src/envelope-format';
import { sealEnvelopeWithNonce } from '../src/internal/envelope';

const VECTORS_DIR = fileURLToPath(new URL('../../shared/vectors/', import.meta.url));

// ---------------------------------------------------------------- 工具

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');
const sha256 = (bytes: Uint8Array): Uint8Array<ArrayBuffer> =>
    new Uint8Array(createHash('sha256').update(bytes).digest());
const sha256Hex = (bytes: Uint8Array): string => toHex(sha256(bytes));

/** 由标签算出固定的测试字节（最多 32 字节）。 */
function fixedBytes(label: string, length: number): Uint8Array<ArrayBuffer> {
    if (length > 32) throw new Error('fixedBytes 最多给 32 字节');
    return sha256(utf8(`securenote test vector|${label}`)).slice(0, length);
}

const fixedKey = (label: string): Uint8Array<ArrayBuffer> => fixedBytes(`key|${label}`, 32);
const fixedNonce = (label: string): Uint8Array<ArrayBuffer> => fixedBytes(`nonce|${label}`, 24);

function check(condition: boolean, message: string): asserts condition {
    if (!condition) throw new Error(`生成向量时自检失败：${message}`);
}

async function mustFail(what: string, run: () => Promise<unknown>): Promise<void> {
    let failed = false;
    try {
        await run();
    } catch {
        failed = true;
    }
    check(failed, `${what} 本应失败`);
}

/**
 * 写出 JSON。格式与 Prettier 对 .json 的结果一致（4 空格缩进，对象逐行展开），
 * 前提是向量里不出现「元素是数字或字符串的数组」：那种数组 Prettier 会并成一行。
 *
 * 不间断空格和全角空格写成转义序列：它们在编辑器里与普通空格分不出来，原样写进文件很容易被人改坏。
 */
function writeJson(name: string, value: unknown): void {
    const text = JSON.stringify(value, null, 4).replaceAll('\u00a0', '\\u00a0').replaceAll('\u3000', '\\u3000');
    writeFileSync(`${VECTORS_DIR}${name}`, `${text}\n`);
}

/** 按规则生成的明文：第 i 个字节（从 0 数）= (i + floor(i / 251)) mod 256。 */
function patternBytes(length: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = (i + Math.floor(i / 251)) & 0xff;
    return bytes;
}

// ---------------------------------------------------------------- 共用的测试数据

const INSTANCE_ID = '6f1c2a94-3b7e-4d21-9c58-0a4e7b9d2f13';
const OTHER_INSTANCE_ID = 'c0ffee00-1234-4abc-8def-0123456789ab';
const VK_ID = '2b9d6c1e-8f40-4a73-b5d2-7e1f3a9c0d64';
const OTHER_VK_ID = '9a8b7c6d-5e4f-4321-a0b1-c2d3e4f5a6b7';
const NOTE_A = '11111111-aaaa-4bbb-8ccc-000000000001';
const NOTE_B = '11111111-aaaa-4bbb-8ccc-000000000002';
const FOLDER_A = '22222222-aaaa-4bbb-8ccc-000000000001';
const ATTACHMENT_A = '33333333-aaaa-4bbb-8ccc-000000000001';
const ATTACHMENT_B = '33333333-aaaa-4bbb-8ccc-000000000002';
const SLOT_PASSWORD = '44444444-aaaa-4bbb-8ccc-000000000001';
const SLOT_RECOVERY = '44444444-aaaa-4bbb-8ccc-000000000002';
const SLOT_PASSKEY = '44444444-aaaa-4bbb-8ccc-000000000003';

const KIND_NAMES: Record<EnvelopeKind, string> = {
    1: 'keyslot',
    2: 'wrapped_dek',
    3: 'note_meta',
    4: 'note_content',
    5: 'folder_meta',
    6: 'attachment_meta',
    7: 'thumbnail',
};

const ENVELOPE_FORMAT = {
    layout: '信封 = 魔数（2 字节）‖ 版本（1 字节）‖ 种类编号（1 字节）‖ nonce（24 字节）‖ 密文 ‖ 认证标签（16 字节）',
    magic_hex: '534e',
    version: 1,
    nonce_bytes: 24,
    tag_bytes: 16,
    cipher: 'XChaCha20-Poly1305（IETF）',
    kinds: {
        keyslot: 1,
        wrapped_dek: 2,
        note_meta: 3,
        note_content: 4,
        folder_meta: 5,
        attachment_meta: 6,
        thumbnail: 7,
    },
    aad_template: 'securenote/v1|<kind>|<instance_id>|<vk_id>|<item_id>|<revision>',
    aad_revision:
        '只有种类 4（笔记正文）带修订号，写成不带前导零的十进制；其它种类这一段是空串，末尾的 "|" 保留。向量里 aad.revision 为 null 表示留空',
};

const ENCODING_NOTE =
    '*_hex 是小写十六进制；*_base64url 是同一段字节的无填充 Base64URL（接口和数据库里用的写法）；*_utf8 是同一段字节按 UTF-8 解出的文本';

const PROVENANCE =
    '由 packages/crypto/scripts/generate-vectors.ts 用 Web 端的实现（libsodium-wrappers-sumo 加 WebCrypto）生成。M6 阶段 1 入库的这一版另用一个与它无关的 Go 程序（golang.org/x/crypto 的 chacha20poly1305、argon2、hkdf，信封、Base32 和分块按规范另写一遍）逐条核对一致；那个程序是一次性的验证代码，不入库，重新生成向量后需要再核对。密钥、nonce、盐都由固定标签的 SHA-256 得出，只是测试数据。';

function aadJson(aad: EnvelopeAad): Record<string, unknown> {
    return {
        instance_id: aad.instanceId,
        vk_id: aad.vkId,
        item_id: aad.itemId,
        revision: aad.revision ?? null,
    };
}

const aadText = (kind: EnvelopeKind, aad: EnvelopeAad): string =>
    new TextDecoder().decode(encodeEnvelopeAad(kind, aad));

// ---------------------------------------------------------------- kdf.json：补上各标签的 HKDF 输出

const HKDF_LABELS = {
    login_auth: LOGIN_AUTH_LABEL,
    vault_kek: VAULT_KEK_LABEL,
    vault_auth: VAULT_AUTH_LABEL,
    recovery_kek: RECOVERY_KEK_LABEL,
    recovery_auth: RECOVERY_AUTH_LABEL,
    prf_kek: PRF_KEK_LABEL,
} as const;

interface KdfFile {
    conventions: Record<string, string>;
    hkdf_info: Record<string, string>;
    vectors: Array<{ name: string; argon2id_hex: string; login_auth_hex: string }>;
    hkdf_vectors?: unknown;
}

async function generateKdf(): Promise<number> {
    const path = `${VECTORS_DIR}kdf.json`;
    const original = readFileSync(path, 'utf8');
    const file = JSON.parse(original) as KdfFile;
    const vectorsBefore = JSON.stringify(file.vectors);

    for (const [key, label] of Object.entries(HKDF_LABELS)) file.hkdf_info[key] = `${HKDF_INFO_PREFIX}${label}`;
    file.conventions.hkdf_vectors =
        'hkdf_vectors 只验证 HKDF 本身：对每个输入 ikm_hex 都算了 hkdf_info 里全部标签的输出（okm_hex 的键与 hkdf_info 的键对应）。哪个标签配哪种输入见规范第 3 节；前几条的输入就是 vectors 里同名条目的 Argon2id 输出';

    const inputs: Array<{ name: string; note: string; ikm: Uint8Array<ArrayBuffer> }> = [
        ...file.vectors.map((v) => ({
            name: v.name,
            note: `输入是 vectors 里 ${v.name} 的 Argon2id 输出`,
            ikm: new Uint8Array(Buffer.from(v.argon2id_hex, 'hex')),
        })),
        {
            name: 'random-32-a',
            note: '32 字节的随机输入（恢复密钥、PRF 输出都是这种形式）',
            ikm: fixedKey('kdf/random-a'),
        },
        { name: 'random-32-b', note: '另一组 32 字节的随机输入', ikm: fixedKey('kdf/random-b') },
    ];
    const hkdfVectors = [];
    for (const input of inputs) {
        const okm: Record<string, string> = {};
        for (const [key, label] of Object.entries(HKDF_LABELS)) okm[key] = toHex(await hkdfSha256(input.ikm, label));
        hkdfVectors.push({ name: input.name, note: input.note, ikm_hex: toHex(input.ikm), okm_hex: okm });
    }
    for (const v of file.vectors) {
        const derived = hkdfVectors.find((h) => h.name === v.name);
        check(derived?.okm_hex.login_auth === v.login_auth_hex, `kdf.json 里 ${v.name} 的登录认证值与新算的不一致`);
    }
    file.hkdf_vectors = hkdfVectors;

    check(JSON.stringify(file.vectors) === vectorsBefore, 'kdf.json 里已有的条目不应当被改动');
    writeJson('kdf.json', file);
    return hkdfVectors.length;
}

// ---------------------------------------------------------------- envelope.json

interface EnvelopeInput {
    name: string;
    note: string;
    kind: EnvelopeKind;
    key: Uint8Array;
    nonce: Uint8Array;
    aad: EnvelopeAad;
    plaintext: Uint8Array;
    /** 明文是文本（JSON）时为 true，向量里会多给一份 plaintext_utf8 */
    text: boolean;
}

async function envelopeVector(input: EnvelopeInput): Promise<Record<string, unknown>> {
    const envelope = await sealEnvelopeWithNonce(input.kind, input.key, input.nonce, input.plaintext, input.aad);
    const opened = await openEnvelope(input.kind, input.key, envelope, input.aad);
    check(toHex(opened) === toHex(input.plaintext), `${input.name} 解不回原来的明文`);
    const aad = aadText(input.kind, input.aad);
    return {
        name: input.name,
        note: input.note,
        kind: input.kind,
        kind_name: KIND_NAMES[input.kind],
        key_hex: toHex(input.key),
        nonce_hex: toHex(input.nonce),
        aad: aadJson(input.aad),
        aad_utf8: aad,
        aad_hex: toHex(utf8(aad)),
        plaintext_hex: toHex(input.plaintext),
        plaintext_utf8: input.text ? new TextDecoder().decode(input.plaintext) : null,
        ciphertext_and_tag_hex: toHex(envelope.subarray(28)),
        envelope_hex: toHex(envelope),
        envelope_base64url: toBase64Url(envelope),
    };
}

async function generateEnvelope(): Promise<number> {
    const vaultKey = fixedKey('envelope/vault-key');
    const noteDek = fixedKey('envelope/note-dek');
    const folderDek = fixedKey('envelope/folder-dek');
    const attachmentDek = fixedKey('envelope/attachment-dek');
    const base = { instanceId: INSTANCE_ID, vkId: VK_ID };
    const json = (value: unknown): Uint8Array => utf8(JSON.stringify(value));
    const allBytes = new Uint8Array(256).map((_, i) => i);

    const inputs: EnvelopeInput[] = [
        {
            name: 'keyslot',
            note: '种类 1：用 KEK 加密的 Vault Key，条目 id 是密钥槽 id',
            kind: ENVELOPE_KIND.keyslot,
            key: fixedKey('envelope/kek'),
            aad: { ...base, itemId: SLOT_PASSWORD },
            plaintext: vaultKey,
            text: false,
        },
        {
            name: 'wrapped-dek',
            note: '种类 2：用 Vault Key 加密的 DEK，条目 id 是 DEK 所属笔记的 id',
            kind: ENVELOPE_KIND.wrappedDek,
            key: vaultKey,
            aad: { ...base, itemId: NOTE_A },
            plaintext: noteDek,
            text: false,
        },
        {
            name: 'note-meta',
            note: '种类 3：笔记元数据，中文标题',
            kind: ENVELOPE_KIND.noteMeta,
            key: noteDek,
            aad: { ...base, itemId: NOTE_A },
            plaintext: json({ title: '周末购物清单 🛒' }),
            text: true,
        },
        {
            name: 'note-content-markdown',
            note: '种类 4：Markdown 笔记的正文，修订号 1（新建后第一次保存）',
            kind: ENVELOPE_KIND.noteContent,
            key: noteDek,
            aad: { ...base, itemId: NOTE_A, revision: 1 },
            plaintext: json({ format: 'markdown', markdown: '# 周末购物清单\n\n- 牛奶\n- 鸡蛋 × 12\n' }),
            text: true,
        },
        {
            name: 'note-content-rich',
            note: '种类 4：富文本笔记的正文，修订号 42',
            kind: ENVELOPE_KIND.noteContent,
            key: noteDek,
            aad: { ...base, itemId: NOTE_A, revision: 42 },
            plaintext: json({
                format: 'rich',
                doc: {
                    type: 'doc',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '保险箱密码在第 3 页' }] }],
                },
                markdown: '保险箱密码在第 3 页\n',
            }),
            text: true,
        },
        {
            name: 'note-content-revision-zero',
            note: '种类 4：修订号 0，写成 "0" 而不是空串',
            kind: ENVELOPE_KIND.noteContent,
            key: noteDek,
            aad: { ...base, itemId: NOTE_B, revision: 0 },
            plaintext: json({ format: 'markdown', markdown: '' }),
            text: true,
        },
        {
            name: 'note-content-large-revision',
            note: '种类 4：修订号 9007199254740991（2^53 − 1），检查十进制写法没有千分位、没有科学计数法',
            kind: ENVELOPE_KIND.noteContent,
            key: noteDek,
            aad: { ...base, itemId: NOTE_B, revision: Number.MAX_SAFE_INTEGER },
            plaintext: json({ format: 'markdown', markdown: 'x' }),
            text: true,
        },
        {
            name: 'folder-meta',
            note: '种类 5：文件夹元数据',
            kind: ENVELOPE_KIND.folderMeta,
            key: folderDek,
            aad: { ...base, itemId: FOLDER_A },
            plaintext: json({ name: '证件与合同' }),
            text: true,
        },
        {
            name: 'attachment-meta',
            note: '种类 6：附件元数据',
            kind: ENVELOPE_KIND.attachmentMeta,
            key: attachmentDek,
            aad: { ...base, itemId: ATTACHMENT_A },
            plaintext: json({
                name: '护照扫描件.jpg',
                mime: 'image/jpeg',
                size: 3158073,
                width: 4032,
                height: 3024,
                duration: null,
            }),
            text: true,
        },
        {
            name: 'thumbnail',
            note: '种类 7：缩略图。明文是 0x00 到 0xff 共 256 个字节，检查二进制数据原样通过',
            kind: ENVELOPE_KIND.thumbnail,
            key: attachmentDek,
            aad: { ...base, itemId: ATTACHMENT_A },
            plaintext: allBytes,
            text: false,
        },
        {
            name: 'empty-plaintext',
            note: '明文为空：信封只有 44 字节（文件头、nonce、标签）',
            kind: ENVELOPE_KIND.thumbnail,
            key: attachmentDek,
            aad: { ...base, itemId: ATTACHMENT_B },
            plaintext: new Uint8Array(0),
            text: false,
        },
        {
            name: 'other-instance-and-vault-key',
            note: '换一个实例 id 和 Vault Key id，其余与 note-meta 相同（nonce 也相同）：密文和标签都应当不同',
            kind: ENVELOPE_KIND.noteMeta,
            key: noteDek,
            aad: { instanceId: OTHER_INSTANCE_ID, vkId: OTHER_VK_ID, itemId: NOTE_A },
            plaintext: json({ title: '周末购物清单 🛒' }),
            text: true,
        },
    ].map((input) => ({
        ...input,
        // other-instance-and-vault-key 故意与 note-meta 共用 nonce，其余每条各用各的
        nonce: fixedNonce(`envelope/${input.name === 'other-instance-and-vault-key' ? 'note-meta' : input.name}`),
    }));

    const vectors = [];
    for (const input of inputs) vectors.push(await envelopeVector(input));
    writeJson('envelope.json', {
        description:
            '密文信封的测试向量：密钥、nonce、种类、附加认证数据的各字段、明文 → 完整的信封字节。规范见 docs/06-crypto-spec.md 第 5.1、5.2、8 节。TypeScript 和 Dart 的测试读同一份文件。',
        provenance: PROVENANCE,
        conventions: {
            encoding: ENCODING_NOTE,
            aad: 'aad_utf8 是由 kind 和 aad 的各字段按 format.aad_template 拼出的字符串，aad_hex 是它的 UTF-8 字节。实现应当自己从字段拼出来，再与 aad_utf8 比较',
            nonce: '测试里 nonce 用向量给定的值；正式代码里 nonce 只能来自随机数发生器，公开接口不接受 nonce',
            json: '明文是 JSON 的向量给出了确切的字节（plaintext_hex）。键的顺序和空白不属于规范：加密的向量直接用给定的字节，不要自己重新序列化；解密后按 JSON 解析即可',
            how_to_verify:
                '正向：用 key、nonce、附加认证数据加密 plaintext，结果应当等于 ciphertext_and_tag_hex，拼上文件头和 nonce 后等于 envelope_hex。反向：按 kind 和 aad 解开 envelope_hex，应当得到 plaintext_hex',
        },
        format: ENVELOPE_FORMAT,
        vectors,
    });
    return vectors.length;
}

// ---------------------------------------------------------------- keyslot.json

const FLOOR_KDF_PARAMS: KdfParams = { alg: 'argon2id', memory_kib: 32768, iterations: 2, parallelism: 1 };

async function generateKeyslot(): Promise<number> {
    const vectors: Array<Record<string, unknown>> = [];

    async function slotFields(
        label: string,
        kek: Uint8Array,
        vaultKey: Uint8Array,
        aad: { instanceId: string; vkId: string; slotId: string },
    ): Promise<Record<string, unknown>> {
        const envelopeAad = { instanceId: aad.instanceId, vkId: aad.vkId, itemId: aad.slotId };
        const nonce = fixedNonce(`keyslot/${label}`);
        const envelope = await sealEnvelopeWithNonce(ENVELOPE_KIND.keyslot, kek, nonce, vaultKey, envelopeAad);
        const unwrapped = await unwrapVaultKey(kek, envelope, aad);
        check(toHex(unwrapped) === toHex(vaultKey), `${label} 解不回 Vault Key`);
        return {
            kek_hex: toHex(kek),
            nonce_hex: toHex(nonce),
            aad_utf8: aadText(ENVELOPE_KIND.keyslot, envelopeAad),
            envelope_hex: toHex(envelope),
            envelope_base64url: toBase64Url(envelope),
            vault_key_hex: toHex(vaultKey),
        };
    }

    async function passwordSlot(
        name: string,
        note: string,
        password: string,
        kdf: KdfParams,
        vaultKey: Uint8Array,
        aad: { instanceId: string; vkId: string; slotId: string },
    ): Promise<void> {
        const salt = fixedBytes(`keyslot/${name}/salt`, 16);
        const vpKey = await argon2id(password, salt, kdf);
        const kek = await hkdfSha256(vpKey, VAULT_KEK_LABEL);
        const auth = await hkdfSha256(vpKey, VAULT_AUTH_LABEL);
        const derived = await deriveVaultPasswordKeys(password, toBase64Url(salt), kdf);
        check(
            toHex(derived.kek) === toHex(kek) && derived.auth === toBase64Url(auth),
            `${name} 的两条派生路径结果不同`,
        );
        vectors.push({
            name,
            note,
            slot_type: 'password',
            instance_id: aad.instanceId,
            vk_id: aad.vkId,
            slot_id: aad.slotId,
            password,
            password_utf8_hex: toHex(utf8(password)),
            salt_hex: toHex(salt),
            salt_base64url: toBase64Url(salt),
            kdf,
            argon2id_hex: toHex(vpKey),
            hkdf_info_kek: `${HKDF_INFO_PREFIX}${VAULT_KEK_LABEL}`,
            hkdf_info_auth: `${HKDF_INFO_PREFIX}${VAULT_AUTH_LABEL}`,
            auth_hex: toHex(auth),
            auth_base64url: toBase64Url(auth),
            ...(await slotFields(name, kek, vaultKey, aad)),
        });
    }

    // 第一个私密笔记本：默认参数的二级密码槽、恢复密钥槽、Passkey 槽，三个槽里是同一把 Vault Key
    const vaultKeyA = fixedKey('keyslot/vault-a');
    const vaultA = { instanceId: INSTANCE_ID, vkId: VK_ID };
    await passwordSlot(
        'password-default',
        '二级密码槽，默认参数（64 MiB、3 次）。与 recovery、passkey-prf 属于同一个私密笔记本，解出的是同一把 Vault Key',
        '二级密码 Vault#2026',
        { ...DEFAULT_KDF_PARAMS },
        vaultKeyA,
        { ...vaultA, slotId: SLOT_PASSWORD },
    );

    const recoveryKey = fixedKey('keyslot/recovery-key');
    const recovery = await deriveRecoveryKeys(recoveryKey);
    vectors.push({
        name: 'recovery',
        note: '恢复密钥槽。恢复密钥不经过 Argon2id，直接做 HKDF。recovery_key_display 是主人抄下来的写法，见 recovery.json',
        slot_type: 'recovery',
        instance_id: vaultA.instanceId,
        vk_id: vaultA.vkId,
        slot_id: SLOT_RECOVERY,
        recovery_key_hex: toHex(recoveryKey),
        recovery_key_display: await formatRecoveryKey(recoveryKey),
        hkdf_info_kek: `${HKDF_INFO_PREFIX}${RECOVERY_KEK_LABEL}`,
        hkdf_info_auth: `${HKDF_INFO_PREFIX}${RECOVERY_AUTH_LABEL}`,
        auth_hex: toHex(await hkdfSha256(recoveryKey, RECOVERY_AUTH_LABEL)),
        auth_base64url: recovery.auth,
        ...(await slotFields('recovery', recovery.kek, vaultKeyA, { ...vaultA, slotId: SLOT_RECOVERY })),
    });

    const prfOutput = fixedKey('keyslot/prf-output');
    vectors.push({
        name: 'passkey-prf',
        note: 'Passkey 槽。输入是认证器返回的 32 字节 PRF 输出；这种槽没有认证值（服务端靠 WebAuthn 断言认证）',
        slot_type: 'passkey',
        instance_id: vaultA.instanceId,
        vk_id: vaultA.vkId,
        slot_id: SLOT_PASSKEY,
        prf_output_hex: toHex(prfOutput),
        hkdf_info_kek: `${HKDF_INFO_PREFIX}${PRF_KEK_LABEL}`,
        ...(await slotFields('passkey-prf', await derivePrfKek(prfOutput), vaultKeyA, {
            ...vaultA,
            slotId: SLOT_PASSKEY,
        })),
    });

    // 第二个私密笔记本：参数取下限，算得快，适合放在每次都跑的测试里
    await passwordSlot(
        'password-floor',
        '二级密码槽，参数取下限（32 MiB、2 次），口令混合了中文、表情符号和首尾空格（不裁剪）。算得快，适合放在每次都跑的测试里',
        ' 私密本 🔐 pass ',
        FLOOR_KDF_PARAMS,
        fixedKey('keyslot/vault-b'),
        { instanceId: OTHER_INSTANCE_ID, vkId: OTHER_VK_ID, slotId: '44444444-aaaa-4bbb-8ccc-00000000000b' },
    );

    writeJson('keyslot.json', {
        description:
            '密钥槽的测试向量：从解锁手段（二级密码、恢复密钥、Passkey 的 PRF 输出）到解出 Vault Key 的完整链路。规范见 docs/06-crypto-spec.md 第 2、3、4、5、8 节。TypeScript 和 Dart 的测试读同一份文件。',
        provenance: PROVENANCE,
        conventions: {
            encoding: ENCODING_NOTE,
            password: '口令按 UTF-8 编码，不裁剪空白，不做 Unicode 规范化。password_utf8_hex 是它的 UTF-8 字节',
            argon2id:
                'Argon2id v1.3，盐 16 字节，输出 32 字节。memory_kib 是内存（KiB），iterations 是迭代次数，parallelism 是并行度',
            hkdf: 'HKDF-SHA256（RFC 5869），盐为空，info 是 hkdf_info_kek / hkdf_info_auth 的 UTF-8 字节，输出 32 字节',
            chain_password:
                'slot_type = password：argon2id_hex = Argon2id(password, salt, kdf)；kek_hex = HKDF(argon2id_hex, hkdf_info_kek)；auth_hex = HKDF(argon2id_hex, hkdf_info_auth)，auth_base64url 是发给服务端的认证值',
            chain_recovery:
                'slot_type = recovery：kek_hex = HKDF(recovery_key_hex, hkdf_info_kek)；auth_hex = HKDF(recovery_key_hex, hkdf_info_auth)',
            chain_passkey: 'slot_type = passkey：kek_hex = HKDF(prf_output_hex, hkdf_info_kek)。没有认证值',
            slot: '密钥槽是种类 1 的信封：密钥是 kek_hex，nonce 是 nonce_hex，明文是 vault_key_hex，附加认证数据是 aad_utf8（条目 id 是 slot_id，修订号留空）。用 kek_hex 解开 envelope_hex 应当得到 vault_key_hex',
        },
        format: ENVELOPE_FORMAT,
        vectors,
    });
    return vectors.length;
}

// ---------------------------------------------------------------- recovery.json

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

async function generateRecovery(): Promise<{ valid: number; accepted: number; invalid: number }> {
    const validInputs: Array<{ name: string; note: string; key: Uint8Array<ArrayBuffer> }> = [
        { name: 'all-zero', note: '32 个 0x00', key: new Uint8Array(32) },
        { name: 'all-ff', note: '32 个 0xff', key: new Uint8Array(32).fill(0xff) },
        { name: 'sequential', note: '0x00 到 0x1f 依次排列', key: new Uint8Array(32).map((_, i) => i) },
    ];
    // 最后一个字符只有高 2 位是数据，可能是 0、8、G、R。四种各找一把密钥，覆盖填充位的处理
    for (const last of ['0', '8', 'G', 'R']) {
        for (let n = 0; ; n++) {
            const key = fixedKey(`recovery/last-${last}/${n}`);
            if ((await formatRecoveryKey(key)).endsWith(last)) {
                validInputs.push({
                    name: `random-ending-${last.toLowerCase()}`,
                    note: `随机密钥，最后一个字符是 ${last}`,
                    key,
                });
                break;
            }
        }
    }

    const valid = [];
    for (const input of validInputs) {
        const display = await formatRecoveryKey(input.key);
        const checksum = sha256(input.key).slice(0, 2);
        check(toHex(await parseRecoveryKey(display)) === toHex(input.key), `${input.name} 解不回原来的密钥`);
        check(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/.test(display), `${input.name} 的显示格式不对`);
        valid.push({
            name: input.name,
            note: input.note,
            key_hex: toHex(input.key),
            checksum_hex: toHex(checksum),
            payload_hex: toHex(input.key) + toHex(checksum),
            encoded: display.replaceAll('-', ''),
            display,
        });
    }

    // 「宽松输入」和「反例」都从同一把密钥出发：它的写法里要同时有 0、1 和字母
    let sampleKey = fixedKey('recovery/sample/0');
    let sample = await formatRecoveryKey(sampleKey);
    for (let n = 1; !(sample.includes('0') && sample.includes('1') && /[A-Z]/.test(sample)); n++) {
        sampleKey = fixedKey(`recovery/sample/${n}`);
        sample = await formatRecoveryKey(sampleKey);
    }
    const compact = sample.replaceAll('-', '');
    const sampleHex = toHex(sampleKey);

    const acceptedInputs: Array<{ name: string; note: string; input: string }> = [
        { name: 'canonical', note: '标准写法', input: sample },
        { name: 'lowercase', note: '全部小写', input: sample.toLowerCase() },
        { name: 'no-separators', note: '没有短横线', input: compact },
        { name: 'spaces-as-separators', note: '用空格代替短横线', input: sample.replaceAll('-', ' ') },
        { name: 'surrounding-whitespace', note: '首尾有空格和换行', input: `  ${sample}\n` },
        {
            name: 'mixed-whitespace',
            note: '组与组之间混着制表符、换行、回车、不间断空格（U+00A0）和全角空格（U+3000）',
            input: sample
                .split('-')
                .map((group, i) => group + ['\t', '\n', '\r\n', ' ', '　', ' - '][i % 6])
                .join(''),
        },
        {
            name: 'groups-of-four',
            note: '短横线不在标准位置：每 4 个字符一组',
            input: compact.match(/.{1,4}/g)!.join('-'),
        },
        { name: 'letter-o-for-zero', note: '把 0 写成大写字母 O', input: sample.replaceAll('0', 'O') },
        { name: 'letter-i-for-one', note: '把 1 写成大写字母 I', input: sample.replaceAll('1', 'I') },
        { name: 'letter-l-for-one', note: '把 1 写成大写字母 L', input: sample.replaceAll('1', 'L') },
        {
            name: 'lowercase-confusables',
            note: '全部小写，并把 0 写成小写 o、1 写成小写 l',
            input: sample.toLowerCase().replaceAll('0', 'o').replaceAll('1', 'l'),
        },
    ];
    const accepted = [];
    for (const item of acceptedInputs) {
        check(toHex(await parseRecoveryKey(item.input)) === sampleHex, `宽松输入 ${item.name} 没有解出同一把密钥`);
        accepted.push({ ...item, key_hex: sampleHex });
    }

    const replaceAt = (text: string, index: number, symbol: string): string =>
        text.slice(0, index) + symbol + text.slice(index + 1);
    const group = (text: string): string => text.match(/.{1,5}/g)!.join('-');
    const nextSymbol = (symbol: string, step: number): string =>
        CROCKFORD.charAt((CROCKFORD.indexOf(symbol) + step) % CROCKFORD.length);
    // 找两个相邻且不同的字符，用来做「相邻字符抄反了」的反例
    let swapAt = 10;
    while (compact.charAt(swapAt) === compact.charAt(swapAt + 1)) swapAt++;
    const lastSymbol = compact.charAt(54);

    const invalidInputs: Array<{ name: string; note: string; input: string; reason: string }> = [
        {
            name: 'one-character-changed',
            note: '第 8 个字符换成了字符表里的下一个：校验和不对',
            input: group(replaceAt(compact, 7, nextSymbol(compact.charAt(7), 1))),
            reason: 'checksum',
        },
        {
            name: 'adjacent-characters-swapped',
            note: '相邻的两个字符抄反了：校验和不对',
            input: group(
                replaceAt(replaceAt(compact, swapAt, compact.charAt(swapAt + 1)), swapAt + 1, compact.charAt(swapAt)),
            ),
            reason: 'checksum',
        },
        {
            name: 'checksum-bits-in-last-character-changed',
            note: '最后一个字符的 2 位数据变了（填充位仍是 0）：校验和不对',
            input: group(replaceAt(compact, 54, nextSymbol(lastSymbol, 8))),
            reason: 'checksum',
        },
        {
            name: 'padding-bit-set-lowest',
            note: '最后一个字符的最低位被置 1：数据位没变，但 3 个填充位不全是 0，必须拒绝',
            input: group(replaceAt(compact, 54, nextSymbol(lastSymbol, 1))),
            reason: 'checksum',
        },
        {
            name: 'padding-bit-set-highest',
            note: '最后一个字符的第 3 位（填充位里最高的一位）被置 1：必须拒绝',
            input: group(replaceAt(compact, 54, nextSymbol(lastSymbol, 4))),
            reason: 'checksum',
        },
        { name: 'too-short', note: '少了最后一个字符（54 个）', input: group(compact.slice(0, 54)), reason: 'length' },
        {
            name: 'one-group-missing',
            note: '少了最后一组（50 个字符）',
            input: group(compact.slice(0, 50)),
            reason: 'length',
        },
        { name: 'too-long', note: '多了一个字符（56 个）', input: group(`${compact}0`), reason: 'length' },
        { name: 'empty', note: '空串', input: '', reason: 'length' },
        { name: 'separators-only', note: '只有空白和短横线', input: ' - - \n', reason: 'length' },
        {
            name: 'letter-u',
            note: '出现了字母 U：Crockford 字符表里没有它，也不折算成别的字符',
            input: group(replaceAt(compact, 20, 'U')),
            reason: 'character',
        },
        {
            name: 'punctuation',
            note: '出现了字符表以外的符号',
            input: group(replaceAt(compact, 20, '*')),
            reason: 'character',
        },
        {
            name: 'underscore-separator',
            note: '用下划线当分隔符：只有空白和短横线可以忽略',
            input: sample.replaceAll('-', '_'),
            reason: 'character',
        },
        {
            name: 'fullwidth-letter',
            note: '出现了全角字母 Ａ（U+FF21）：不折算成半角',
            input: group(replaceAt(compact, 20, 'Ａ')),
            reason: 'character',
        },
    ];
    const invalid = [];
    for (const item of invalidInputs) {
        let reason = 'accepted';
        try {
            await parseRecoveryKey(item.input);
        } catch (error) {
            reason = (error as { reason?: string }).reason ?? 'unknown';
        }
        check(reason === item.reason, `反例 ${item.name} 的结果是 ${reason}，期望 ${item.reason}`);
        invalid.push(item);
    }

    writeJson('recovery.json', {
        description:
            '恢复密钥显示格式的测试向量：32 字节 ↔ 显示字符串，以及应当接受的宽松写法和应当拒绝的反例。规范见 docs/06-crypto-spec.md 第 4.1、8 节。TypeScript 和 Dart 的测试读同一份文件。',
        provenance: PROVENANCE,
        conventions: {
            encoding: '*_hex 是小写十六进制。encoded、display、input 是字符串本身',
            payload:
                'payload_hex = key_hex ‖ checksum_hex，共 34 字节。checksum 是对 32 字节的密钥做 SHA-256 后取前 2 字节',
            base32: '把 34 字节（272 位）看成一串比特，高位在前，每 5 位取 format.alphabet 里的一个字符。272 不是 5 的倍数：第 55 个字符只有高 2 位是数据，低 3 位补 0（与 RFC 4648 相同）。所以第 55 个字符只可能是 0、8、G、R',
            display: 'display 是 encoded 每 5 个字符一组、用短横线连接的写法（11 组，共 65 个字符），字母一律大写',
            parsing:
                '解码时：忽略所有空白和 ASCII 短横线（U+002D），出现在哪里都忽略；不分大小写；O 当作 0，I 和 L 当作 1。其它字符（包括 U、下划线、全角字母）一律拒绝。「空白」指 ECMAScript 正则 \\s 匹配的字符（空格、制表符、换行、回车、U+00A0、U+3000 等；Dart 的 RegExp 语义相同）。大小写和易混字符只按 ASCII 处理，不做 Unicode 的大小写折算',
            rejecting:
                '去掉可忽略的字符后不是 55 个字符、3 个填充位不全是 0、校验和对不上，都必须拒绝。invalid 里的 reason 是 Web 端报的原因（character、length、checksum），仅供参考；判定标准是「必须拒绝」',
            valid: 'valid：key_hex 编码后应当等于 display，display 解码后应当等于 key_hex',
            accepted_inputs: 'accepted_inputs：input 解码后应当等于 key_hex。它们是同一把密钥的不同写法',
            invalid: 'invalid：input 必须被拒绝。它们都是从 accepted_inputs 里那把密钥的标准写法改出来的',
        },
        format: {
            key_bytes: 32,
            checksum_bytes: 2,
            alphabet: CROCKFORD,
            chars: 55,
            padding_bits: 3,
            group_chars: 5,
            groups: 11,
            separator: '-',
        },
        valid,
        accepted_inputs: accepted,
        invalid,
    });
    return { valid: valid.length, accepted: accepted.length, invalid: invalid.length };
}

// ---------------------------------------------------------------- chunks.json

const CHUNK_FORMAT = {
    chunk_plain_bytes: CHUNK_PLAIN_BYTES,
    chunk_cipher_bytes: CHUNK_CIPHER_BYTES,
    tag_bytes: CHUNK_TAG_BYTES,
    nonce_prefix_bytes: NONCE_PREFIX_BYTES,
    cipher: 'XChaCha20-Poly1305（IETF），每块独立加密，密文分块直接拼接，没有文件头',
    nonce: 'nonce（24 字节）= nonce 前缀（19 字节）‖ 块序号（4 字节，大端）‖ 末块标志（1 字节，末块为 1，否则为 0）',
    aad_template: 'securenote/v1|chunk|<instance_id>|<attachment_id>|<index>|<last_flag>',
    aad_fields: 'index 是从 0 开始的块序号，写成不带前导零的十进制；last_flag 是 "1"（末块）或 "0"',
    splitting:
        '明文每 1048576 字节一块，末块可以更短。0 字节的文件是 1 个空的末块（密文只有 16 字节的标签）；其它文件的末块至少 1 字节：明文恰好是整数个 1 MiB 时，最后那个满块就是末块，后面不再跟空块',
};

const PATTERN_RULE = 'pattern-v1：第 i 个字节（i 从 0 数）= (i + floor(i / 251)) mod 256';

function chunkNonce(prefix: Uint8Array, index: number, isLast: boolean): Uint8Array {
    const nonce = new Uint8Array(24);
    nonce.set(prefix);
    new DataView(nonce.buffer).setUint32(19, index, false);
    nonce[23] = isLast ? 1 : 0;
    return nonce;
}

const chunkAadText = (instanceId: string, attachmentId: string, index: number, isLast: boolean): string =>
    `securenote/v1|chunk|${instanceId}|${attachmentId}|${index}|${isLast ? 1 : 0}`;

interface ChunkFileInput {
    name: string;
    note: string;
    /** inline：明文和密文整段写进向量；pattern：明文按规则生成，向量里只有 SHA-256 */
    source: 'inline' | 'pattern';
    plaintext: Uint8Array;
}

async function generateChunks(): Promise<{ vectors: number; sizes: number; invalidSizes: number }> {
    const inputs: ChunkFileInput[] = [
        {
            name: 'empty-file',
            note: '0 字节的文件：1 个空的末块，密文只有 16 字节的标签',
            source: 'inline',
            plaintext: new Uint8Array(0),
        },
        {
            name: 'small-inline',
            note: '不足一块的小文件，明文和密文都完整给出',
            source: 'inline',
            plaintext: utf8('SecureNote 附件分块的测试数据：不足一块。\n'),
        },
        {
            name: 'under-one-chunk',
            note: '不足一块：1,000,000 字节',
            source: 'pattern',
            plaintext: patternBytes(1_000_000),
        },
        {
            name: 'exactly-one-chunk',
            note: '恰好一整块：1,048,576 字节。只有 1 块，它就是末块，后面没有空块',
            source: 'pattern',
            plaintext: patternBytes(CHUNK_PLAIN_BYTES),
        },
        {
            name: 'one-chunk-plus-one-byte',
            note: '比一整块多 1 字节：2 块，末块只有 1 字节',
            source: 'pattern',
            plaintext: patternBytes(CHUNK_PLAIN_BYTES + 1),
        },
        {
            name: 'exactly-two-chunks',
            note: '恰好两整块：2,097,152 字节。2 块，第 2 块是末块',
            source: 'pattern',
            plaintext: patternBytes(2 * CHUNK_PLAIN_BYTES),
        },
        {
            name: 'multi-chunk',
            note: '多块：3,158,073 字节（3 MiB + 12,345），共 4 块',
            source: 'pattern',
            plaintext: patternBytes(3 * CHUNK_PLAIN_BYTES + 12_345),
        },
    ];

    const vectors = [];
    for (const input of inputs) {
        const dek = fixedKey(`chunks/${input.name}/dek`);
        const prefix = fixedBytes(`chunks/${input.name}/nonce-prefix`, NONCE_PREFIX_BYTES);
        const aad = { instanceId: INSTANCE_ID, attachmentId: ATTACHMENT_A };
        const ciphertext = await encryptBytes(dek, prefix, aad, input.plaintext);
        const decrypted = await decryptBytes(dek, prefix, aad, ciphertext);
        check(sha256Hex(decrypted) === sha256Hex(input.plaintext), `${input.name} 解不回原来的明文`);
        check(ciphertext.length === cipherSize(input.plaintext.length), `${input.name} 的密文长度不对`);
        const inline = input.source === 'inline';
        const count = chunkCount(input.plaintext.length);
        const chunks = [];
        for (let index = 0; index < count; index++) {
            const isLast = index === count - 1;
            const cipherOffset = index * CHUNK_CIPHER_BYTES;
            const cipherEnd = isLast ? ciphertext.length : cipherOffset + CHUNK_CIPHER_BYTES;
            const chunk = ciphertext.subarray(cipherOffset, cipherEnd);
            chunks.push({
                index,
                is_last: isLast,
                nonce_hex: toHex(chunkNonce(prefix, index, isLast)),
                aad_utf8: chunkAadText(aad.instanceId, aad.attachmentId, index, isLast),
                plain_offset: index * CHUNK_PLAIN_BYTES,
                plain_length: chunk.length - CHUNK_TAG_BYTES,
                cipher_offset: cipherOffset,
                cipher_length: chunk.length,
                ciphertext_hex: inline ? toHex(chunk) : null,
                ciphertext_sha256_hex: sha256Hex(chunk),
                tag_hex: toHex(chunk.subarray(chunk.length - CHUNK_TAG_BYTES)),
            });
        }
        vectors.push({
            name: input.name,
            note: input.note,
            dek_hex: toHex(dek),
            nonce_prefix_hex: toHex(prefix),
            instance_id: aad.instanceId,
            attachment_id: aad.attachmentId,
            plaintext_source: input.source,
            plain_size: input.plaintext.length,
            plaintext_hex: inline ? toHex(input.plaintext) : null,
            plaintext_sha256_hex: sha256Hex(input.plaintext),
            chunk_count: count,
            cipher_size: ciphertext.length,
            ciphertext_hex: inline ? toHex(ciphertext) : null,
            ciphertext_sha256_hex: sha256Hex(ciphertext),
            chunks,
        });
    }

    const sizeCases = [
        { plain_size: 0, note: '空文件' },
        { plain_size: 1, note: '1 字节' },
        { plain_size: CHUNK_PLAIN_BYTES - 1, note: '比一整块少 1 字节' },
        { plain_size: CHUNK_PLAIN_BYTES, note: '恰好一整块' },
        { plain_size: CHUNK_PLAIN_BYTES + 1, note: '比一整块多 1 字节' },
        { plain_size: 2 * CHUNK_PLAIN_BYTES, note: '恰好两整块' },
        { plain_size: 8 * CHUNK_PLAIN_BYTES, note: '8 MiB：密文正好是一个 R2 上传分片（8,388,736 字节）' },
        { plain_size: 5 * 1024 * 1024 * 1024 + 123, note: '5 GiB + 123 字节：超过 32 位整数' },
    ].map((item) => {
        const size = cipherSize(item.plain_size);
        check(plainSize(size) === item.plain_size, `尺寸换算不可逆：${item.plain_size}`);
        return { ...item, chunk_count: chunkCount(item.plain_size), cipher_size: size };
    });
    const invalidCipherSizes = [
        { cipher_size: 0, note: '连一个标签都没有' },
        { cipher_size: 15, note: '比一个标签还短' },
        { cipher_size: CHUNK_CIPHER_BYTES + 1, note: '一整块后面多出 1 字节：末块不足一个标签' },
        { cipher_size: CHUNK_CIPHER_BYTES + 15, note: '一整块后面多出 15 字节：末块不足一个标签' },
        { cipher_size: CHUNK_CIPHER_BYTES + 16, note: '一整块后面跟着一个空的末块：不是合法的分法' },
        { cipher_size: 2 * CHUNK_CIPHER_BYTES + 16, note: '两整块后面跟着一个空的末块：不是合法的分法' },
    ];
    for (const item of invalidCipherSizes) {
        let rejected = false;
        try {
            plainSize(item.cipher_size);
        } catch {
            rejected = true;
        }
        check(rejected, `密文长度 ${item.cipher_size} 本应被拒绝`);
    }

    writeJson('chunks.json', {
        description:
            '附件内容分块加密的测试向量：不足一块、恰好整块、多块。规范见 docs/06-crypto-spec.md 第 5.3、8 节。TypeScript 和 Dart 的测试读同一份文件。',
        provenance: PROVENANCE,
        conventions: {
            encoding: '*_hex 是小写十六进制；*_sha256_hex 是对应字节的 SHA-256。长度和偏移的单位都是字节',
            plaintext_source:
                'plaintext_source = inline：明文和密文整段写在 plaintext_hex、ciphertext_hex 里。plaintext_source = pattern：明文太大，按 plaintext_pattern.rule 生成 plain_size 个字节（生成后先与 plaintext_sha256_hex 核对），密文只给 SHA-256，此时 plaintext_hex 和各处的 ciphertext_hex 是 null',
            ciphertext:
                '整个文件的密文是各密文分块按序号直接拼接。chunks 里每一块的 ciphertext（或它的 SHA-256）是「密文 ‖ 16 字节标签」，tag_hex 是其中最后 16 字节',
            chunk: '每一块：密钥是 dek_hex，nonce 是 nonce_hex，附加认证数据是 aad_utf8 的 UTF-8 字节，明文是整个明文里从 plain_offset 起的 plain_length 个字节。nonce_hex 和 aad_utf8 应当由实现自己按 format 里的规则算出来，再与向量比较',
            size_cases:
                'size_cases：明文长度 plain_size 对应的分块数 chunk_count 和密文总长度 cipher_size，两个方向都应当能换算',
            invalid_cipher_sizes:
                'invalid_cipher_sizes：不可能来自合法加密结果的密文长度，换算明文长度和整体解密时都必须拒绝',
        },
        format: CHUNK_FORMAT,
        plaintext_pattern: {
            rule: PATTERN_RULE,
            first_512_bytes_hex: toHex(patternBytes(512)),
        },
        size_cases: sizeCases,
        invalid_cipher_sizes: invalidCipherSizes,
        vectors,
    });
    return { vectors: vectors.length, sizes: sizeCases.length, invalidSizes: invalidCipherSizes.length };
}

// ---------------------------------------------------------------- negative.json

interface EnvelopeBase {
    name: string;
    note: string;
    kind: EnvelopeKind;
    key: Uint8Array;
    aad: EnvelopeAad;
    plaintext: Uint8Array;
    envelope: Uint8Array<ArrayBuffer>;
}

async function generateNegative(): Promise<Record<string, number>> {
    // ---- 信封
    const dek = fixedKey('negative/note-dek');
    const kek = fixedKey('negative/kek');
    const vaultKey = fixedKey('negative/vault-key');
    const where = { instanceId: INSTANCE_ID, vkId: VK_ID };

    async function makeBase(
        name: string,
        note: string,
        kind: EnvelopeKind,
        key: Uint8Array,
        aad: EnvelopeAad,
        plaintext: Uint8Array,
    ): Promise<EnvelopeBase> {
        const envelope = await sealEnvelopeWithNonce(kind, key, fixedNonce(`negative/${name}`), plaintext, aad);
        return { name, note, kind, key, aad, plaintext, envelope };
    }
    const meta = await makeBase(
        'note-meta',
        '笔记 A 的元数据（种类 3）',
        ENVELOPE_KIND.noteMeta,
        dek,
        { ...where, itemId: NOTE_A },
        utf8(JSON.stringify({ title: '只有我能看的标题' })),
    );
    const content = await makeBase(
        'note-content',
        '笔记 A 的正文（种类 4），修订号 7。与 note-meta 用同一把 DEK',
        ENVELOPE_KIND.noteContent,
        dek,
        { ...where, itemId: NOTE_A, revision: 7 },
        utf8(JSON.stringify({ format: 'markdown', markdown: '第 7 版的正文\n' })),
    );
    const keyslot = await makeBase(
        'keyslot',
        '二级密码槽（种类 1）',
        ENVELOPE_KIND.keyslot,
        kek,
        { ...where, itemId: SLOT_PASSWORD },
        vaultKey,
    );
    const bases = [meta, content, keyslot];

    const withByte = (bytes: Uint8Array, index: number, change: (byte: number) => number): Uint8Array<ArrayBuffer> => {
        const copy = new Uint8Array(bytes);
        const at = index < 0 ? copy.length + index : index;
        copy[at] = change(copy[at]!) & 0xff;
        return copy;
    };
    const flip = (bytes: Uint8Array, index: number): Uint8Array<ArrayBuffer> => withByte(bytes, index, (b) => b ^ 0x01);

    interface EnvelopeCase {
        name: string;
        note: string;
        base: EnvelopeBase;
        kind?: EnvelopeKind;
        key?: Uint8Array;
        aad?: EnvelopeAad;
        envelope?: Uint8Array;
    }
    const envelopeCaseInputs: EnvelopeCase[] = [
        {
            name: 'other-item-id',
            note: '换 id：把笔记 A 的元数据当成笔记 B 的来解',
            base: meta,
            aad: { ...meta.aad, itemId: NOTE_B },
        },
        {
            name: 'other-instance-id',
            note: '换实例 id：把这个实例的密文搬到另一个实例',
            base: meta,
            aad: { ...meta.aad, instanceId: OTHER_INSTANCE_ID },
        },
        { name: 'other-vk-id', note: '换 Vault Key 的 id', base: meta, aad: { ...meta.aad, vkId: OTHER_VK_ID } },
        {
            name: 'meta-opened-as-content',
            note: '换种类：把元数据的信封原样放到正文的位置（信封里的种类编号仍是 3，期望的是 4）',
            base: meta,
            kind: ENVELOPE_KIND.noteContent,
            aad: { ...meta.aad, revision: 7 },
        },
        {
            name: 'meta-relabelled-as-content',
            note: '换种类：把信封里的种类编号也改成 4。文件头对上了，但附加认证数据里的种类不同，认证不通过',
            base: meta,
            kind: ENVELOPE_KIND.noteContent,
            aad: { ...meta.aad, revision: 7 },
            envelope: withByte(meta.envelope, 3, () => ENVELOPE_KIND.noteContent),
        },
        {
            name: 'content-relabelled-as-meta',
            note: '换种类：把正文的信封改成种类 3，放到元数据的位置',
            base: content,
            kind: ENVELOPE_KIND.noteMeta,
            aad: { instanceId: content.aad.instanceId, vkId: content.aad.vkId, itemId: content.aad.itemId },
            envelope: withByte(content.envelope, 3, () => ENVELOPE_KIND.noteMeta),
        },
        {
            name: 'newer-revision',
            note: '换修订号：第 7 版的正文配上修订号 8',
            base: content,
            aad: { ...content.aad, revision: 8 },
        },
        {
            name: 'older-revision',
            note: '换修订号：第 7 版的正文配上修订号 6',
            base: content,
            aad: { ...content.aad, revision: 6 },
        },
        {
            name: 'content-other-item-id',
            note: '换 id：把笔记 A 的正文当成笔记 B 的来解，修订号相同',
            base: content,
            aad: { ...content.aad, itemId: NOTE_B },
        },
        {
            name: 'ciphertext-byte-changed',
            note: '改一个字节：密文的第 1 个字节（偏移 28）',
            base: meta,
            envelope: flip(meta.envelope, 28),
        },
        {
            name: 'tag-byte-changed',
            note: '改一个字节：认证标签的最后 1 个字节',
            base: meta,
            envelope: flip(meta.envelope, -1),
        },
        {
            name: 'nonce-byte-changed',
            note: '改一个字节：nonce 的第 1 个字节（偏移 4）',
            base: meta,
            envelope: flip(meta.envelope, 4),
        },
        {
            name: 'bad-magic',
            note: '魔数不对：第 1 个字节从 "S" 改成 "s"',
            base: meta,
            envelope: withByte(meta.envelope, 0, () => 0x73),
        },
        {
            name: 'unknown-version',
            note: '版本不认识：版本字节改成 2',
            base: meta,
            envelope: withByte(meta.envelope, 2, () => 2),
        },
        {
            name: 'truncated-by-one-byte',
            note: '截断：少了最后 1 个字节',
            base: meta,
            envelope: meta.envelope.slice(0, -1),
        },
        {
            name: 'truncated-below-minimum',
            note: '截断：只剩 43 个字节，比最短的信封（44 字节）还短',
            base: meta,
            envelope: meta.envelope.slice(0, 43),
        },
        { name: 'header-only', note: '截断：只剩 4 个字节的文件头', base: meta, envelope: meta.envelope.slice(0, 4) },
        { name: 'empty', note: '空的信封', base: meta, envelope: new Uint8Array(0) },
        {
            name: 'trailing-byte',
            note: '末尾多了 1 个字节',
            base: meta,
            envelope: new Uint8Array([...meta.envelope, 0]),
        },
        { name: 'wrong-key', note: '密钥不对：用另一把 DEK 解', base: meta, key: fixedKey('negative/another-dek') },
        {
            name: 'keyslot-wrong-kek',
            note: '密钥不对：二级密码输错了，派生出的是另一把 KEK',
            base: keyslot,
            key: fixedKey('negative/wrong-kek'),
        },
        {
            name: 'keyslot-other-slot-id',
            note: '换 id：把二级密码槽的密文当成恢复密钥槽的来解',
            base: keyslot,
            aad: { ...keyslot.aad, itemId: SLOT_RECOVERY },
        },
        {
            name: 'keyslot-relabelled-as-wrapped-dek',
            note: '换种类：把密钥槽的信封改成种类 2（被加密的 DEK）',
            base: keyslot,
            kind: ENVELOPE_KIND.wrappedDek,
            envelope: withByte(keyslot.envelope, 3, () => ENVELOPE_KIND.wrappedDek),
        },
    ];

    const envelopeBases = [];
    for (const base of bases) {
        const opened = await openEnvelope(base.kind, base.key, base.envelope, base.aad);
        check(toHex(opened) === toHex(base.plaintext), `反例的基准 ${base.name} 自己解不开`);
        envelopeBases.push({
            name: base.name,
            note: base.note,
            kind: base.kind,
            kind_name: KIND_NAMES[base.kind],
            key_hex: toHex(base.key),
            aad: aadJson(base.aad),
            aad_utf8: aadText(base.kind, base.aad),
            plaintext_hex: toHex(base.plaintext),
            envelope_hex: toHex(base.envelope),
        });
    }
    const envelopeCases = [];
    for (const item of envelopeCaseInputs) {
        const kind = item.kind ?? item.base.kind;
        const key = item.key ?? item.base.key;
        const aad = item.aad ?? item.base.aad;
        const envelope = item.envelope ?? item.base.envelope;
        await mustFail(`信封反例 ${item.name}`, () => openEnvelope(kind, key, envelope, aad));
        envelopeCases.push({
            name: item.name,
            note: item.note,
            base: item.base.name,
            kind,
            kind_name: KIND_NAMES[kind],
            key_hex: toHex(key),
            aad: aadJson(aad),
            aad_utf8: aadText(kind, aad),
            envelope_hex: toHex(envelope),
        });
    }

    // ---- 单个分块（小的，密文整段给出）
    const chunkDek = fixedKey('negative/chunk-dek');
    const chunkPrefix = fixedBytes('negative/chunk-nonce-prefix', NONCE_PREFIX_BYTES);
    const chunkPlain = utf8('一个不足一块的附件：整个文件只有这一块。\n');
    const chunkWhere = { instanceId: INSTANCE_ID, attachmentId: ATTACHMENT_A };
    const chunkCipher = await encryptBytes(chunkDek, chunkPrefix, chunkWhere, chunkPlain);
    interface ChunkAttempt {
        dek: Uint8Array;
        prefix: Uint8Array;
        instanceId: string;
        attachmentId: string;
        index: number;
        isLast: boolean;
        ciphertext: Uint8Array;
    }
    const chunkBase: ChunkAttempt = {
        dek: chunkDek,
        prefix: chunkPrefix,
        ...chunkWhere,
        index: 0,
        isLast: true,
        ciphertext: chunkCipher,
    };
    const attemptJson = (attempt: ChunkAttempt): Record<string, unknown> => ({
        dek_hex: toHex(attempt.dek),
        nonce_prefix_hex: toHex(attempt.prefix),
        instance_id: attempt.instanceId,
        attachment_id: attempt.attachmentId,
        index: attempt.index,
        is_last: attempt.isLast,
        nonce_hex: toHex(chunkNonce(attempt.prefix, attempt.index, attempt.isLast)),
        aad_utf8: chunkAadText(attempt.instanceId, attempt.attachmentId, attempt.index, attempt.isLast),
        ciphertext_hex: toHex(attempt.ciphertext),
    });
    const tryChunk = (attempt: ChunkAttempt): Promise<Uint8Array> =>
        decryptChunk(
            attempt.dek,
            attempt.prefix,
            { instanceId: attempt.instanceId, attachmentId: attempt.attachmentId },
            attempt.index,
            attempt.isLast,
            attempt.ciphertext,
        );
    check(toHex(await tryChunk(chunkBase)) === toHex(chunkPlain), '分块反例的基准自己解不开');

    const chunkCaseInputs: Array<{ name: string; note: string; change: Partial<ChunkAttempt> }> = [
        { name: 'last-chunk-as-non-last', note: '末块标志不对：把末块当成非末块来解', change: { isLast: false } },
        { name: 'wrong-index', note: '块序号不对：把第 0 块当成第 1 块来解', change: { index: 1 } },
        {
            name: 'other-attachment-id',
            note: '换 id：把这个附件的分块当成另一个附件的来解',
            change: { attachmentId: ATTACHMENT_B },
        },
        { name: 'other-instance-id', note: '换实例 id', change: { instanceId: OTHER_INSTANCE_ID } },
        {
            name: 'other-nonce-prefix',
            note: 'nonce 前缀不对（第 1 个字节不同）',
            change: { prefix: flip(chunkPrefix, 0) },
        },
        {
            name: 'wrong-dek',
            note: '密钥不对：用另一把 DEK 解',
            change: { dek: fixedKey('negative/another-chunk-dek') },
        },
        {
            name: 'ciphertext-byte-changed',
            note: '改一个字节：密文的第 1 个字节',
            change: { ciphertext: flip(chunkCipher, 0) },
        },
        {
            name: 'tag-byte-changed',
            note: '改一个字节：认证标签的最后 1 个字节',
            change: { ciphertext: flip(chunkCipher, -1) },
        },
        {
            name: 'truncated-by-one-byte',
            note: '截断：少了最后 1 个字节',
            change: { ciphertext: chunkCipher.slice(0, -1) },
        },
        {
            name: 'shorter-than-tag',
            note: '截断：只剩 15 个字节，比一个标签还短',
            change: { ciphertext: chunkCipher.slice(0, 15) },
        },
        {
            name: 'trailing-byte',
            note: '末尾多了 1 个字节',
            change: { ciphertext: new Uint8Array([...chunkCipher, 0]) },
        },
    ];
    const chunkCases = [];
    for (const item of chunkCaseInputs) {
        const attempt = { ...chunkBase, ...item.change };
        await mustFail(`分块反例 ${item.name}`, () => tryChunk(attempt));
        chunkCases.push({ name: item.name, note: item.note, ...attemptJson(attempt) });
    }

    // ---- 多块的文件（明文按规则生成，篡改后的密文用「基准密文的若干段拼接」来描述）
    const fileDek = fixedKey('negative/file-dek');
    const filePrefix = fixedBytes('negative/file-nonce-prefix', NONCE_PREFIX_BYTES);
    const fileWhere = { instanceId: INSTANCE_ID, attachmentId: ATTACHMENT_B };
    const filePlain = patternBytes(2 * CHUNK_PLAIN_BYTES + 4096);
    const fileCipher = await encryptBytes(fileDek, filePrefix, fileWhere, filePlain);
    check(
        sha256Hex(await decryptBytes(fileDek, filePrefix, fileWhere, fileCipher)) === sha256Hex(filePlain),
        '文件反例的基准自己解不开',
    );
    const C = CHUNK_CIPHER_BYTES;
    const lastLength = fileCipher.length - 2 * C;
    const c0 = { offset: 0, length: C };
    const c1 = { offset: C, length: C };
    const c2 = { offset: 2 * C, length: lastLength };

    interface Segment {
        offset: number;
        length: number;
    }
    const assemble = (segments: Segment[], flipAt: number | null): Uint8Array<ArrayBuffer> => {
        const out = new Uint8Array(segments.reduce((sum, s) => sum + s.length, 0));
        let at = 0;
        for (const s of segments) {
            out.set(fileCipher.subarray(s.offset, s.offset + s.length), at);
            at += s.length;
        }
        if (flipAt !== null) out[flipAt] = out[flipAt]! ^ 0x01;
        return out;
    };

    const fileCaseInputs: Array<{ name: string; note: string; segments: Segment[]; flipAt?: number }> = [
        { name: 'first-two-chunks-swapped', note: '重排分块：第 0 块和第 1 块互换', segments: [c1, c0, c2] },
        { name: 'last-chunk-moved-first', note: '重排分块：末块挪到最前面', segments: [c2, c0, c1] },
        {
            name: 'last-chunk-dropped',
            note: '截断：丢掉末块，只剩前两个满块（第 1 块是按非末块加密的，现在处在末块的位置）',
            segments: [c0, c1],
        },
        { name: 'only-first-chunk', note: '截断：只剩第 0 块。相当于把非末块标成末块', segments: [c0] },
        { name: 'first-chunk-dropped', note: '丢掉第 0 块，后面的块序号全部错位', segments: [c1, c2] },
        { name: 'middle-chunk-dropped', note: '丢掉中间的第 1 块', segments: [c0, c2] },
        {
            name: 'truncated-inside-last-chunk',
            note: '截断：末块少了最后 100 个字节',
            segments: [c0, c1, { offset: c2.offset, length: lastLength - 100 }],
        },
        {
            name: 'truncated-inside-first-chunk',
            note: '截断：只剩前 500,000 个字节',
            segments: [{ offset: 0, length: 500_000 }],
        },
        { name: 'last-chunk-repeated', note: '多出一块：末块重复了一次', segments: [c0, c1, c2, c2] },
        { name: 'first-chunk-repeated', note: '多出一块：第 0 块重复了一次', segments: [c0, c0, c1, c2] },
        {
            name: 'byte-changed-in-middle-chunk',
            note: '改一个字节：第 1 块中间的一个字节。即使其它块都完好，整体解密也必须失败，不能返回部分明文',
            segments: [c0, c1, c2],
            flipAt: C + 524_288,
        },
    ];
    const fileCases = [];
    for (const item of fileCaseInputs) {
        const flipAt = item.flipAt ?? null;
        const tampered = assemble(item.segments, flipAt);
        await mustFail(`文件反例 ${item.name}`, () => decryptBytes(fileDek, filePrefix, fileWhere, tampered));
        fileCases.push({
            name: item.name,
            note: item.note,
            segments: item.segments,
            flip_byte_at: flipAt,
            tampered_cipher_size: tampered.length,
            tampered_ciphertext_sha256_hex: sha256Hex(tampered),
        });
    }

    // 对这个文件里的某一块单独解密：序号或末块标志与加密时不同
    const fileChunkInputs: Array<{ name: string; note: string; segment: Segment; index: number; isLast: boolean }> = [
        {
            name: 'non-last-chunk-marked-last',
            note: '把非末块标成末块：第 0 块按末块来解',
            segment: c0,
            index: 0,
            isLast: true,
        },
        {
            name: 'middle-chunk-marked-last',
            note: '把非末块标成末块：第 1 块按末块来解',
            segment: c1,
            index: 1,
            isLast: true,
        },
        {
            name: 'last-chunk-marked-non-last',
            note: '把末块标成非末块：第 2 块按非末块来解',
            segment: c2,
            index: 2,
            isLast: false,
        },
        { name: 'chunk-1-at-index-0', note: '重排分块：第 1 块按第 0 块来解', segment: c1, index: 0, isLast: false },
        { name: 'chunk-0-at-index-1', note: '重排分块：第 0 块按第 1 块来解', segment: c0, index: 1, isLast: false },
    ];
    const fileChunkCases = [];
    for (const item of fileChunkInputs) {
        const chunk = fileCipher.subarray(item.segment.offset, item.segment.offset + item.segment.length);
        await mustFail(`文件分块反例 ${item.name}`, () =>
            decryptChunk(fileDek, filePrefix, fileWhere, item.index, item.isLast, chunk),
        );
        fileChunkCases.push({
            name: item.name,
            note: item.note,
            segment: item.segment,
            index: item.index,
            is_last: item.isLast,
            nonce_hex: toHex(chunkNonce(filePrefix, item.index, item.isLast)),
            aad_utf8: chunkAadText(fileWhere.instanceId, fileWhere.attachmentId, item.index, item.isLast),
        });
    }

    writeJson('negative.json', {
        description:
            '应当解密失败的测试向量：换 id、换种类、换修订号、换实例 id、改一个字节、重排分块、截断、把非末块标成末块。规范见 docs/06-crypto-spec.md 第 5、8 节。TypeScript 和 Dart 的测试读同一份文件。',
        provenance: PROVENANCE,
        conventions: {
            encoding: '*_hex 是小写十六进制；*_sha256_hex 是对应字节的 SHA-256。长度和偏移的单位都是字节',
            how_to_verify:
                '每一组都先验证基准（envelope_bases、chunk_base、file_base）能正常解密并得到给定的明文，再验证各条反例全部解密失败。只验证「失败」而不验证基准的话，实现写错了也会通过',
            envelope_cases:
                'envelope_cases：按 kind、key_hex、aad 解开 envelope_hex，必须失败。每一条都写全了解密要用的输入；base 指出它是从哪个基准改出来的，note 说明改了什么。aad_utf8 是由 kind 和 aad 的各字段拼出的附加认证数据',
            chunk_cases:
                'chunk_cases：用 dek_hex、nonce_prefix_hex、instance_id、attachment_id、index、is_last 解密 ciphertext_hex 这一个分块，必须失败。nonce_hex 和 aad_utf8 是按这些输入算出的 nonce 和附加认证数据',
            file_base:
                'file_base：一个 3 块的文件。明文按 plaintext_pattern.rule 生成 plain_size 个字节，用 dek_hex、nonce_prefix_hex、instance_id、attachment_id 加密后，密文的 SHA-256 应当等于 ciphertext_sha256_hex',
            file_cases:
                'file_cases：把基准密文的若干段（segments，每段是基准密文里从 offset 起的 length 个字节）按顺序拼接；flip_byte_at 不是 null 时，再把拼接结果里这个偏移上的字节异或 0x01。得到的字节应当有 tampered_cipher_size 个、SHA-256 等于 tampered_ciphertext_sha256_hex。把它当作完整的密文整体解密，必须失败',
            file_chunk_cases:
                'file_chunk_cases：从基准密文里取出 segment 这一段，按给定的 index 和 is_last 当作单个分块解密，必须失败',
        },
        envelope_format: ENVELOPE_FORMAT,
        chunk_format: CHUNK_FORMAT,
        plaintext_pattern: {
            rule: PATTERN_RULE,
        },
        envelope_bases: envelopeBases,
        envelope_cases: envelopeCases,
        chunk_base: {
            note: '一个不足一块的附件，整个文件只有 1 个分块（序号 0，末块）',
            plaintext_hex: toHex(chunkPlain),
            ...attemptJson(chunkBase),
        },
        chunk_cases: chunkCases,
        file_base: {
            note: '一个 3 块的附件：2 个满块加 4096 字节的末块',
            dek_hex: toHex(fileDek),
            nonce_prefix_hex: toHex(filePrefix),
            instance_id: fileWhere.instanceId,
            attachment_id: fileWhere.attachmentId,
            plaintext_source: 'pattern',
            plain_size: filePlain.length,
            plaintext_sha256_hex: sha256Hex(filePlain),
            chunk_count: 3,
            cipher_size: fileCipher.length,
            ciphertext_sha256_hex: sha256Hex(fileCipher),
        },
        file_cases: fileCases,
        file_chunk_cases: fileChunkCases,
    });
    return {
        envelopeBases: envelopeBases.length,
        envelopeCases: envelopeCases.length,
        chunkCases: chunkCases.length,
        fileCases: fileCases.length,
        fileChunkCases: fileChunkCases.length,
    };
}

// ---------------------------------------------------------------- 入口

const summary = {
    'kdf.json（hkdf_vectors）': await generateKdf(),
    'envelope.json': await generateEnvelope(),
    'keyslot.json': await generateKeyslot(),
    'recovery.json': await generateRecovery(),
    'chunks.json': await generateChunks(),
    'negative.json': await generateNegative(),
};
process.stdout.write(`测试向量已写入 ${VECTORS_DIR}\n${JSON.stringify(summary, null, 4)}\n`);
