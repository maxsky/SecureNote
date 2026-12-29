// Passkey 的接口（docs/10-api.md 第 2.3、2.5 节，docs/07-auth.md 第 5 节）。
//
// 每个流程都是两步：先取参数（服务端同时种下一个签了名的 challenge cookie），
// 浏览器调用认证器之后，再把认证器的回应提交回来。challenge 不落库。
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { DEVICE, PASSKEYS } from '../config';
import type { AppEnv } from '../env';
import { clientIp } from '../infra/http';
import { CHALLENGE } from '../infra/webauthn-challenge';
import { authRateLimit } from '../middleware/rate-limit';
import { requireReauth, requireSession, requireUnlocked } from '../middleware/session';
import type { PasskeyListRow, PasskeyRow } from '../repositories/passkey.repository';
import type { CeremonyStart } from '../services/passkey.service';
import { ClientKindSchema, DeviceNameSchema, grantResponse, SessionGrantSchema } from './auth';
import { IdSchema } from './entities';
import { Base64UrlSchema, errorResponse, TimestampSchema } from './schemas';
import { parseKeyslot, toKeyslotJson, UnlockSchema } from './vault';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } }, required: true });

// ---------------------------------------------------------------- schema

// 这两样是 WebAuthn 规定的结构，原样在服务端的库和浏览器之间传递，这里不逐字段描述
const CeremonyOptionsSchema = z.record(z.string(), z.unknown()).openapi({
    description:
        '交给浏览器的参数，WebAuthn 规定的 JSON 形式。' +
        '用 PublicKeyCredential.parseCreationOptionsFromJSON / parseRequestOptionsFromJSON 转换后调用认证器',
});
const CredentialResponseSchema = z
    .object({ id: z.string().min(1).max(2048) })
    .loose()
    .openapi({ description: '认证器的回应：PublicKeyCredential.toJSON() 的结果' });

const PasskeyNameSchema = z.string().trim().min(1).max(PASSKEYS.nameChars);

const PasskeySchema = z
    .object({
        id: z.string(),
        credential_id: z.string().openapi({
            description:
                '认证器给出的凭据 id（Base64URL）。它不是秘密：客户端靠它把一次断言对应到这一条 Passkey，以及在 PRF 扩展里指定凭据',
        }),
        name: z.string(),
        prf_capable: z.boolean().openapi({ description: '确认过能给出 PRF 输出：可以用来解锁私密笔记本' }),
        has_keyslot: z.boolean().openapi({ description: '已经给它建立了私密笔记本的密钥槽' }),
        created_at: TimestampSchema,
        last_used_at: TimestampSchema.nullable(),
    })
    .openapi('Passkey');

const OptionsSchema = z
    .object({ options: CeremonyOptionsSchema, expires_at: TimestampSchema })
    .openapi('PasskeyOptions', { description: 'expires_at 之后这一次的 challenge 作废，要重新取' });

const UnlockOptionsSchema = z
    .object({
        options: CeremonyOptionsSchema,
        expires_at: TimestampSchema,
        prf_salts: z
            .array(z.object({ credential_id: z.string(), prf_salt: Base64UrlSchema }))
            .openapi({ description: '每个可用的凭据对应的 PRF 输入，放进 PRF 扩展的 evalByCredential' }),
    })
    .openapi('PasskeyUnlockOptions');

const toPasskeyJson = (row: PasskeyRow | PasskeyListRow) => ({
    id: row.id,
    credential_id: row.credential_id,
    name: row.name,
    prf_capable: row.prf_capable === 1,
    has_keyslot: 'has_keyslot' in row ? row.has_keyslot === 1 : false,
    created_at: row.created_at,
    last_used_at: row.last_used_at,
});

// ---------------------------------------------------------------- challenge cookie

function startCeremony<T>(c: Context<AppEnv>, start: CeremonyStart<T>): void {
    setCookie(c, CHALLENGE.cookieName, start.cookie, {
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
        path: '/',
        maxAge: Math.floor(CHALLENGE.ttlMs / 1000),
    });
}

/** 取出 challenge cookie 并清掉它：一个 challenge 只让用一次（在这台浏览器上）。 */
function takeChallenge(c: Context<AppEnv>): string | undefined {
    const cookie = getCookie(c, CHALLENGE.cookieName);
    deleteCookie(c, CHALLENGE.cookieName, { path: '/', secure: true });
    return cookie;
}

// ---------------------------------------------------------------- 路由定义

const unauthenticated = errorResponse('没有会话或会话已失效');
const badCeremony = errorResponse('challenge 不存在或已过期，或者认证器的回应不合法');

const loginOptions = createRoute({
    method: 'post',
    path: '/api/v1/auth/passkey/options',
    operationId: 'getPasskeyLoginOptions',
    tags: ['auth'],
    summary: '生成 Passkey 登录用的 challenge',
    description: '匿名可调用，不写数据库。再次验证身份时也用它。',
    middleware: [authRateLimit] as const,
    responses: {
        200: { description: '交给浏览器的参数', content: { 'application/json': { schema: OptionsSchema } } },
        404: errorResponse('实例尚未认领'),
        429: errorResponse('请求太频繁'),
    },
});

const loginVerify = createRoute({
    method: 'post',
    path: '/api/v1/auth/passkey/verify',
    operationId: 'loginWithPasskey',
    tags: ['auth'],
    summary: '验证 Passkey 的断言并创建会话',
    description: '不受主密码失败锁定的影响。设备 cookie 的做法和主密码登录相同。',
    middleware: [authRateLimit] as const,
    request: {
        body: json(
            z
                .object({ response: CredentialResponseSchema, device_name: DeviceNameSchema, client: ClientKindSchema })
                .openapi('PasskeyLoginRequest'),
        ),
    },
    responses: {
        200: { description: '登录成功', content: { 'application/json': { schema: SessionGrantSchema } } },
        400: badCeremony,
        401: errorResponse('验证没有通过'),
        429: errorResponse('请求太频繁'),
    },
});

const reauth = createRoute({
    method: 'post',
    path: '/api/v1/auth/passkey/reauth',
    operationId: 'reauthWithPasskey',
    tags: ['auth'],
    summary: '用 Passkey 再次验证身份',
    description: '敏感操作之前用，效果与重新输入主密码相同。challenge 用登录的那一个。',
    middleware: [requireSession] as const,
    request: { body: json(z.object({ response: CredentialResponseSchema }).openapi('PasskeyReauthRequest')) },
    responses: {
        200: {
            description: '已验证',
            content: { 'application/json': { schema: z.object({ reauth_at: TimestampSchema }) } },
        },
        400: badCeremony,
        401: errorResponse('没有会话，或者验证没有通过'),
    },
});

const registrationOptions = createRoute({
    method: 'post',
    path: '/api/v1/passkeys/options',
    operationId: 'getPasskeyRegistrationOptions',
    tags: ['passkeys'],
    summary: '生成登记 Passkey 的参数',
    middleware: [requireReauth] as const,
    responses: {
        200: { description: '交给浏览器的参数', content: { 'application/json': { schema: OptionsSchema } } },
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        409: errorResponse('Passkey 的数量已达上限'),
    },
});

const register = createRoute({
    method: 'post',
    path: '/api/v1/passkeys',
    operationId: 'registerPasskey',
    tags: ['passkeys'],
    summary: '完成登记',
    description:
        '登记之后它可以用来登录。能不能用来解锁私密笔记本，要看认证器支不支持 PRF：' +
        '客户端确认之后用 PATCH 把 prf_capable 标上，再在解锁态下为它建立密钥槽。',
    middleware: [requireReauth] as const,
    request: {
        body: json(
            z.object({ response: CredentialResponseSchema, name: PasskeyNameSchema }).openapi('PasskeyRegisterRequest'),
        ),
    },
    responses: {
        200: { description: '登记好的 Passkey', content: { 'application/json': { schema: PasskeySchema } } },
        400: badCeremony,
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        409: errorResponse('这个 Passkey 已经登记过，或者数量已达上限'),
        503: errorResponse('写保护中'),
    },
});

const list = createRoute({
    method: 'get',
    path: '/api/v1/passkeys',
    operationId: 'listPasskeys',
    tags: ['passkeys'],
    summary: '列出已登记的 Passkey',
    middleware: [requireSession] as const,
    responses: {
        200: {
            description: '按登记时间排列',
            content: {
                'application/json': { schema: z.object({ items: z.array(PasskeySchema) }).openapi('PasskeyList') },
            },
        },
        401: unauthenticated,
    },
});

const update = createRoute({
    method: 'patch',
    path: '/api/v1/passkeys/{id}',
    operationId: 'updatePasskey',
    tags: ['passkeys'],
    summary: '改名，或者标记它支持 PRF',
    middleware: [requireSession] as const,
    request: {
        params: z.object({ id: z.string().min(1).max(64) }),
        body: json(
            z
                .object({ name: PasskeyNameSchema.optional(), prf_capable: z.boolean().optional() })
                .openapi('PasskeyUpdateRequest'),
        ),
    },
    responses: {
        200: { description: '更新后的 Passkey', content: { 'application/json': { schema: PasskeySchema } } },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        404: errorResponse('Passkey 不存在'),
        503: errorResponse('写保护中'),
    },
});

const remove = createRoute({
    method: 'delete',
    path: '/api/v1/passkeys/{id}',
    operationId: 'deletePasskey',
    tags: ['passkeys'],
    summary: '删除 Passkey，连同它的密钥槽',
    middleware: [requireReauth] as const,
    request: { params: z.object({ id: z.string().min(1).max(64) }) },
    responses: {
        204: { description: '已删除' },
        401: unauthenticated,
        403: errorResponse('需要再次验证身份'),
        404: errorResponse('Passkey 不存在'),
        503: errorResponse('写保护中'),
    },
});

const putKeyslot = createRoute({
    method: 'post',
    path: '/api/v1/vault/keyslots',
    operationId: 'putVaultPasskeySlot',
    tags: ['vault'],
    summary: '为某个 Passkey 建立私密笔记本的密钥槽',
    description:
        '需要解锁态：客户端用这个 Passkey 的 PRF 输出派生的密钥把 Vault Key 包起来。已有的密钥槽会被换掉。' +
        'PRF 输出只在客户端使用，服务端收到的只有 PRF 的输入（prf_salt）和包好的密文。',
    middleware: [requireUnlocked] as const,
    request: {
        body: json(
            z
                .object({
                    passkey_id: z.string().min(1).max(64),
                    prf_salt: Base64UrlSchema.openapi({ description: '客户端生成的 32 字节随机数' }),
                    id: IdSchema,
                    wrapped_vk: Base64UrlSchema,
                })
                .openapi('VaultPasskeySlotRequest'),
        ),
    },
    responses: {
        204: { description: '已建立' },
        400: errorResponse('参数不合法'),
        401: unauthenticated,
        409: errorResponse('这个 Passkey 不存在，或者没有确认过支持 PRF'),
        423: errorResponse('私密笔记本未解锁'),
        503: errorResponse('写保护中'),
    },
});

const unlockOptions = createRoute({
    method: 'post',
    path: '/api/v1/vault/unlock/passkey/options',
    operationId: 'getPasskeyUnlockOptions',
    tags: ['vault'],
    summary: '生成用 Passkey 解锁私密笔记本的 challenge',
    middleware: [requireSession] as const,
    responses: {
        200: { description: '交给浏览器的参数', content: { 'application/json': { schema: UnlockOptionsSchema } } },
        401: unauthenticated,
        404: errorResponse('没有可以用来解锁的 Passkey'),
    },
});

const unlock = createRoute({
    method: 'post',
    path: '/api/v1/vault/unlock/passkey',
    operationId: 'unlockVaultWithPasskey',
    tags: ['vault'],
    summary: '用 Passkey 解锁私密笔记本',
    description: '断言验证通过后返回这个 Passkey 的密钥槽。不计入二级密码的失败计数，也不受它的锁定影响。',
    middleware: [requireSession] as const,
    request: { body: json(z.object({ response: CredentialResponseSchema }).openapi('PasskeyUnlockRequest')) },
    responses: {
        200: {
            description: '已解锁',
            content: {
                'application/json': { schema: UnlockSchema },
            },
        },
        400: badCeremony,
        401: errorResponse('没有会话，或者验证没有通过'),
        404: errorResponse('这个 Passkey 没有私密笔记本的密钥槽'),
    },
});

export function registerPasskeyRoutes(app: OpenAPIHono<AppEnv>): void {
    app.openapi(loginOptions, async (c) => {
        const start = await c.var.services.passkeys.loginOptions();
        startCeremony(c, start);
        return c.json(
            { options: start.options as unknown as Record<string, unknown>, expires_at: start.expiresAt },
            200,
        );
    });

    app.openapi(loginVerify, async (c) => {
        const body = c.req.valid('json');
        const grant = await c.var.services.passkeys.login(
            takeChallenge(c),
            body.response as unknown as AuthenticationResponseJSON,
            body.device_name,
            body.client,
            clientIp(c.req.raw),
            getCookie(c, DEVICE.cookieName),
        );
        return c.json(grantResponse(c, grant), 200);
    });

    app.openapi(reauth, async (c) => {
        const body = c.req.valid('json');
        const at = await c.var.services.passkeys.reauthenticate(
            c.var.session!,
            takeChallenge(c),
            body.response as unknown as AuthenticationResponseJSON,
        );
        return c.json({ reauth_at: at }, 200);
    });

    app.openapi(registrationOptions, async (c) => {
        const start = await c.var.services.passkeys.registrationOptions();
        startCeremony(c, start);
        return c.json(
            { options: start.options as unknown as Record<string, unknown>, expires_at: start.expiresAt },
            200,
        );
    });

    app.openapi(register, async (c) => {
        const body = c.req.valid('json');
        const row = await c.var.services.passkeys.register(
            takeChallenge(c),
            body.response as unknown as RegistrationResponseJSON,
            body.name,
        );
        return c.json(toPasskeyJson(row), 200);
    });

    app.openapi(list, async (c) => c.json({ items: (await c.var.services.passkeys.list()).map(toPasskeyJson) }, 200));

    app.openapi(update, async (c) => {
        const body = c.req.valid('json');
        const { passkeys } = c.var.services;
        await passkeys.update(c.req.valid('param').id, { name: body.name, prfCapable: body.prf_capable });
        const row = (await passkeys.list()).find((item) => item.id === c.req.valid('param').id)!;
        return c.json(toPasskeyJson(row), 200);
    });

    app.openapi(remove, async (c) => {
        await c.var.services.passkeys.remove(c.req.valid('param').id);
        return c.body(null, 204);
    });

    app.openapi(putKeyslot, async (c) => {
        const body = c.req.valid('json');
        await c.var.services.passkeys.putKeyslot(
            body.passkey_id,
            body.prf_salt,
            parseKeyslot({ id: body.id, wrapped_vk: body.wrapped_vk }),
        );
        return c.body(null, 204);
    });

    app.openapi(unlockOptions, async (c) => {
        const start = await c.var.services.passkeys.unlockOptions();
        startCeremony(c, start);
        return c.json(
            {
                options: start.options as unknown as Record<string, unknown>,
                expires_at: start.expiresAt,
                prf_salts: start.prfSalts.map((item) => ({ credential_id: item.credentialId, prf_salt: item.prfSalt })),
            },
            200,
        );
    });

    app.openapi(unlock, async (c) => {
        const body = c.req.valid('json');
        const grant = await c.var.services.passkeys.unlock(
            c.var.session!,
            takeChallenge(c),
            body.response as unknown as AuthenticationResponseJSON,
        );
        return c.json(
            { unlocked_until: grant.unlockedUntil, vk_id: grant.vkId, keyslot: toKeyslotJson(grant.keyslot) },
            200,
        );
    });
}
