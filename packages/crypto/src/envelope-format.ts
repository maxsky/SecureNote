// 密文信封的格式：种类编号、文件头、附加认证数据。规范见 docs/06-crypto-spec.md 第 5.1、5.2 节。
//
// 信封的字节布局：
//
//   偏移  长度    内容
//   0     2       "SN"（0x53 0x4E）
//   2     1       格式版本，当前为 1
//   3     1       种类编号
//   4     24      nonce
//   28    n + 16  密文和认证标签

/** 种类编号。8–15 留给验证码器（docs/20-otp-authenticator-plan.md），不要分配给别的用途。 */
export const ENVELOPE_KIND = {
    /** 密钥槽：用该槽的 KEK 加密的 Vault Key */
    keyslot: 1,
    /** 用 Vault Key 加密的 DEK */
    wrappedDek: 2,
    /** 笔记元数据：`{"title": "...", "excerpt": "..."}` */
    noteMeta: 3,
    /** 笔记正文。只有这一种带修订号 */
    noteContent: 4,
    /** 文件夹元数据：`{"name": "..."}` */
    folderMeta: 5,
    /** 附件元数据 */
    attachmentMeta: 6,
    /** 缩略图的图片字节 */
    thumbnail: 7,
} as const;

export type EnvelopeKind = (typeof ENVELOPE_KIND)[keyof typeof ENVELOPE_KIND];

/** 把密文绑定到它所属位置的几个字段，会进入附加认证数据。 */
export interface EnvelopeAad {
    /** 实例 id。防止把别的实例的密文搬过来 */
    instanceId: string;
    /** Vault Key 的 id。为轮换预留 */
    vkId: string;
    /** 条目 id：密钥槽 id、笔记 id、文件夹 id 或附件 id */
    itemId: string;
    /**
     * 修订号：这次保存成功后的 content_version。
     * 笔记正文（种类 4）必须给，其它种类不能给（附加认证数据里这一段留空）。
     */
    revision?: number;
}

/** 信封开头的两个固定字节："SN"。 */
export const ENVELOPE_MAGIC: readonly [number, number] = [0x53, 0x4e];

/** 当前的格式版本。 */
export const ENVELOPE_VERSION = 1;

/** 文件头（魔数、版本、种类）的长度。nonce 紧跟其后。 */
export const ENVELOPE_HEADER_BYTES = 4;

/** 附加认证数据的固定开头。 */
export const AAD_PREFIX = 'securenote/v1';

const KNOWN_KINDS: ReadonlySet<number> = new Set(Object.values(ENVELOPE_KIND));

/** 种类编号是否是已分配的那几种。 */
export function isEnvelopeKind(kind: number): kind is EnvelopeKind {
    return KNOWN_KINDS.has(kind);
}

/**
 * 附加认证数据里的 id 字段。各字段用 `|` 连接，所以字段本身不能含 `|`，
 * 否则两组不同的字段可以拼出同一个字符串；也不能是空串（服务端漏传字段时应当立刻暴露）。
 */
export function assertAadField(value: string, what: string): void {
    if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${what} must not be empty`);
    if (value.includes('|')) throw new TypeError(`${what} must not contain "|"`);
}

/**
 * 拼出附加认证数据：`securenote/v1|<种类编号>|<instance_id>|<vk_id>|<条目 id>|<修订号>` 的 UTF-8。
 * 修订号写成不带前导零的十进制；除笔记正文外留空（末尾的 `|` 保留）。
 * 参数不合法时抛出 TypeError。
 */
export function encodeEnvelopeAad(kind: EnvelopeKind, aad: EnvelopeAad): Uint8Array<ArrayBuffer> {
    if (!isEnvelopeKind(kind)) throw new TypeError(`Unknown envelope kind: ${String(kind)}`);
    assertAadField(aad.instanceId, 'instance id');
    assertAadField(aad.vkId, 'Vault Key id');
    assertAadField(aad.itemId, 'item id');

    let revision = '';
    if (kind === ENVELOPE_KIND.noteContent) {
        if (aad.revision === undefined || !Number.isSafeInteger(aad.revision) || aad.revision < 0) {
            throw new TypeError('Note content needs a revision that is a non-negative integer');
        }
        revision = String(aad.revision);
    } else if (aad.revision !== undefined) {
        // 悄悄忽略的话，两端一旦对「哪些种类带修订号」理解不同就很难查
        throw new TypeError('Only note content carries a revision');
    }
    return new TextEncoder().encode(`${AAD_PREFIX}|${kind}|${aad.instanceId}|${aad.vkId}|${aad.itemId}|${revision}`);
}
