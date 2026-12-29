import { env } from 'cloudflare:workers';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { buildApp } from '../src/app';
import type { AppEnv, Env } from '../src/env';
import type { Clock } from '../src/infra/clock';
import type { ImageCache } from '../src/infra/image-cache';
import type { JsonCache } from '../src/infra/json-cache';
import { toBase64Url } from '../src/infra/crypto';
import { sealCredential } from '../src/infra/secrets';
import type { RequestLogger } from '../src/middleware/request-log';
import { Runtime } from '../src/runtime';
import { credentialContext } from '../src/services/storage.service';
import { mergeStorageConfig } from '../src/settings';
import { createFakeS3, FAKE_S3 } from './fake-s3';

export const ORIGIN = 'http://localhost';
export const INSTANCE_SECRET = 'test-instance-secret-0123456789abcdef-0123456789';
export const SETUP_TOKEN = 'test-setup-token-0123456789abcdef';

/**
 * 附件存储走哪一条路。默认是 R2 绑定；`TEST_STORAGE=s3` 时附件和备份的测试改走 S3 接口：
 * 不给应用 FILES 绑定，在设置里写入一套访问密钥，请求由 fake-s3.ts 转到同一个本地存储桶上。
 */
export const STORAGE_MODE: 'binding' | 's3' =
    (env as { TEST_STORAGE?: string }).TEST_STORAGE === 's3' ? 's3' : 'binding';

/** S3 模式下的假 S3 服务。calls 里记着每一个请求 */
export const fakeS3 = createFakeS3((env as unknown as Env).FILES!);

const isS3Request = (input: RequestInfo | URL): boolean => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(url).hostname.endsWith('.r2.cloudflarestorage.com');
};

/** 把发往 R2 S3 接口的请求交给假的 S3 服务，其余的照旧交给 inner */
export function withFakeS3(inner: typeof fetch): typeof fetch {
    return (input, init) => (isS3Request(input) ? fakeS3.handle(new Request(input, init)) : inner(input, init));
}

/** 可以手动拨动的时钟。 */
export class FakeClock implements Clock {
    constructor(private ms = Date.UTC(2026, 10, 26, 12, 0, 0)) {}
    now(): number {
        return this.ms;
    }
    advance(ms: number): void {
        this.ms += ms;
    }
}

export interface TestAppOptions {
    /**
     * 跨请求的内存状态。默认关掉所有缓存和落库间隔：每个请求都立刻落库、立刻重新读取，
     * 这样测试的结果只取决于数据库里的内容。要测缓存行为时传入自己配置的。
     */
    runtime?: Runtime;
    /** 在第一个请求之前追加路由 */
    extend?: (app: OpenAPIHono<AppEnv>) => void;
    /**
     * createClaimedApp 认领之后把网页会话的闲置时长设成多少。默认 7d：大多数用例会把时钟往后拨一两天、几十天再接着用
     * 认领时的 cookie，它们是按原来固定的 7 天写的，测的也不是会话。传 null 保持服务端的默认值（1d），会话的用例自己测
     */
    webSessionIdle?: '1h' | '6h' | '12h' | '1d' | '3d' | '7d' | null;
    /** 向外发请求用的函数。测分享熔断时传入一个假的 Cloudflare 接口 */
    outbound?: typeof fetch;
    /** 跨请求、跨 Worker 实例的缓存。不传时是本地模拟的 Cache API */
    cache?: JsonCache;
    /** 代取的外部图片的缓存。不传时是本地模拟的 Cache API */
    images?: ImageCache;
    /** 每个请求一条的日志。默认丢掉，免得测试输出里全是它；要检查日志时传入收集用的函数 */
    log?: RequestLogger;
}

/** 定时任务看到的绑定：和正式部署一样有全部机密。S3 模式下没有 FILES 绑定 */
export const deployBindings = (): Env => ({
    ...(env as unknown as Env),
    ...(STORAGE_MODE === 's3' ? { FILES: undefined } : {}),
    INSTANCE_SECRET,
    SETUP_TOKEN,
});

/** 一个测试用的应用实例，带可控的时钟和一组默认的部署机密。 */
export function createTestApp(bindings: Partial<Env> = {}, options: TestAppOptions = {}) {
    const clock = new FakeClock();
    const runtime = options.runtime ?? new Runtime({ flushIntervalMs: 0, refreshIntervalMs: 0, instanceTtlMs: 0 });
    const outbound = STORAGE_MODE === 's3' && options.outbound ? withFakeS3(options.outbound) : options.outbound;
    const app = buildApp({
        clock,
        runtime,
        extend: options.extend,
        outbound,
        cache: options.cache,
        images: options.images,
        log: options.log ?? (() => {}),
    });
    // 默认部署没有 R2：测试环境里虽然配了一个本地模拟的存储桶，默认不交给应用。
    // 要测附件时用 withFiles() 把它传进来。S3 模式下不给绑定，认领之后在设置里写入访问密钥（见 createClaimedApp）
    const s3Files = STORAGE_MODE === 's3' && bindings.FILES !== undefined;
    const base: Env = {
        ...(env as unknown as Env),
        FILES: undefined,
        INSTANCE_SECRET,
        SETUP_TOKEN,
        ...bindings,
        ...(s3Files ? { FILES: undefined } : {}),
    };

    /**
     * 发请求。可以临时覆盖绑定，模拟不同的部署配置；也可以换一个主机名，模拟从别的入口访问。
     * 默认带上网页自己的请求头 X-Requested-With（凭 cookie 认的接口要求带它，middleware/session.ts）；
     * 要模拟在地址栏里直接打开，传 { 'x-requested-with': '' } 去掉它
     */
    const request = (
        path: string,
        init: RequestInit = {},
        override: Partial<Env> = {},
        origin: string = ORIGIN,
    ): Promise<Response> => {
        const headers = new Headers(init.headers);
        if (!headers.has('x-requested-with')) headers.set('x-requested-with', 'XMLHttpRequest');
        else if (headers.get('x-requested-with') === '') headers.delete('x-requested-with');
        return Promise.resolve(app.request(`${origin}${path}`, { ...init, headers }, { ...base, ...override }));
    };

    const send = (
        method: string,
        path: string,
        body: unknown,
        headers: Record<string, string> = {},
        override: Partial<Env> = {},
    ) =>
        request(
            path,
            {
                method,
                headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
                body: JSON.stringify(body),
            },
            override,
        );

    const post = (path: string, body: unknown, headers: Record<string, string> = {}, override: Partial<Env> = {}) =>
        send('POST', path, body, headers, override);

    return { app, clock, runtime, request, send, post, s3Files };
}

/** 本地模拟的 R2 存储桶。传给 createTestApp / createClaimedApp，实例就「启用了附件」。 */
export const withFiles = (): Pick<Env, 'FILES'> => ({ FILES: (env as unknown as Env).FILES });

/** 清空本地模拟的存储桶，包括没完成的分片上传留下的东西。 */
export async function resetBucket(): Promise<void> {
    const bucket = (env as unknown as Env).FILES!;
    for (;;) {
        const listed = await bucket.list({ limit: 1000 });
        if (listed.objects.length === 0) break;
        await bucket.delete(listed.objects.map((object) => object.key));
        if (!listed.truncated) break;
    }
}

/** 没有任何默认机密的请求，用于 meta 这类不依赖机密的接口。 */
export function request(path: string, init?: RequestInit, bindings: Partial<Env> = {}): Promise<Response> {
    return createTestApp().request(path, init, bindings);
}

/** 生成一个合法形状的认证值。真实客户端里它由主密码经 Argon2id 和 HKDF 派生。 */
export const authValue = (seed: number): string => toBase64Url(new Uint8Array(32).fill(seed));

export const SALT = toBase64Url(new Uint8Array(16).fill(7));
export const KDF = { alg: 'argon2id', memory_kib: 65536, iterations: 3, parallelism: 1 } as const;
export const PASSWORD = authValue(1);

/** 认领一个实例，返回应用和认领时得到的会话 cookie。 */
export async function createClaimedApp(bindings: Partial<Env> = {}, options: TestAppOptions = {}) {
    const t = createTestApp(bindings, options);
    const res = await t.post('/api/v1/setup', {
        setup_token: SETUP_TOKEN,
        salt: SALT,
        kdf: KDF,
        login_auth: PASSWORD,
        device_name: '测试浏览器',
        client: 'web',
    });
    if (res.status !== 200) throw new Error(`认领失败：${res.status} ${await res.text()}`);
    if (t.s3Files) await storageOn(t.runtime);
    const cookie = sessionCookie(res);
    const idle = options.webSessionIdle === undefined ? '7d' : options.webSessionIdle;
    if (idle) {
        const set = await t.send('PATCH', '/api/v1/preferences', { web_session_idle: idle }, { cookie });
        if (set.status !== 200) throw new Error(`设置会话的闲置时长失败：${set.status} ${await set.text()}`);
    }
    return { ...t, cookie, device: deviceCookie(res) };
}

/** S3 模式：在设置里写入假 S3 服务的访问密钥，等于主人在设置里开启了附件存储。 */
async function storageOn(runtime: Runtime): Promise<void> {
    const db = (env as unknown as Env).DB;
    const row = await db.prepare('SELECT settings FROM instance').first<{ settings: string }>();
    const config = {
        account_id: FAKE_S3.accountId,
        bucket: FAKE_S3.bucket,
        access_key_id: FAKE_S3.accessKeyId,
        sealed_secret: '',
        enabled_at: 0,
    };
    config.sealed_secret = await sealCredential(INSTANCE_SECRET, FAKE_S3.secretAccessKey, credentialContext(config));
    await db.prepare('UPDATE instance SET settings = ?').bind(mergeStorageConfig(row?.settings, config)).run();
    runtime.invalidateInstance();
}

/**
 * 停用附件存储：返回定时任务该用的绑定。绑定模式下是去掉 FILES；S3 模式下是从设置里删掉访问密钥。
 * 两种情况下记录和文件都还在，重新启用后一切照旧。
 */
export async function storageOff(runtime: Runtime): Promise<Env> {
    if (STORAGE_MODE === 's3') {
        await (env as unknown as Env).DB.prepare(
            "UPDATE instance SET settings = json_remove(settings, '$.storage')",
        ).run();
        runtime.invalidateInstance();
    }
    return { ...deployBindings(), FILES: undefined };
}

/** 从响应里取出会话 cookie，形如 `name=value`，可以直接放进下一个请求的 Cookie 头。 */
export function sessionCookie(res: Response): string {
    const header = res.headers.get('set-cookie') ?? '';
    return header.split(';')[0] ?? '';
}

/** 响应里种下的设备 cookie，形如 `name=value`。没有时是空串。 */
export function deviceCookie(res: Response): string {
    const header = res.headers.getSetCookie().find((value) => value.startsWith('__Host-sn_device='));
    return header?.split(';')[0] ?? '';
}

/** 清空全部表，让每个测试从「未认领」开始。 */
export async function resetDatabase(): Promise<void> {
    const db = (env as unknown as Env).DB;
    await db.batch(
        [
            'otp_rekey_items',
            'otp_rekeys',
            'otp_transfers',
            'otp_items',
            'otp',
            'vault_keyslots',
            'passkeys',
            'vault',
            'shares',
            'note_attachments',
            'uploads',
            'attachments',
            'r2_garbage',
            'backups',
            'note_contents',
            'notes',
            'folders',
            'tombstones',
            'sessions',
            'known_devices',
            'auth_throttle',
            'usage_daily',
            'notify_marks',
            'instance',
            'sync_meta',
        ].map((t) => db.prepare(`DELETE FROM ${t}`)),
    );
}

/**
 * 指向不存在的父行的子行。没有外键（docs/08-data-model.md 第 1 节），删除父行的代码要在同一批里删掉子行，
 * test/setup.ts 在每个测试结束时用它检查。返回每种情况的描述和行数，没有时是空数组。
 */
export async function orphanRows(database: D1Database = (env as unknown as Env).DB): Promise<string[]> {
    const checks: [string, string][] = [
        [
            'note_contents → notes',
            'SELECT COUNT(*) AS n FROM note_contents WHERE note_id NOT IN (SELECT id FROM notes)',
        ],
        [
            'note_attachments → notes',
            'SELECT COUNT(*) AS n FROM note_attachments WHERE note_id NOT IN (SELECT id FROM notes)',
        ],
        [
            'note_attachments → attachments',
            'SELECT COUNT(*) AS n FROM note_attachments WHERE attachment_id NOT IN (SELECT id FROM attachments)',
        ],
        [
            'uploads → attachments',
            'SELECT COUNT(*) AS n FROM uploads WHERE attachment_id NOT IN (SELECT id FROM attachments)',
        ],
        ['shares → notes', 'SELECT COUNT(*) AS n FROM shares WHERE note_id NOT IN (SELECT id FROM notes)'],
        [
            'vault_keyslots → passkeys',
            'SELECT COUNT(*) AS n FROM vault_keyslots WHERE passkey_id IS NOT NULL AND passkey_id NOT IN (SELECT id FROM passkeys)',
        ],
    ];
    const counts = await database.batch<{ n: number }>(checks.map(([, sql]) => database.prepare(sql)));
    return checks.flatMap(([what], i) => {
        const n = counts[i]?.results[0]?.n ?? 0;
        return n > 0 ? [`${what}: ${n}`] : [];
    });
}

/** 发出去的一封邮件：发信接口收到的内容 */
export interface SentEmail {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
}

/**
 * 一个假的发信绑定，连同发件和收件地址。把 bindings 传给 createTestApp / createClaimedApp，实例就「配好了邮件通知」。
 * sent 里是发出去的邮件；failWith 不为 null 时发信接口抛出这个错误。
 */
export function fakeMailer() {
    const state = { sent: [] as SentEmail[], failWith: null as string | null };
    const mailer = {
        send: async (message: SentEmail) => {
            if (state.failWith !== null) throw new Error(state.failWith);
            state.sent.push(message);
            return { messageId: `<${state.sent.length}@example.com>` };
        },
    } as unknown as SendEmail;
    const bindings: Pick<Env, 'MAILER' | 'NOTIFY_FROM' | 'NOTIFY_TO'> = {
        MAILER: mailer,
        NOTIFY_FROM: 'securenote@example.com',
        NOTIFY_TO: 'owner@example.com',
    };
    return { state, bindings, subjects: () => state.sent.map((mail) => mail.subject) };
}
