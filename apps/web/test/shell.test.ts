// 外壳里与页面无关的公共逻辑：接口错误的统一处理、版本比较、写保护的恢复时间。
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, CLIENT_ERROR, observeApiErrors, unwrap } from '../app/features/shell/core/api';
import { type ApiGuardContext, createApiGuard, loginPathFor } from '../app/features/shell/core/api-guard';
import { useInstanceStore } from '../app/features/shell/core/instance.store';
import { describeCommonError } from '../app/features/shell/core/texts';
import { shouldPromptReload } from '../app/features/shell/core/version';
import { nextUtcMidnight } from '../app/utils/helper/duration';
import { sourceUrlOf } from '../build/source-url';

function fakeContext(over: Partial<ApiGuardContext> = {}) {
    const context = {
        isAuthenticated: vi.fn(() => true),
        clearSession: vi.fn(),
        currentRoute: vi.fn(() => ({ fullPath: '/notes/abc?x=1', isPublic: false })),
        redirect: vi.fn(),
        markWriteProtected: vi.fn(),
        markQuotaExhausted: vi.fn(),
        ...over,
    };
    return context;
}

describe('接口错误的统一处理', () => {
    it('会话失效：清掉本地会话，回登录页，并记下原来的页面', () => {
        const context = fakeContext();
        createApiGuard(context)(new ApiError('unauthenticated', 401, ''));
        expect(context.clearSession).toHaveBeenCalledOnce();
        expect(context.redirect).toHaveBeenCalledWith('/login?redirect=%2Fnotes%2Fabc%3Fx%3D1');
    });

    it('本来就没登录时，「未登录」不是意外，什么都不做', () => {
        const context = fakeContext({ isAuthenticated: () => false });
        createApiGuard(context)(new ApiError('unauthenticated', 401, ''));
        expect(context.clearSession).not.toHaveBeenCalled();
        expect(context.redirect).not.toHaveBeenCalled();
    });

    it('已经在登录页这类公开页面上时不跳转', () => {
        const context = fakeContext({ currentRoute: () => ({ fullPath: '/login', isPublic: true }) });
        createApiGuard(context)(new ApiError('unauthenticated', 401, ''));
        expect(context.clearSession).toHaveBeenCalledOnce();
        expect(context.redirect).not.toHaveBeenCalled();
    });

    it('首页不用记在 redirect 里', () => {
        expect(loginPathFor('/')).toBe('/login');
        expect(loginPathFor('/trash')).toBe('/login?redirect=%2Ftrash');
    });

    it('写保护：记下服务端给的恢复时间', () => {
        const context = fakeContext();
        createApiGuard(context)(new ApiError('write_protected', 503, '', { retry_after: 3600 }));
        expect(context.markWriteProtected).toHaveBeenCalledWith(3600);
    });

    it('D1 的额度用完：记下恢复时间，与写保护分开记', () => {
        const context = fakeContext();
        createApiGuard(context)(new ApiError('quota_exhausted', 503, '', { retry_after: 600, limit: 'rows_read' }));
        expect(context.markQuotaExhausted).toHaveBeenCalledWith(600);
        expect(context.markWriteProtected).not.toHaveBeenCalled();
        createApiGuard(context)(new ApiError('quota_exhausted', 503, ''));
        expect(context.markQuotaExhausted).toHaveBeenLastCalledWith(null);
    });

    it('会话锁着屏：显示锁屏界面，不清会话、不跳转', () => {
        const sessionLocked = vi.fn();
        const context = fakeContext({ sessionLocked });
        createApiGuard(context)(new ApiError('session_locked', 423, ''));
        expect(sessionLocked).toHaveBeenCalledOnce();
        expect(context.clearSession).not.toHaveBeenCalled();
        expect(context.redirect).not.toHaveBeenCalled();
    });

    it('写保护的响应里没有恢复时间时传 null，由调用方按 UTC 零点算', () => {
        const context = fakeContext();
        createApiGuard(context)(new ApiError('write_protected', 503, ''));
        expect(context.markWriteProtected).toHaveBeenCalledWith(null);
    });

    it('被 Cloudflare Access 拦下：提示重新验证，不清会话、不跳转', () => {
        const accessRequired = vi.fn();
        const context = fakeContext({ accessRequired });
        createApiGuard(context)(new ApiError(CLIENT_ERROR.accessRequired, 401, ''));
        expect(accessRequired).toHaveBeenCalledOnce();
        expect(context.clearSession).not.toHaveBeenCalled();
        expect(context.redirect).not.toHaveBeenCalled();
    });

    it('其它错误不做任何处理', () => {
        const context = fakeContext();
        const guard = createApiGuard(context);
        guard(new ApiError('invalid_credentials', 401, ''));
        guard(new ApiError(CLIENT_ERROR.network, 0, ''));
        guard(new ApiError('rate_limited', 429, ''));
        expect(context.clearSession).not.toHaveBeenCalled();
        expect(context.redirect).not.toHaveBeenCalled();
        expect(context.markWriteProtected).not.toHaveBeenCalled();
    });
});

describe('接口调用的结果', () => {
    afterEach(() => observeApiErrors(null));

    const failing = (status: number, body: unknown) =>
        Promise.resolve({ error: body, response: new Response(null, { status }) });

    it('失败的调用在抛出之前先交给观察者，抛出的是同一个错误', async () => {
        const seen: ApiError[] = [];
        observeApiErrors((error) => seen.push(error));
        const thrown = await unwrap(
            failing(503, { error: { code: 'write_protected', message: 'x', details: { retry_after: 60 } } }),
        ).catch((error: unknown) => error);
        expect(thrown).toBeInstanceOf(ApiError);
        expect(seen).toEqual([thrown]);
        expect((thrown as ApiError).details).toEqual({ retry_after: 60 });
    });

    it('连不上服务器也会通知观察者', async () => {
        const seen: string[] = [];
        observeApiErrors((error) => seen.push(error.code));
        await expect(unwrap(Promise.reject(new TypeError('Failed to fetch')))).rejects.toMatchObject({
            code: CLIENT_ERROR.network,
        });
        expect(seen).toEqual([CLIENT_ERROR.network]);
    });

    it('观察者自己出错时，调用方拿到的仍然是原来的错误', async () => {
        observeApiErrors(() => {
            throw new Error('观察者坏了');
        });
        await expect(unwrap(failing(401, { error: { code: 'unauthenticated', message: 'x' } }))).rejects.toMatchObject({
            code: 'unauthenticated',
        });
    });

    it('401、403 不是约定的错误格式：是前面的 Cloudflare Access 拦下的', async () => {
        for (const status of [401, 403]) {
            await expect(unwrap(failing(status, '<html>Forbidden</html>'))).rejects.toMatchObject({
                code: CLIENT_ERROR.accessRequired,
            });
        }
        // 服务端自己的 401 照旧
        await expect(unwrap(failing(401, { error: { code: 'unauthenticated', message: 'x' } }))).rejects.toMatchObject({
            code: 'unauthenticated',
        });
        // 别的状态码不是约定格式时仍然算「响应不符合预期」
        await expect(unwrap(failing(502, '<html>Bad gateway</html>'))).rejects.toMatchObject({
            code: CLIENT_ERROR.unexpected,
        });
    });

    it('Access 仍然重定向时（拿到的是 opaqueredirect）也认得出来', async () => {
        const response = { ok: false, status: 0, type: 'opaqueredirect' } as Response;
        await expect(unwrap(Promise.resolve({ error: '', response }))).rejects.toMatchObject({
            code: CLIENT_ERROR.accessRequired,
        });
    });

    it('成功的调用不通知观察者', async () => {
        const observer = vi.fn();
        observeApiErrors(observer);
        const data = await unwrap(
            Promise.resolve({ data: { ok: true }, response: new Response(null, { status: 200 }) }),
        );
        expect(data).toEqual({ ok: true });
        expect(observer).not.toHaveBeenCalled();
    });
});

describe('版本比较', () => {
    it('一致时不提示', () => {
        expect(shouldPromptReload('0.1.0', '0.1.0', null)).toBe(false);
    });

    it('不一致时提示', () => {
        expect(shouldPromptReload('0.2.0', '0.1.0', null)).toBe(true);
    });

    it('已经为这个版本刷新过（或点了稍后）就不再提示，避免反复刷新', () => {
        expect(shouldPromptReload('0.2.0', '0.1.0', '0.2.0')).toBe(false);
        // 服务端又更新了一次，重新提示
        expect(shouldPromptReload('0.3.0', '0.1.0', '0.2.0')).toBe(true);
    });

    it('取不到任何一方的版本时不提示', () => {
        expect(shouldPromptReload(null, '0.1.0', null)).toBe(false);
        expect(shouldPromptReload('0.1.0', null, null)).toBe(false);
    });

    it('前端的构建版本（根 package.json）与服务端的版本号是同一个值', () => {
        const root = resolve(import.meta.dirname, '../../..');
        const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };
        const source = readFileSync(resolve(root, 'apps/server/src/version.ts'), 'utf8');
        const serverVersion = source.match(/SERVER_VERSION = '([^']+)'/)?.[1];
        expect(serverVersion).toBe(pkg.version);
    });
});

describe('写保护的恢复时间与提示', () => {
    it('每日预算在下一个 UTC 零点重置', () => {
        expect(nextUtcMidnight(Date.UTC(2026, 10, 26, 12, 0, 0))).toBe(Date.UTC(2026, 10, 27));
        expect(nextUtcMidnight(Date.UTC(2026, 10, 26, 23, 59, 59, 999))).toBe(Date.UTC(2026, 10, 27));
        // 正好在零点时，指的是下一个零点
        expect(nextUtcMidnight(Date.UTC(2026, 10, 27))).toBe(Date.UTC(2026, 10, 28));
    });

    it('写保护和数据库已满有各自的说明', () => {
        expect(describeCommonError(new ApiError('write_protected', 503, '', { retry_after: 7200 }))).toContain(
            '约 2 小时后恢复',
        );
        expect(describeCommonError(new ApiError('database_full', 507, ''))).toContain('数据库已满');
        expect(describeCommonError(new ApiError('quota_exhausted', 503, '', { retry_after: 7200 }))).toContain(
            'Cloudflare 今日的数据库额度已用完，约 2 小时后恢复',
        );
    });

    it('D1 的额度用完：暂停保存，优先于写保护；到点自动解除', () => {
        vi.useFakeTimers();
        try {
            setActivePinia(createPinia());
            const instance = useInstanceStore();
            const now = Date.now();
            expect(instance.writesPaused(now)).toBeNull();
            instance.markWriteProtected(7200, now);
            expect(instance.writesPaused(now)).toBe('write_protected');
            instance.markQuotaExhausted(600, now);
            expect(instance.writesPaused(now)).toBe('quota_exhausted');
            vi.advanceTimersByTime(600_000);
            expect(instance.quotaExhaustedUntil).toBeNull();
            expect(instance.writesPaused(now + 600_000)).toBe('write_protected');
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('图标的打包清单', () => {
    // 只有模板里写死名字的图标会被扫描打包。写在脚本里的（菜单项、工具栏的按钮是数据）要列进
    // nuxt.config.ts 的 clientBundle.icons，漏了的话那个图标在页面上是空的，而且没有任何报错
    const appRoot = resolve(import.meta.dirname, '../app');
    const config = readFileSync(resolve(import.meta.dirname, '../nuxt.config.ts'), 'utf8');
    const listed = new Set(
        [...config.slice(config.indexOf('icons: [')).matchAll(/'(lucide:[\w-]+)'/g)].map((match) => match[1]),
    );

    const scripts = readdirSync(appRoot, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));

    it('脚本里写的图标都在清单里', () => {
        const missing = scripts.flatMap((file) => {
            const source = readFileSync(resolve(appRoot, file), 'utf8');
            return [...source.matchAll(/'(lucide:[\w-]+)'/g)]
                .map((match) => match[1])
                .filter((name) => !listed.has(name))
                .map((name) => `${file}: ${name}`);
        });
        expect(missing).toEqual([]);
    });
});

describe('协议和源代码的地址', () => {
    const repoRoot = resolve(import.meta.dirname, '../../..');

    it.each([
        ['git+https://github.com/someone/SecureNote.git', 'https://github.com/someone/SecureNote'],
        [
            { type: 'git', url: 'git+https://github.com/someone/SecureNote.git' },
            'https://github.com/someone/SecureNote',
        ],
        ['https://gitlab.com/someone/notes/', 'https://gitlab.com/someone/notes'],
        ['git@github.com:someone/SecureNote.git', 'https://github.com/someone/SecureNote'],
        ['git://github.com/someone/SecureNote.git', 'https://github.com/someone/SecureNote'],
        ['github:someone/SecureNote', 'https://github.com/someone/SecureNote'],
        ['someone/SecureNote', 'https://github.com/someone/SecureNote'],
        ['gitlab:someone/notes', 'https://gitlab.com/someone/notes'],
        ['https://user:secret@example.com/repo.git', 'https://example.com/repo'],
    ])('package.json 的 repository %j 换成 %s', (repository, expected) => {
        expect(sourceUrlOf(repository)).toBe(expected);
    });

    it.each([undefined, null, '', 42, { url: '' }, 'ftp://example.com/repo', 'not a url'])(
        '认不出来的 %j 给 null',
        (repository) => {
            expect(sourceUrlOf(repository)).toBeNull();
        },
    );

    it('仓库根目录有 AGPL 的全文，每个 package.json 都写着同一个协议和作者', () => {
        expect(readFileSync(resolve(repoRoot, 'LICENSE'), 'utf8')).toMatch(
            /^\s*GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/,
        );
        const manifests = [
            'package.json',
            'apps/server/package.json',
            'apps/web/package.json',
            // 只看目录：macOS 的 Finder 会在这里留下 .DS_Store
            ...readdirSync(resolve(repoRoot, 'packages'), { withFileTypes: true })
                .filter((entry) => entry.isDirectory())
                .map((entry) => `packages/${entry.name}/package.json`),
        ];
        for (const file of manifests) {
            const pkg = JSON.parse(readFileSync(resolve(repoRoot, file), 'utf8')) as {
                license?: string;
                author?: { name?: string; email?: string; url?: string };
            };
            expect(pkg.license, file).toBe('AGPL-3.0-or-later');
            expect(pkg.author, file).toEqual({ name: 'Max Sky', email: 'maxosky@gmail.com', url: 'https://maxsky.cc' });
        }
        const root = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as { repository?: unknown };
        expect(sourceUrlOf(root.repository)).not.toBeNull();
    });
});
