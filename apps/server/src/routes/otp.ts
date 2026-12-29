// 验证码器（M13，docs/10-api.md 第 2.9 节）：状态、挑战、启用、解锁、恢复、停用和重置、拉取和推送、换密钥、换手机的中转。
// 全部只认 App 的会话；拉取、推送、换密钥、旧手机那一侧的换手机还要求验证码器处于解锁态（由服务层核对）。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { OTP, SYNC } from '../config';
import type { AppEnv } from '../env';
import { OTP_PURPOSES } from '../infra/otp-signature';
import { requireAppReauth, requireAppSession } from '../middleware/session';
import type { OtpItem, OtpMutationResult, OtpStatus } from '../services/otp.service';
import { IdSchema, MutationIdSchema } from './entities';
import { Base64UrlSchema, errorResponse, TimestampSchema } from './schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });
const ok = <T extends z.ZodType>(description: string, schema: T) => ({
    description,
    content: { 'application/json': { schema } },
});

// ---------------------------------------------------------------- schema

const ITEM_MAX_CHARS = Math.ceil(((OTP.itemRecordMaxBytes + OTP.itemOverheadBytes) * 4) / 3);

const PublicKeySchema = Base64UrlSchema.length(43).openapi({ description: 'Ed25519 公钥：32 字节的原始字节' });
const SignatureSchema = Base64UrlSchema.length(86).openapi({ description: 'Ed25519 签名：64 字节' });
const ChallengeSchema = z.string().min(1).max(256).openapi({ description: 'GET /otp/challenge 给的挑战，原样带回' });
const RecoverySlotSchema = Base64UrlSchema.length(102).openapi({
    description: '恢复密钥槽：种类 9 的信封（76 字节），明文是根密钥',
});
const SlotSignatureSchema = Base64UrlSchema.length(86).openapi({
    description:
        '根签名私钥对恢复密钥槽的签名（Ed25519，64 字节）：消息是 securenote/v1|otp-slot|<otp_id>|<槽的 SHA-256>' +
        '（docs/06-crypto-spec.md 第 9.8 节）',
});
const ItemDataSchema = Base64UrlSchema.max(ITEM_MAX_CHARS).openapi({
    description: '种类 8 的信封。去掉 44 字节的头、nonce 和标签之后是 256 的整数倍，最长 4096',
});

const OtpInfoSchema = z
    .object({
        otp_id: IdSchema.openapi({ description: '验证码器的 id，在附加认证数据和签名的消息里' }),
        sign_alg: z.string().openapi({ description: '签名算法，现在只有 ed25519。客户端不认识的算法要提示升级' }),
        root_public_key: PublicKeySchema,
        recovery_public_key: PublicKeySchema,
        created_at: TimestampSchema,
        rekeyed_at: TimestampSchema.optional().openapi({ description: '最近一次换密钥的时间，没换过时不出现' }),
    })
    .openapi('OtpInfo');

const OtpStatusSchema = z
    .object({
        enabled: z.boolean(),
        otp: OtpInfoSchema.optional().openapi({ description: '启用了的才有' }),
        unlocked: z.boolean().openapi({ description: '当前会话是否处于验证码器的解锁态' }),
        unlocked_until: TimestampSchema.optional(),
        seq: z.int().optional().openapi({ description: '这条流当前的序号。只在解锁时给，用来判断有没有新变更' }),
        // 2026-12-15 起有，契约里可选
        recovery_slot: RecoverySlotSchema.optional().openapi({
            description: '恢复密钥槽。只在解锁时给：App 写加密备份时要带上它（扫码换过来的手机本机没有）',
        }),
        recovery_slot_signature: SlotSignatureSchema.nullable()
            .optional()
            .openapi({
                description:
                    '恢复密钥槽的签名，和 recovery_slot 一起只在解锁时给。App 用自己的根公钥核对，对不上不用这个槽；' +
                    '启用得早、还没补上的是 null',
            }),
    })
    .openapi('OtpStatus');

const ChallengeResponseSchema = z
    .object({
        challenge: ChallengeSchema,
        expires_at: TimestampSchema,
        // 2026-12-14 起有，契约里可选
        server_time: TimestampSchema.optional().openapi({
            description: '服务端此刻的时间（Unix 毫秒）。App 解锁时用它对时，验证码一开始就按服务器时间算',
        }),
    })
    .openapi('OtpChallenge');

const SignedRequestSchema = z.object({ challenge: ChallengeSchema, signature: SignatureSchema }).openapi('OtpSigned');

const EnableSchema = z
    .object({
        otp_id: IdSchema,
        root_public_key: PublicKeySchema,
        recovery_public_key: PublicKeySchema,
        recovery_slot: RecoverySlotSchema,
        recovery_slot_signature: SlotSignatureSchema,
        challenge: ChallengeSchema,
        root_signature: SignatureSchema,
        recovery_signature: SignatureSchema,
    })
    .openapi('OtpEnableRequest');

const OtpItemSchema = z
    .object({ id: IdSchema, version: z.int().min(1), data: ItemDataSchema, change_seq: z.int() })
    .openapi('OtpItem');

const ChangesSchema = z
    .object({
        epoch: z.int(),
        seq: z.int().openapi({ description: '这条流当前的序号' }),
        items: z.array(OtpItemSchema),
        deleted: z.array(z.object({ id: IdSchema, change_seq: z.int() }).openapi('OtpDeleted')),
        next_cursor: z.int(),
        next_after: IdSchema.optional().openapi({
            description: '没拉完、断在一个序号中间时才有：下一页把它作为 after 带上',
        }),
        has_more: z.boolean(),
        // 新加的字段在契约里可选：旧版本的 App 不认识也不影响
        server_time: TimestampSchema.optional().openapi({
            description:
                '服务端此刻的时间（Unix 毫秒）。App 用请求前后的中点估算本机时钟的偏差：偏差太大时提醒，改动的修改时间按服务器时间校正',
        }),
    })
    .openapi('OtpChanges');

const MutationSchema = z
    .object({
        mutation_id: MutationIdSchema,
        type: z.enum(['item.put', 'item.purge']),
        id: IdSchema,
        base_version: z
            .int()
            .min(0)
            .max(Number.MAX_SAFE_INTEGER - 1)
            .openapi({ description: '基准版本：新建时为 0' }),
        data: ItemDataSchema.optional().openapi({ description: 'item.put 必填' }),
    })
    .openapi('OtpMutation');

const MutationResultSchema = z
    .object({
        mutation_id: MutationIdSchema,
        status: z.enum(['ok', 'conflict', 'gone', 'rejected']),
        change_seq: z.int().optional(),
        version: z.int().optional().openapi({ description: '写入后的版本号' }),
        item: OtpItemSchema.optional().openapi({ description: 'conflict 时服务端当前的那一份' }),
        error: z
            .object({ code: z.string(), message: z.string() })
            .optional()
            .openapi({ description: 'rejected 时的原因' }),
    })
    .openapi('OtpMutationResult');

const RekeyItemSchema = z
    .object({ id: IdSchema, version: z.int().min(2), data: ItemDataSchema })
    .openapi('OtpRekeyItem');

const RekeyCommitSchema = z
    .object({
        challenge: ChallengeSchema,
        root_signature: SignatureSchema.openapi({ description: '旧的根签名' }),
        new_root_signature: SignatureSchema,
        new_recovery_signature: SignatureSchema,
        root_public_key: PublicKeySchema.openapi({ description: '新的根签名公钥' }),
        recovery_public_key: PublicKeySchema.openapi({ description: '新的恢复签名公钥' }),
        recovery_slot: RecoverySlotSchema.openapi({ description: '新的恢复密钥槽' }),
        recovery_slot_signature: SlotSignatureSchema.openapi({
            description: '新的根签名私钥对新的恢复密钥槽的签名',
        }),
    })
    .openapi('OtpRekeyCommit');

const TransferContentSchema = Base64UrlSchema.length(144).openapi({
    description: '中转内容（108 字节）：旧手机的临时公钥 32 字节 ‖ 种类 10 的信封',
});

const IdParam = z.object({ id: IdSchema });

// ---------------------------------------------------------------- 转换

const toStatusJson = (status: OtpStatus) => ({
    enabled: status.enabled,
    ...(status.otp
        ? {
              otp: {
                  otp_id: status.otp.otp_id,
                  sign_alg: status.otp.sign_alg,
                  root_public_key: status.otp.root_public_key,
                  recovery_public_key: status.otp.recovery_public_key,
                  created_at: status.otp.created_at,
                  ...(status.otp.rekeyed_at !== null ? { rekeyed_at: status.otp.rekeyed_at } : {}),
              },
          }
        : {}),
    unlocked: status.unlocked,
    ...(status.unlockedUntil !== null ? { unlocked_until: status.unlockedUntil } : {}),
    ...(status.seq !== null ? { seq: status.seq } : {}),
    ...(status.unlocked && status.otp
        ? {
              recovery_slot: status.otp.recovery_slot,
              recovery_slot_signature: status.otp.recovery_slot_signature,
          }
        : {}),
});

const toItemJson = (item: OtpItem) => ({
    id: item.id,
    version: item.version,
    data: item.data,
    change_seq: item.changeSeq,
});

const toResultJson = (result: OtpMutationResult) => ({
    mutation_id: result.mutationId,
    status: result.status,
    ...(result.changeSeq !== null ? { change_seq: result.changeSeq } : {}),
    ...(result.version !== null ? { version: result.version } : {}),
    ...(result.item ? { item: toItemJson(result.item) } : {}),
    ...(result.error ? { error: { code: result.error.code, message: result.error.message } } : {}),
});

// ---------------------------------------------------------------- 路由定义

const tags = ['otp'];
const notApp = errorResponse('不是 App 的会话（app_only）');
const unauthenticated = errorResponse('没有会话或会话已失效');
const notEnabled = errorResponse('验证码器没有启用');
const lockedOut = errorResponse('验证码器没有解锁（otp_locked），或者签名失败太多次、暂时锁定（locked_out）');
const signatureErrors = {
    400: errorResponse('参数不合法，或者挑战过期、用途不对（invalid_challenge）'),
    401: errorResponse('没有会话，或者签名对不上（invalid_signature）'),
} as const;

const getStatus = createRoute({
    method: 'get',
    path: '/api/v1/otp',
    operationId: 'getOtp',
    tags,
    summary: '验证码器的状态',
    description: '是否启用、两把公钥（新手机据此核对换手机拿到的根密钥）、当前会话是否解锁；解锁时还有这条流的序号。',
    middleware: [requireAppSession] as const,
    responses: { 200: ok('状态', OtpStatusSchema), 401: unauthenticated, 403: notApp },
});

const getChallenge = createRoute({
    method: 'get',
    path: '/api/v1/otp/challenge',
    operationId: 'getOtpChallenge',
    tags,
    summary: '签名用的挑战',
    description: '无状态，2 分钟有效，和这个会话、这个用途绑定（docs/07-auth.md 第 12 节）。',
    middleware: [requireAppSession] as const,
    request: { query: z.object({ purpose: z.enum(OTP_PURPOSES) }) },
    responses: { 200: ok('挑战', ChallengeResponseSchema), 401: unauthenticated, 403: notApp },
});

const enable = createRoute({
    method: 'post',
    path: '/api/v1/otp/enable',
    operationId: 'enableOtp',
    tags,
    summary: '启用验证码器',
    description:
        '上传两把签名公钥和恢复密钥槽，根签名、恢复签名各签一次（用途 enable，内容是两把公钥和恢复密钥槽）。' +
        '成功后当前会话直接处于解锁态。',
    middleware: [requireAppSession] as const,
    request: { body: json(EnableSchema) },
    responses: {
        200: ok('启用后的状态', OtpStatusSchema),
        ...signatureErrors,
        403: notApp,
        409: errorResponse('已经启用了（otp_exists）'),
        423: lockedOut,
        503: errorResponse('写保护中，或者部署机密没有配置'),
    },
});

const unlock = createRoute({
    method: 'post',
    path: '/api/v1/otp/unlock',
    operationId: 'unlockOtp',
    tags,
    summary: '解锁',
    description: '根签名（用途 unlock）。解锁态 10 分钟，有请求时顺延，最长 1 小时。签名不对计入这个会话的失败锁定。',
    middleware: [requireAppSession] as const,
    request: { body: json(SignedRequestSchema) },
    responses: {
        200: ok('已解锁', z.object({ unlocked_until: TimestampSchema }).openapi('OtpUnlock')),
        ...signatureErrors,
        403: notApp,
        404: notEnabled,
        423: lockedOut,
    },
});

const lock = createRoute({
    method: 'post',
    path: '/api/v1/otp/lock',
    operationId: 'lockOtp',
    tags,
    summary: '上锁',
    description: '立即生效。本来就没解锁时什么都不做。',
    middleware: [requireAppSession] as const,
    responses: { 204: { description: '已上锁' }, 401: unauthenticated, 403: notApp },
});

const recovery = createRoute({
    method: 'post',
    path: '/api/v1/otp/recovery',
    operationId: 'recoverOtp',
    tags,
    summary: '用恢复密钥取回恢复密钥槽',
    description: '恢复签名（用途 recovery）。不解锁：解开槽、拿到根密钥之后再用根签名解锁。',
    middleware: [requireAppSession] as const,
    request: { body: json(SignedRequestSchema) },
    responses: {
        200: ok(
            '恢复密钥槽',
            z.object({ otp_id: IdSchema, recovery_slot: RecoverySlotSchema }).openapi('OtpRecoverySlot'),
        ),
        ...signatureErrors,
        403: notApp,
        404: notEnabled,
        423: lockedOut,
    },
});

const signRecoverySlot = createRoute({
    method: 'post',
    path: '/api/v1/otp/recovery-slot-signature',
    operationId: 'signOtpRecoverySlot',
    tags,
    summary: '补上恢复密钥槽的签名',
    description:
        '给启用得早、还没有签名的补上（已有时覆盖）：用现在的根签名公钥核对现在的槽，对了才存。' +
        'App 只签自己核对过、和服务端逐字节相同的槽。',
    middleware: [requireAppSession] as const,
    request: {
        body: json(
            z.object({ recovery_slot_signature: SlotSignatureSchema }).openapi('OtpRecoverySlotSignatureRequest'),
        ),
    },
    responses: {
        200: ok(
            '已存下',
            z.object({ ok: z.boolean().openapi({ description: '总是 true' }) }).openapi('OtpRecoverySlotSignatureDone'),
        ),
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话，或者签名对不上（invalid_signature）'),
        403: notApp,
        404: notEnabled,
        409: errorResponse('核对之后别处换过密钥或重置过（conflict）'),
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const disable = createRoute({
    method: 'post',
    path: '/api/v1/otp/disable',
    operationId: 'disableOtp',
    tags,
    summary: '停用验证码器',
    description:
        '根签名（用途 disable），另要最近再次验证过身份（主密码或 Passkey）。删掉验证码器的全部数据，所有会话随之上锁。不可撤销。',
    middleware: [requireAppReauth] as const,
    request: { body: json(SignedRequestSchema) },
    responses: {
        204: { description: '已停用' },
        ...signatureErrors,
        403: errorResponse('不是 App 的会话（app_only），或者需要再次验证身份（reauth_required）'),
        404: notEnabled,
        409: errorResponse('核对签名之后，别处换过密钥，或者重置后又重新启用了（conflict）'),
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const reset = createRoute({
    method: 'post',
    path: '/api/v1/otp/reset',
    operationId: 'resetOtp',
    tags,
    summary: '重置验证码器',
    description:
        '所有手机都丢了、恢复密钥也丢了时用：效果同停用，不要签名，只要最近再次验证过身份（主密码或 Passkey）。没有启用时什么都不做。不可撤销。',
    middleware: [requireAppReauth] as const,
    responses: {
        204: { description: '已重置' },
        401: unauthenticated,
        403: errorResponse('不是 App 的会话（app_only），或者需要再次验证身份（reauth_required）'),
        409: errorResponse('读到之后、删掉之前，别处停用后重新启用了，或者刚刚启用了（conflict）'),
        503: errorResponse('写保护中'),
    },
});

const changes = createRoute({
    method: 'get',
    path: '/api/v1/otp/changes',
    operationId: 'getOtpChanges',
    tags,
    summary: '拉取变更',
    description:
        '(change_seq, id) 排在 (cursor, after) 后面的条目和墓碑，每页最多 100 条（docs/09-sync-protocol.md 第 12.1 节）。' +
        '游标失效时 410 cursor_expired，从 0 重新拉。',
    middleware: [requireAppSession] as const,
    request: {
        query: z.object({
            cursor: z.coerce.number().int().min(0),
            after: IdSchema.optional(),
        }),
    },
    responses: {
        200: ok('变更', ChangesSchema),
        401: unauthenticated,
        403: notApp,
        404: notEnabled,
        410: errorResponse('游标失效（cursor_expired）'),
        423: lockedOut,
    },
});

const push = createRoute({
    method: 'post',
    path: '/api/v1/otp/push',
    operationId: 'pushOtp',
    tags,
    summary: '推送变更',
    description:
        '一次最多 10 个，逐个执行、逐个返回（docs/09-sync-protocol.md 第 12.2 节）。' +
        '执行到一半时别处换了密钥（这个会话随之上锁）是 423 otp_locked，停用、重置了是 404：前面已经写成的，重发时按幂等认出来。',
    middleware: [requireAppSession] as const,
    request: {
        body: json(
            z
                .object({ mutations: z.array(MutationSchema).min(1).max(SYNC.maxMutationsPerPush) })
                .openapi('OtpPushRequest'),
        ),
    },
    responses: {
        200: ok('每个变更的结果', z.object({ results: z.array(MutationResultSchema) }).openapi('OtpPushResponse')),
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        403: notApp,
        404: notEnabled,
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const beginRekey = createRoute({
    method: 'post',
    path: '/api/v1/otp/rekeys',
    operationId: 'beginOtpRekey',
    tags,
    summary: '开始换密钥',
    description: '开一份暂存，30 分钟有效；这个会话之前没提交的作废（docs/09-sync-protocol.md 第 12.3 节）。',
    middleware: [requireAppSession] as const,
    responses: {
        200: ok('暂存', z.object({ id: IdSchema, expires_at: TimestampSchema }).openapi('OtpRekey')),
        401: unauthenticated,
        403: notApp,
        404: notEnabled,
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const stageRekey = createRoute({
    method: 'post',
    path: '/api/v1/otp/rekeys/{id}/items',
    operationId: 'stageOtpRekeyItems',
    tags,
    summary: '上传一批换密钥后的密文',
    description:
        '每批最多 100 条；同一条再传覆盖前一次。版本号是现在的加 1。一份暂存的条数不能超过条数上限' +
        '（`max_otp_items`）和现在的条数里大的那个。',
    middleware: [requireAppSession] as const,
    request: {
        params: IdParam,
        body: json(
            z
                .object({ items: z.array(RekeyItemSchema).min(1).max(OTP.rekeyBatchSize) })
                .openapi('OtpRekeyItemsRequest'),
        ),
    },
    responses: {
        204: { description: '已存下' },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        403: notApp,
        404: errorResponse('验证码器没有启用，或者暂存不存在、已过期'),
        409: errorResponse('这份暂存的条数超过上限（too_many_items）'),
        423: lockedOut,
        503: errorResponse('写保护中'),
        507: errorResponse('数据库容量已达上限（database_full）'),
    },
});

const commitRekey = createRoute({
    method: 'post',
    path: '/api/v1/otp/rekeys/{id}/commit',
    operationId: 'commitOtpRekey',
    tags,
    summary: '提交换密钥',
    description:
        '三个签名（用途 rekey：旧的根签名、新的根签名、新的恢复签名），内容是新的两把公钥、新的恢复密钥槽和暂存的条目清单的摘要。' +
        '暂存的条目必须和现在的一一对应、版本号各加 1，否则 409 conflict（details.reason 是 items_changed，' +
        'details.missing、stale、extra 是对不上的条数；别处换过密钥是 key_changed）。成功后其它会话的验证码器都上锁。',
    middleware: [requireAppSession] as const,
    request: { params: IdParam, body: json(RekeyCommitSchema) },
    responses: {
        200: ok('已换上', z.object({ seq: z.int() }).openapi('OtpRekeyDone')),
        ...signatureErrors,
        403: notApp,
        404: errorResponse('验证码器没有启用，或者暂存不存在、已过期'),
        409: errorResponse('暂存的条目对不上现在的，或者别处换过密钥'),
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const cancelRekey = createRoute({
    method: 'delete',
    path: '/api/v1/otp/rekeys/{id}',
    operationId: 'cancelOtpRekey',
    tags,
    summary: '放弃换密钥',
    middleware: [requireAppSession] as const,
    request: { params: IdParam },
    responses: {
        204: { description: '已放弃' },
        401: unauthenticated,
        403: notApp,
        404: errorResponse('验证码器没有启用，或者暂存不存在'),
        423: lockedOut,
    },
});

const createTransfer = createRoute({
    method: 'post',
    path: '/api/v1/otp/transfers',
    operationId: 'createOtpTransfer',
    tags,
    summary: '新手机发起换手机的中转',
    description:
        '5 分钟过期；这个会话之前的作废。返回的 id 放进新手机显示的二维码（docs/06-crypto-spec.md 第 9.9 节）。',
    middleware: [requireAppSession] as const,
    responses: {
        200: ok('中转', z.object({ id: IdSchema, expires_at: TimestampSchema }).openapi('OtpTransfer')),
        401: unauthenticated,
        403: notApp,
        404: notEnabled,
        429: errorResponse('同时存在的中转太多'),
        503: errorResponse('写保护中'),
    },
});

const getTransfer = createRoute({
    method: 'get',
    path: '/api/v1/otp/transfers/{id}',
    operationId: 'getOtpTransfer',
    tags,
    summary: '旧手机确认之前看中转的来历',
    description: '发起的设备名和登录时间（发起的会话已经没了时不出现）、过期时间、是否已经放入。',
    middleware: [requireAppSession] as const,
    request: { params: IdParam },
    responses: {
        200: ok(
            '中转的来历',
            z
                .object({
                    id: IdSchema,
                    device_name: z.string().optional(),
                    signed_in_at: TimestampSchema.optional(),
                    created_at: TimestampSchema,
                    expires_at: TimestampSchema,
                    ready: z.boolean().openapi({ description: '已经放入了内容' }),
                    own: z.boolean().optional().openapi({
                        description:
                            '这条中转是不是当前这个会话自己发起的（服务端总是给）。为真时不能授权：正常换手机不会这样',
                    }),
                })
                .openapi('OtpTransferInfo'),
        ),
        401: unauthenticated,
        403: notApp,
        404: errorResponse('验证码器没有启用，或者中转不存在、已过期'),
        423: lockedOut,
    },
});

const fillTransfer = createRoute({
    method: 'put',
    path: '/api/v1/otp/transfers/{id}',
    operationId: 'fillOtpTransfer',
    tags,
    summary: '旧手机放入中转内容',
    description: '只能放一次。中转是当前这个会话自己发起的，403 transfer_own_session。',
    middleware: [requireAppSession] as const,
    request: {
        params: IdParam,
        body: json(z.object({ content: TransferContentSchema }).openapi('OtpTransferFill')),
    },
    responses: {
        204: { description: '已放入' },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        403: errorResponse('不是 App 的会话（app_only），或者中转是这个会话自己发起的（transfer_own_session）'),
        404: errorResponse('验证码器没有启用，或者中转不存在、已过期'),
        409: errorResponse('已经放入过了'),
        423: lockedOut,
        503: errorResponse('写保护中'),
    },
});

const takeTransfer = createRoute({
    method: 'post',
    path: '/api/v1/otp/transfers/{id}/take',
    operationId: 'takeOtpTransfer',
    tags,
    summary: '新手机取走中转内容',
    description: '只有发起的会话能取。还没放入时 ready 为假；放入了就返回内容，同时删掉这条中转。',
    middleware: [requireAppSession] as const,
    request: { params: IdParam },
    responses: {
        200: ok(
            '取走的结果',
            z.object({ ready: z.boolean(), content: TransferContentSchema.optional() }).openapi('OtpTransferTake'),
        ),
        401: unauthenticated,
        403: notApp,
        404: errorResponse('验证码器没有启用，或者中转不存在、已过期、不是这个会话发起的'),
        503: errorResponse('写保护中'),
    },
});

const cancelTransfer = createRoute({
    method: 'delete',
    path: '/api/v1/otp/transfers/{id}',
    operationId: 'cancelOtpTransfer',
    tags,
    summary: '新手机取消中转',
    middleware: [requireAppSession] as const,
    request: { params: IdParam },
    responses: { 204: { description: '已取消' }, 401: unauthenticated, 403: notApp },
});

export function registerOtpRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(getStatus, async (c) => c.json(toStatusJson(await c.var.services.otp.status(c.var.session!)), 200));

    app.openapi(getChallenge, async (c) => {
        const { challenge, expiresAt, serverTime } = await c.var.services.otp.challenge(
            c.var.session!,
            c.req.valid('query').purpose,
        );
        return c.json({ challenge, expires_at: expiresAt, server_time: serverTime }, 200);
    });

    app.openapi(enable, async (c) => {
        const body = c.req.valid('json');
        const status = await c.var.services.otp.enable(c.var.session!, {
            otpId: body.otp_id,
            rootPublicKey: body.root_public_key,
            recoveryPublicKey: body.recovery_public_key,
            recoverySlot: body.recovery_slot,
            recoverySlotSignature: body.recovery_slot_signature,
            challenge: body.challenge,
            rootSignature: body.root_signature,
            recoverySignature: body.recovery_signature,
        });
        return c.json(toStatusJson(status), 200);
    });

    app.openapi(unlock, async (c) => {
        const { unlockedUntil } = await c.var.services.otp.unlock(c.var.session!, c.req.valid('json'));
        return c.json({ unlocked_until: unlockedUntil }, 200);
    });

    app.openapi(lock, async (c) => {
        await c.var.services.otp.lock(c.var.session!);
        return c.body(null, 204);
    });

    app.openapi(recovery, async (c) => {
        const { otpId, recoverySlot } = await c.var.services.otp.recovery(c.var.session!, c.req.valid('json'));
        return c.json({ otp_id: otpId, recovery_slot: recoverySlot }, 200);
    });

    app.openapi(signRecoverySlot, async (c) => {
        await c.var.services.otp.signRecoverySlot(c.var.session!, c.req.valid('json').recovery_slot_signature);
        return c.json({ ok: true }, 200);
    });

    app.openapi(disable, async (c) => {
        await c.var.services.otp.disable(c.var.session!, c.req.valid('json'));
        return c.body(null, 204);
    });

    app.openapi(reset, async (c) => {
        await c.var.services.otp.reset();
        return c.body(null, 204);
    });

    app.openapi(changes, async (c) => {
        const { cursor, after } = c.req.valid('query');
        const page = await c.var.services.otp.changes(c.var.session!, cursor, after ?? null);
        return c.json(
            {
                epoch: page.epoch,
                seq: page.seq,
                items: page.items.map(toItemJson),
                deleted: page.deleted.map((entry) => ({ id: entry.id, change_seq: entry.changeSeq })),
                next_cursor: page.nextCursor,
                ...(page.nextAfter !== null ? { next_after: page.nextAfter } : {}),
                has_more: page.hasMore,
                server_time: page.serverTime,
            },
            200,
        );
    });

    app.openapi(push, async (c) => {
        const { mutations } = c.req.valid('json');
        const results = await c.var.services.otp.push(
            c.var.session!,
            mutations.map((m) =>
                m.type === 'item.put'
                    ? {
                          mutationId: m.mutation_id,
                          type: 'item.put' as const,
                          id: m.id,
                          baseVersion: m.base_version,
                          data: m.data ?? '',
                      }
                    : { mutationId: m.mutation_id, type: 'item.purge' as const, id: m.id, baseVersion: m.base_version },
            ),
        );
        return c.json({ results: results.map(toResultJson) }, 200);
    });

    app.openapi(beginRekey, async (c) => {
        const { id, expiresAt } = await c.var.services.otp.beginRekey(c.var.session!);
        return c.json({ id, expires_at: expiresAt }, 200);
    });

    app.openapi(stageRekey, async (c) => {
        await c.var.services.otp.stageRekeyItems(c.var.session!, c.req.valid('param').id, c.req.valid('json').items);
        return c.body(null, 204);
    });

    app.openapi(commitRekey, async (c) => {
        const body = c.req.valid('json');
        const { seq } = await c.var.services.otp.commitRekey(c.var.session!, c.req.valid('param').id, {
            challenge: body.challenge,
            rootSignature: body.root_signature,
            newRootSignature: body.new_root_signature,
            newRecoverySignature: body.new_recovery_signature,
            rootPublicKey: body.root_public_key,
            recoveryPublicKey: body.recovery_public_key,
            recoverySlot: body.recovery_slot,
            recoverySlotSignature: body.recovery_slot_signature,
        });
        return c.json({ seq }, 200);
    });

    app.openapi(cancelRekey, async (c) => {
        await c.var.services.otp.cancelRekey(c.var.session!, c.req.valid('param').id);
        return c.body(null, 204);
    });

    app.openapi(createTransfer, async (c) => {
        const { id, expiresAt } = await c.var.services.otp.createTransfer(c.var.session!);
        return c.json({ id, expires_at: expiresAt }, 200);
    });

    app.openapi(getTransfer, async (c) => {
        const info = await c.var.services.otp.transferInfo(c.var.session!, c.req.valid('param').id);
        return c.json(
            {
                id: info.id,
                ...(info.deviceName !== null ? { device_name: info.deviceName } : {}),
                ...(info.signedInAt !== null ? { signed_in_at: info.signedInAt } : {}),
                created_at: info.createdAt,
                expires_at: info.expiresAt,
                ready: info.ready,
                own: info.own,
            },
            200,
        );
    });

    app.openapi(fillTransfer, async (c) => {
        await c.var.services.otp.fillTransfer(c.var.session!, c.req.valid('param').id, c.req.valid('json').content);
        return c.body(null, 204);
    });

    app.openapi(takeTransfer, async (c) => {
        const { ready, content } = await c.var.services.otp.takeTransfer(c.var.session!, c.req.valid('param').id);
        return c.json({ ready, ...(content !== null ? { content } : {}) }, 200);
    });

    app.openapi(cancelTransfer, async (c) => {
        await c.var.services.otp.cancelTransfer(c.var.session!, c.req.valid('param').id);
        return c.body(null, 204);
    });
}
