// 升级测试（yarn e2e:upgrade）的快照：升级前在旧版本上记一份，升级后在当前版本上再记一份，逐项比较。
//
// 快照全部通过接口取（在页面里用 fetch，带着登录的会话），只取旧版本就有的接口。
// 比较的规则是「升级前有的，升级后原样还在」：当前版本可以多出字段（接口只做加法），不能少、不能变。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { deriveLoginAuth, type KdfParams } from '@securenote/crypto';

export const UPGRADE_RESULTS = resolve(import.meta.dirname, '../.results/upgrade');
export const SNAPSHOT_FILE = join(UPGRADE_RESULTS, 'snapshot-before.json');
/** 升级前登录的浏览器状态：会话 cookie、localStorage、IndexedDB。升级后用它打开，看旧的会话和本机缓存还能不能用 */
export const STATE_FILE = join(UPGRADE_RESULTS, 'storage-state.json');

export function requiredEnv(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`缺少环境变量 ${name}。请用 yarn e2e:upgrade 运行升级测试。`);
    return value;
}

/** 一次接口调用的结果：状态码和 JSON（不是 JSON 时是 null） */
export interface Reply {
    status: number;
    body: unknown;
}

export interface Snapshot {
    /** 同步流从头拉到尾：文件夹、笔记的元数据、附件、墓碑 */
    changes: Record<string, unknown[]>;
    head: { epoch: number; seq: number };
    /** 每篇笔记（包括回收站里的）的详情：元数据和正文 */
    notes: Record<string, Reply>;
    /** 每个附件的文件：状态码、字节数、SHA-256；缩略图只看状态码（没有缩略图的是 0） */
    files: Record<string, { status: number; size: number; sha256: string; thumb: number }>;
    trash: Reply;
    shares: Reply;
    /** 访客打开每个分享（不带令牌）得到的状态码和错误码 */
    /** 旧版本里建的一个分享的地址（带令牌）：只在旧版本的快照里有，升级之后真的打开它 */
    sharedLink?: { id: string; token: string; noteId: string };
    backups: Reply;
    /** 每份完成的备份的清单和分段文件：状态码、SHA-256 */
    backupFiles: Record<string, { status: number; sha256: string }>;
    preferences: Reply;
    settings: Reply;
    sessions: Reply;
    capabilities: string[];
}

/** 在页面里（带着会话）读出快照。页面要已经登录、停在实例的某个页面上 */
export function takeSnapshot(page: Page): Promise<Snapshot> {
    return page.evaluate(async () => {
        const get = async (path: string) => {
            const response = await fetch(path, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
            const type = response.headers.get('content-type') ?? '';
            return { status: response.status, body: type.includes('json') ? await response.json() : null };
        };
        const hex = (buffer: ArrayBuffer) =>
            [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

        const changes: Record<string, unknown[]> = {};
        type ChangesPage = Record<string, unknown> & {
            next_cursor: number;
            has_more: boolean;
            epoch: number;
            seq: number;
        };
        let cursor = 0;
        let page: ChangesPage;
        do {
            page = (await get(`/api/v1/sync/changes?scope=normal&cursor=${cursor}`)).body as ChangesPage;
            for (const [key, value] of Object.entries(page)) {
                if (Array.isArray(value)) changes[key] = [...(changes[key] ?? []), ...value];
            }
            cursor = page.next_cursor;
        } while (page.has_more);
        const head = { epoch: page.epoch, seq: page.seq };

        const notes: Record<string, { status: number; body: unknown }> = {};
        for (const note of (changes.notes ?? []) as { id: string }[])
            notes[note.id] = await get(`/api/v1/notes/${note.id}`);

        const files: Record<string, { status: number; size: number; sha256: string; thumb: number }> = {};
        for (const attachment of (changes.attachments ?? []) as { id: string; has_thumb: boolean }[]) {
            const response = await fetch(`/api/v1/files/${attachment.id}`);
            const bytes = await response.arrayBuffer();
            // 只取有缩略图的：没有的会是 404，浏览器把它记成控制台错误
            let thumb = 0;
            if (attachment.has_thumb) {
                const reply = await fetch(`/api/v1/files/${attachment.id}/thumb`);
                await reply.body?.cancel();
                thumb = reply.status;
            }
            files[attachment.id] = {
                status: response.status,
                size: bytes.byteLength,
                sha256: hex(await crypto.subtle.digest('SHA-256', bytes)),
                thumb,
            };
        }

        const backups = await get('/api/v1/backups');
        const backupFiles: Record<string, { status: number; sha256: string }> = {};
        const done = (
            (backups.body as { backups?: { id: string; status: string; chunk_count: number }[] } | null)?.backups ?? []
        ).filter((backup) => backup.status === 'complete');
        for (const backup of done) {
            const names = [
                'manifest.json',
                ...Array.from({ length: backup.chunk_count }, (_, i) => `${String(i).padStart(5, '0')}.ndjson`),
            ];
            for (const name of names) {
                const response = await fetch(`/api/v1/backups/${backup.id}/files/${name}`, {
                    headers: { 'X-Requested-With': 'XMLHttpRequest' },
                });
                backupFiles[`${backup.id}/${name}`] = {
                    status: response.status,
                    sha256: hex(await crypto.subtle.digest('SHA-256', await response.arrayBuffer())),
                };
            }
        }

        const shares = await get('/api/v1/shares');

        const meta = (await get('/api/v1/meta')).body as { capabilities: string[] };
        return {
            changes,
            head,
            notes,
            files,
            trash: await get('/api/v1/trash'),
            shares,
            backups,
            backupFiles,
            preferences: await get('/api/v1/preferences'),
            settings: await get('/api/v1/instance/settings'),
            sessions: await get('/api/v1/sessions'),
            capabilities: meta.capabilities,
        };
    });
}

/**
 * 用主密码再次验证身份（下载备份文件之类的操作要求最近验证过）。认证值在这里派生，和前端的算法一样。
 * 升级之后调用，顺带确认主密码的校验值还对。
 */
export async function reauthenticate(page: Page, password: string): Promise<void> {
    const params = await page.request.get('/api/v1/auth/params');
    expect(params.status()).toBe(200);
    const { salt, kdf } = (await params.json()) as { salt: string; kdf: KdfParams };
    const response = await page.request.post('/api/v1/auth/reauth', {
        data: { login_auth: await deriveLoginAuth(password, salt, kdf) },
        // 凭 cookie 认的请求要带网页自己的请求头（2026-12-01 起，docs/07-auth.md 第 3.4 节），不然是 403
        headers: { origin: new URL(page.url()).origin, 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(response.status(), await response.text()).toBe(200);
}

export function saveSnapshot(snapshot: Snapshot): void {
    mkdirSync(UPGRADE_RESULTS, { recursive: true });
    writeFileSync(SNAPSHOT_FILE, `${JSON.stringify(snapshot, null, 2)}\n`);
}

export function loadSnapshot(): Snapshot {
    return JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as Snapshot;
}

/**
 * 升级之后允许不同的地方，每条都写明为什么。路径的写法见 differences()。
 * - 会话的「最近使用」在每次请求时更新；「是不是当前会话」取决于是哪个会话来问的。
 * - 「下次备份」在一份备份都没有、或者已经到期时就是此刻（BackupService.overview），是算出来的。
 * - 设置项的默认值写在代码里，新版本可以改；实例存着的值（settings.body 的各项）照样要和升级前一样。
 */
const ALLOWED_CHANGES: RegExp[] = [
    /^sessions\.body\.items\[\d+\]\.(last_seen_at|current)$/,
    /^backups\.body\.next_backup_at$/,
    /^settings\.body\.ranges\.\w+\.default$/,
];

/**
 * before 里的每一项在 after 里是否原样还在。after 可以多出字段，数组的长度和顺序要相同。
 * 返回不同之处，每条形如「路径: 升级前 → 升级后」，没有不同时是空数组。
 */
export function differences(before: unknown, after: unknown, path = ''): string[] {
    if (ALLOWED_CHANGES.some((pattern) => pattern.test(path))) return [];
    if (Array.isArray(before)) {
        if (!Array.isArray(after)) return [`${path}: array → ${describe(after)}`];
        if (after.length !== before.length) return [`${path}: ${before.length} items → ${after.length} items`];
        return before.flatMap((item, index) => differences(item, after[index], `${path}[${index}]`));
    }
    if (before !== null && typeof before === 'object') {
        if (after === null || typeof after !== 'object' || Array.isArray(after)) {
            return [`${path}: object → ${describe(after)}`];
        }
        return Object.entries(before).flatMap(([key, value]) =>
            differences(value, (after as Record<string, unknown>)[key], path ? `${path}.${key}` : key),
        );
    }
    return Object.is(before, after) ? [] : [`${path}: ${describe(before)} → ${describe(after)}`];
}

function describe(value: unknown): string {
    const text = JSON.stringify(value);
    return text === undefined ? 'missing' : text.length > 80 ? `${text.slice(0, 77)}...` : text;
}
