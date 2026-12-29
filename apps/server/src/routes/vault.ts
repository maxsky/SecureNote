// 私密笔记本的门（docs/10-api.md 第 2.5 节，docs/07-auth.md 第 7 节）：状态、创建、解锁、上锁、换二级密码、重新生成恢复密钥，
// 以及 App 的指纹解锁用的设备解锁凭据。
//
// 私密的文件夹、笔记、附件不在这里：它们走同步接口的私密流（scope=vault）和附件接口，都要求解锁态。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { ENVELOPE_KIND, VAULT } from '../config';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { isEnvelope } from '../infra/crypto';
import { requireReauth, requireSession, requireUnlocked } from '../middleware/session';
import type { KeyslotRow } from '../repositories/vault.repository';
import type { VaultStatus } from '../services/vault.service';
import { IdSchema } from './entities';
import { Base64UrlSchema, errorResponse, KdfParamsSchema, TimestampSchema } from './schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

// ---------------------------------------------------------------- schema

const AuthValueSchema = Base64UrlSchema.openapi({
    description: '认证值：二级密码（或恢复密钥）在客户端派生出来的 32 字节。服务端只存它的 HMAC',
});

const WrappedVaultKeySchema = Base64UrlSchema.max(VAULT.wrappedKeyChars).openapi({
    description: '被加密的 Vault Key：密文信封，种类 1',
});

const NewKeyslotSchema = z
    .object({
        id: IdSchema.openapi({ description: '密钥槽的 id，由客户端生成。它是密文的附加认证数据的一部分' }),
        wrapped_vk: WrappedVaultKeySchema,
    })
    .openapi('NewKeyslot');

const KeyslotSchema = z
    .object({
        id: IdSchema,
        kind: z.enum(['password', 'recovery', 'passkey']),
        wrapped_vk: WrappedVaultKeySchema,
    })
    .openapi('Keyslot', { description: '密钥槽。只有通过认证之后才会返回' });

const VaultParamsSchema = z
    .object({
        vk_id: IdSchema.openapi({ description: '当前 Vault Key 的 id' }),
        kdf_salt: Base64UrlSchema,
        kdf: KdfParamsSchema,
        created_at: TimestampSchema,
        password_changed_at: TimestampSchema,
    })
    .openapi('VaultParams');

const VaultStatusSchema = z
    .object({
        exists: z.boolean().openapi({ description: '私密笔记本是否已经创建' }),
        unlocked: z.boolean().openapi({ description: '当前会话是否处于解锁态' }),
        unlocked_until: TimestampSchema.nullable().openapi({ description: '解锁态到何时为止。有请求时会顺延' }),
        // 没有创建时不出现，而不是给 null（见 MutationResult 的说明）
        params: VaultParamsSchema.optional(),
        passkey_unlock: z.boolean().openapi({ description: '有没有可以用来解锁的 Passkey' }),
        device_unlock: z
            .boolean()
            .openapi({ description: '这个会话登记过设备解锁凭据没有（App 开着指纹解锁）。网页的会话总是 false' }),
    })
    .openapi('VaultStatus');

const VaultCreateSchema = z
    .object({
        vk_id: IdSchema.openapi({ description: 'Vault Key 的 id，由客户端生成' }),
        kdf_salt: Base64UrlSchema.openapi({ description: '客户端生成的 16 字节盐' }),
        kdf: KdfParamsSchema,
        password_auth: AuthValueSchema,
        recovery_auth: AuthValueSchema,
        password_slot: NewKeyslotSchema,
        recovery_slot: NewKeyslotSchema,
    })
    .openapi('VaultCreateRequest');

const UnlockRequestSchema = z
    .object({
        method: z.enum(['password', 'recovery']),
        auth: AuthValueSchema,
    })
    .openapi('VaultUnlockRequest');

export const UnlockSchema = z
    .object({
        unlocked_until: TimestampSchema,
        vk_id: IdSchema,
        keyslot: KeyslotSchema,
    })
    .openapi('VaultUnlock');

const DeviceCredentialSchema = Base64UrlSchema.openapi({
    description:
        'App 生成的 32 字节随机数。和 Vault Key 一起由要求指纹的 Keystore 密钥加密存在手机上，服务端只存它的 HMAC',
});

const DeviceRegisterSchema = z.object({ credential: DeviceCredentialSchema }).openapi('VaultDeviceRequest');

const DeviceUnlockSchema = z
    .object({
        unlocked_until: TimestampSchema,
        vk_id: IdSchema.openapi({
            description: '当前 Vault Key 的 id。和手机上数据块里的对不上，说明私密笔记本在别处重建过',
        }),
    })
    .openapi('VaultDeviceUnlock');

const PasswordChangeSchema = z
    .object({
        current_method: z.enum(['password', 'recovery']).optional().openapi({
            description:
                'current_auth 是当前的二级密码还是恢复密钥派生的，不填是二级密码。实例有 vault_password_reset 能力时才能填 recovery',
        }),
        current_auth: AuthValueSchema.openapi({ description: '当前的二级密码（或恢复密钥）派生的认证值' }),
        kdf_salt: Base64UrlSchema.openapi({ description: '新生成的 16 字节盐' }),
        kdf: KdfParamsSchema,
        password_auth: AuthValueSchema.openapi({ description: '新的二级密码派生的认证值' }),
        password_slot: NewKeyslotSchema,
    })
    .openapi('VaultPasswordRequest');

const RecoveryChangeSchema = z
    .object({
        current_auth: AuthValueSchema.openapi({ description: '当前的二级密码派生的认证值' }),
        recovery_auth: AuthValueSchema.openapi({ description: '新的恢复密钥派生的认证值' }),
        recovery_slot: NewKeyslotSchema,
    })
    .openapi('VaultRecoveryRequest');

// ---------------------------------------------------------------- 转换

export const toVaultStatusJson = (status: VaultStatus) => ({
    exists: status.exists,
    unlocked: status.unlocked,
    unlocked_until: status.unlockedUntil,
    ...(status.params
        ? {
              params: {
                  vk_id: status.params.vkId,
                  kdf_salt: status.params.kdfSalt,
                  kdf: status.params.kdf,
                  created_at: status.params.createdAt,
                  password_changed_at: status.params.passwordChangedAt,
              },
          }
        : {}),
    passkey_unlock: status.passkeyUnlock,
    device_unlock: status.deviceUnlock,
});

export const toKeyslotJson = (row: KeyslotRow) => ({
    id: row.id,
    kind: row.kind as 'password' | 'recovery' | 'passkey',
    wrapped_vk: row.wrapped_vk,
});

/** 提交上来的密钥槽：密文必须确实是一个「种类 1」的信封，长度正好是包着 32 字节的那么长。 */
export function parseKeyslot(slot: { id: string; wrapped_vk: string }): { id: string; wrappedVk: string } {
    if (!isEnvelope(slot.wrapped_vk, ENVELOPE_KIND.keyslot, VAULT.wrappedKeyChars, VAULT.wrappedKeyChars)) {
        throw new AppError(400, 'invalid_request', 'The key slot ciphertext is not a valid envelope');
    }
    return { id: slot.id, wrappedVk: slot.wrapped_vk };
}

// ---------------------------------------------------------------- 路由定义

const unauthenticated = errorResponse('没有会话或会话已失效');
const locked = errorResponse('私密笔记本未解锁，或者失败次数过多被暂时锁定（看错误码）');

const getVault = createRoute({
    method: 'get',
    path: '/api/v1/vault',
    operationId: 'getVault',
    tags: ['vault'],
    summary: '私密笔记本的状态',
    description: '是否已经创建、当前会话是否解锁，以及解锁之前客户端就需要的盐和 KDF 参数。',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '状态', content: { 'application/json': { schema: VaultStatusSchema } } },
        401: unauthenticated,
    },
});

const createVault = createRoute({
    method: 'post',
    path: '/api/v1/vault',
    operationId: 'createVault',
    tags: ['vault'],
    summary: '创建私密笔记本',
    description:
        'Vault Key 由客户端生成，从不以明文离开客户端。这里提交的是两个认证值和两个已经加密好的密钥槽' +
        '（二级密码、恢复密钥）。创建成功后当前会话直接处于解锁态。',
    middleware: [requireReauth] as const,
    request: { body: json(VaultCreateSchema) },
    responses: {
        200: { description: '创建后的状态', content: { 'application/json': { schema: VaultStatusSchema } } },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        409: errorResponse('私密笔记本已经创建过了'),
        503: errorResponse('写保护中，或者部署机密没有配置'),
    },
});

const unlockVault = createRoute({
    method: 'post',
    path: '/api/v1/vault/unlock',
    operationId: 'unlockVault',
    tags: ['vault'],
    summary: '解锁',
    description:
        '用二级密码或恢复密钥派生的认证值解锁。通过之后返回对应的密钥槽，客户端用它解出 Vault Key。' +
        '同一会话连续失败 5 次后锁定，之后每次失败锁定时间翻倍；所有会话合计连续失败 10 次后全局锁定。',
    middleware: [requireSession] as const,
    request: { body: json(UnlockRequestSchema) },
    responses: {
        200: { description: '已解锁', content: { 'application/json': { schema: UnlockSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话，或者密码（恢复密钥）不正确'),
        404: errorResponse('私密笔记本还没有创建'),
        423: errorResponse('失败次数过多，暂时锁定。details.retry_after 是还要等的秒数'),
    },
});

const lockVault = createRoute({
    method: 'post',
    path: '/api/v1/vault/lock',
    operationId: 'lockVault',
    tags: ['vault'],
    summary: '上锁',
    description: '立即生效。本来就没解锁时什么都不做。',
    middleware: [requireSession] as const,
    responses: { 204: { description: '已上锁' }, 401: unauthenticated },
});

const registerDevice = createRoute({
    method: 'put',
    path: '/api/v1/vault/device',
    operationId: 'registerVaultDevice',
    tags: ['vault'],
    summary: '登记设备解锁凭据（App 打开指纹解锁）',
    description:
        '需要解锁态，并且最近 5 分钟内再次验证过主密码（偷到会话令牌、碰上解锁态的人不能借它把解锁态变成随时能续，' +
        '2026-12-08 安全自查），只有 App 的会话能用。凭据记在当前会话上，已有的被换掉；会话被吊销、私密笔记本被删除或重建时随之作废。' +
        '之后这个会话可以用它解锁（POST /vault/unlock/device），不用输入二级密码。',
    middleware: [requireUnlocked, requireReauth] as const,
    request: { body: json(DeviceRegisterSchema) },
    responses: {
        204: { description: '已登记' },
        400: errorResponse('参数不合法，或者不是 App 的会话'),
        401: unauthenticated,
        403: errorResponse('要先再次验证主密码（reauth_required）'),
        423: locked,
    },
});

const forgetDevice = createRoute({
    method: 'delete',
    path: '/api/v1/vault/device',
    operationId: 'forgetVaultDevice',
    tags: ['vault'],
    summary: '作废当前会话的设备解锁凭据（App 关掉指纹解锁）',
    description: '不要求解锁态。本来就没有时什么都不做。',
    middleware: [requireSession] as const,
    responses: { 204: { description: '已作废' }, 401: unauthenticated },
});

const unlockWithDevice = createRoute({
    method: 'post',
    path: '/api/v1/vault/unlock/device',
    operationId: 'unlockVaultWithDevice',
    tags: ['vault'],
    summary: '用设备解锁凭据解锁（App 的指纹解锁）',
    description:
        'Vault Key 已经在手机上由指纹解开，这里只让当前会话进入解锁态，不返回密钥槽。' +
        '不计入二级密码的失败计数，也不受它的锁定影响。',
    middleware: [requireSession] as const,
    request: { body: json(DeviceRegisterSchema) },
    responses: {
        200: { description: '已解锁', content: { 'application/json': { schema: DeviceUnlockSchema } } },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话，或者凭据不对（这个会话没有登记过，或者已经作废）'),
        404: errorResponse('私密笔记本还没有创建'),
    },
});

const changePassword = createRoute({
    method: 'put',
    path: '/api/v1/vault/password',
    operationId: 'changeVaultPassword',
    tags: ['vault'],
    summary: '修改二级密码',
    description:
        '需要解锁态，并且重新提交当前的二级密码；忘了的可以改用恢复密钥。只重写二级密码槽，Vault Key、恢复密钥和数据都不变。',
    middleware: [requireUnlocked] as const,
    request: { body: json(PasswordChangeSchema) },
    responses: {
        204: { description: '已修改' },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话，或者当前的二级密码（或恢复密钥）不正确'),
        409: errorResponse('二级密码刚刚在别处被修改'),
        423: locked,
        503: errorResponse('写保护中'),
    },
});

const changeRecovery = createRoute({
    method: 'put',
    path: '/api/v1/vault/recovery',
    operationId: 'regenerateVaultRecovery',
    tags: ['vault'],
    summary: '重新生成恢复密钥',
    description: '需要解锁态，并且重新提交当前的二级密码。旧的恢复密钥从此作废。',
    middleware: [requireUnlocked] as const,
    request: { body: json(RecoveryChangeSchema) },
    responses: {
        204: { description: '已更换' },
        400: errorResponse('参数不合法'),
        401: errorResponse('没有会话，或者当前的二级密码不正确'),
        409: errorResponse('二级密码刚刚在别处被修改'),
        423: locked,
        503: errorResponse('写保护中'),
    },
});

const exportKeys = createRoute({
    method: 'get',
    path: '/api/v1/vault/keyslots',
    operationId: 'exportVaultKeyslots',
    tags: ['vault'],
    summary: '加密导出用：盐、参数和两个必备的密钥槽',
    description:
        '私密笔记本的加密导出把密文原样带走，要在别处解开还需要这几样。' +
        '需要解锁态，并且最近再次验证过身份。Passkey 的密钥槽不在其中。',
    middleware: [requireUnlocked, requireReauth] as const,
    responses: {
        200: {
            description: '导出要带走的密钥材料（都是密文或公开的参数）',
            content: {
                'application/json': {
                    schema: z
                        .object({ params: VaultParamsSchema, keyslots: z.array(KeyslotSchema) })
                        .openapi('VaultKeyExport'),
                },
            },
        },
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        404: errorResponse('私密笔记本还没有创建'),
        423: locked,
    },
});

const deleteVault = createRoute({
    method: 'delete',
    path: '/api/v1/vault',
    operationId: 'deleteVault',
    tags: ['vault'],
    summary: '删除私密笔记本',
    description:
        '只能删除空的私密笔记本：里面还有文件夹或笔记（回收站里的也算）时返回 409，' +
        'details 里的 notes 和 folders 是还剩多少。主人要先自己把内容彻底删除。' +
        '删除的是校验值和全部密钥槽；之后可以重新创建。需要最近再次验证过身份，不要求解锁态。',
    middleware: [requireReauth] as const,
    responses: {
        204: { description: '已删除' },
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        404: errorResponse('私密笔记本还没有创建'),
        409: errorResponse('私密笔记本里还有内容'),
        503: errorResponse('写保护中'),
    },
});

const resetVault = createRoute({
    method: 'post',
    path: '/api/v1/vault/reset',
    operationId: 'resetVault',
    tags: ['vault'],
    summary: '重建私密笔记本：清空里面的全部内容',
    description:
        '给「二级密码和恢复密钥都丢了」准备的：里面的内容已经读不出来，整个清掉，之后重新创建。' +
        '与删除不同，它不要求里面是空的，也不要求解锁态；需要最近再次验证过身份。不可撤销。' +
        '内容多时分几次完成：done 为 false 时用同样的请求再来一次。',
    middleware: [requireReauth] as const,
    responses: {
        200: {
            description: '进度',
            content: {
                'application/json': {
                    schema: z
                        .object({
                            done: z.boolean().openapi({ description: '已经全部清完，私密笔记本不存在了' }),
                            notes: z.int().openapi({ description: '还剩多少篇笔记没清' }),
                            folders: z.int(),
                        })
                        .openapi('VaultResetProgress'),
                },
            },
        },
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        404: errorResponse('私密笔记本还没有创建'),
        503: errorResponse('写保护中'),
    },
});

export function registerVaultRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(resetVault, async (c) => c.json(await c.var.services.vaultReset.step(c.var.session!), 200));

    app.openapi(deleteVault, async (c) => {
        await c.var.services.vault.remove(c.var.session!);
        return c.body(null, 204);
    });

    app.openapi(exportKeys, async (c) => {
        const { vault, keyslots } = await c.var.services.vault.exportKeys();
        return c.json(
            {
                params: {
                    vk_id: vault.vk_id,
                    kdf_salt: vault.kdf_salt,
                    kdf: JSON.parse(vault.kdf_params) as z.infer<typeof KdfParamsSchema>,
                    created_at: vault.created_at,
                    password_changed_at: vault.password_changed_at,
                },
                keyslots: keyslots.map(toKeyslotJson),
            },
            200,
        );
    });

    app.openapi(getVault, async (c) =>
        c.json(toVaultStatusJson(await c.var.services.vault.status(c.var.session!)), 200),
    );

    app.openapi(createVault, async (c) => {
        const body = c.req.valid('json');
        const session = c.var.session!;
        await c.var.services.vault.create(session, {
            vkId: body.vk_id,
            kdfSalt: body.kdf_salt,
            kdf: body.kdf,
            passwordAuth: body.password_auth,
            recoveryAuth: body.recovery_auth,
            passwordSlot: parseKeyslot(body.password_slot),
            recoverySlot: parseKeyslot(body.recovery_slot),
        });
        return c.json(toVaultStatusJson(await c.var.services.vault.status(session)), 200);
    });

    app.openapi(unlockVault, async (c) => {
        const body = c.req.valid('json');
        const grant = await c.var.services.vault.unlock(c.var.session!, body.method, body.auth);
        return c.json(
            { unlocked_until: grant.unlockedUntil, vk_id: grant.vkId, keyslot: toKeyslotJson(grant.keyslot) },
            200,
        );
    });

    app.openapi(registerDevice, async (c) => {
        await c.var.services.vault.registerDevice(c.var.session!, c.req.valid('json').credential);
        return c.body(null, 204);
    });

    app.openapi(forgetDevice, async (c) => {
        await c.var.services.vault.forgetDevice(c.var.session!);
        return c.body(null, 204);
    });

    app.openapi(unlockWithDevice, async (c) => {
        const grant = await c.var.services.vault.unlockWithDevice(c.var.session!, c.req.valid('json').credential);
        return c.json({ unlocked_until: grant.unlockedUntil, vk_id: grant.vkId }, 200);
    });

    app.openapi(lockVault, async (c) => {
        await c.var.services.vault.lock(c.var.session!);
        return c.body(null, 204);
    });

    app.openapi(changePassword, async (c) => {
        const body = c.req.valid('json');
        await c.var.services.vault.changePassword(c.var.session!, {
            currentMethod: body.current_method ?? 'password',
            currentAuth: body.current_auth,
            kdfSalt: body.kdf_salt,
            kdf: body.kdf,
            passwordAuth: body.password_auth,
            passwordSlot: parseKeyslot(body.password_slot),
        });
        return c.body(null, 204);
    });

    app.openapi(changeRecovery, async (c) => {
        const body = c.req.valid('json');
        await c.var.services.vault.regenerateRecovery(c.var.session!, {
            currentAuth: body.current_auth,
            recoveryAuth: body.recovery_auth,
            recoverySlot: parseKeyslot(body.recovery_slot),
        });
        return c.body(null, 204);
    });
}
