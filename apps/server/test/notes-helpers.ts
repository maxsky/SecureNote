// 文件夹、笔记、同步相关测试共用的小工具。
import { env } from 'cloudflare:workers';
import type { Env } from '../src/env';
import { type createClaimedApp, PASSWORD, sessionCookie } from './helpers';

export const db = (env as unknown as Env).DB;

export type Claimed = Awaited<ReturnType<typeof createClaimedApp>>;

/**
 * 重新登录，换上新的会话。测试把时钟拨快很多天之后，原来的会话已经闲置过期了。
 */
export async function relogin(t: Claimed): Promise<void> {
    const res = await t.post('/api/v1/auth/login', { login_auth: PASSWORD, device_name: '测试浏览器', client: 'web' });
    if (res.status !== 200) throw new Error(`重新登录失败：${res.status} ${await res.text()}`);
    t.cookie = sessionCookie(res);
}

/** 接口返回的文件夹。 */
export interface FolderJson {
    id: string;
    parent_id: string | null;
    name: string;
    sort_key: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    change_seq: number;
}

/** 接口返回的笔记元数据。 */
export interface NoteJson {
    id: string;
    folder_id: string | null;
    title: string;
    excerpt: string;
    format: string;
    pinned: boolean;
    schema_version: number;
    content_version: number;
    content_size: number;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    change_seq: number;
}

export interface ResultJson {
    mutation_id: string;
    status: 'ok' | 'adjusted' | 'conflict' | 'gone' | 'rejected';
    change_seq: number | null;
    content_version: number | null;
    folder?: FolderJson;
    note?: NoteJson;
    error?: { code: string; message: string; details?: Record<string, unknown> };
    has_more: boolean;
}

export interface ChangesJson {
    epoch: number;
    seq: number;
    folders: FolderJson[];
    notes: NoteJson[];
    attachments: unknown[];
    deleted: { type: string; id: string }[];
    next_cursor: number;
    has_more: boolean;
}

/** 一个合法形状的 id。同一个 n 总是得到同一个 id。 */
export const id = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

let mutationCounter = 0;
/** 每次调用得到一个新的变更 id。 */
export const mid = (): string => `mutation-${(mutationCounter++).toString().padStart(6, '0')}`;

export type MutationBody = { type: string; id: string; mutation_id?: string } & Record<string, unknown>;

/** 推送一组变更，返回各自的结果。没有写 mutation_id 的自动补一个新的。 */
export async function push(t: Claimed, ...mutations: MutationBody[]): Promise<ResultJson[]> {
    const res = await pushRaw(t, mutations);
    if (res.status !== 200) throw new Error(`推送失败：${res.status} ${await res.text()}`);
    return ((await res.json()) as { results: ResultJson[] }).results;
}

export function pushRaw(t: Claimed, mutations: MutationBody[], scope = 'normal'): Promise<Response> {
    return t.post(
        '/api/v1/sync/push',
        { scope, mutations: mutations.map((m) => ({ mutation_id: mid(), ...m })) },
        { cookie: t.cookie },
    );
}

/** 推送一个变更，返回它的结果。 */
export async function apply(t: Claimed, mutation: MutationBody): Promise<ResultJson> {
    return (await push(t, mutation))[0]!;
}

export const get = (t: Claimed, path: string): Promise<Response> => t.request(path, { headers: { cookie: t.cookie } });

export async function changes(t: Claimed, cursor = 0, limit?: number): Promise<ChangesJson> {
    const res = await get(t, `/api/v1/sync/changes?scope=normal&cursor=${cursor}${limit ? `&limit=${limit}` : ''}`);
    if (res.status !== 200) throw new Error(`拉取失败：${res.status} ${await res.text()}`);
    return (await res.json()) as ChangesJson;
}

/** 新建文件夹的变更。 */
export const folderPut = (n: number, fields: Record<string, unknown> = {}): MutationBody => ({
    type: 'folder.put',
    id: id(n),
    name: `文件夹 ${n}`,
    sort_key: `a${n}`,
    ...fields,
});

/** 新建一篇 Markdown 笔记的变更。 */
export const noteCreate = (n: number, fields: Record<string, unknown> = {}): MutationBody => ({
    type: 'note.create',
    id: id(n),
    title: `笔记 ${n}`,
    format: 'markdown',
    markdown: `# 笔记 ${n}\n\n正文`,
    excerpt: '正文',
    schema_version: 0,
    ...fields,
});

/** 新建一篇富文本笔记的变更。 */
export const richCreate = (n: number, fields: Record<string, unknown> = {}): MutationBody => ({
    type: 'note.create',
    id: id(n),
    title: `笔记 ${n}`,
    format: 'rich',
    doc: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }] }),
    markdown: '正文',
    excerpt: '正文',
    schema_version: 1,
    ...fields,
});

export const contentPut = (
    n: number,
    base: number,
    markdown: string,
    fields: Record<string, unknown> = {},
): MutationBody => ({
    type: 'note.put_content',
    id: id(n),
    base_content_version: base,
    format: 'markdown',
    markdown,
    excerpt: markdown.slice(0, 20),
    schema_version: 0,
    ...fields,
});

/** 直接读数据库里的一行，用来确认接口之外的事实。 */
export const row = <T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null> =>
    db
        .prepare(sql)
        .bind(...params)
        .first<T>();

export const count = async (table: string): Promise<number> =>
    (await row<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n ?? 0;

export const seqOf = async (): Promise<number> =>
    (await row<{ seq: number }>(`SELECT seq FROM sync_meta WHERE scope = 'normal'`))?.seq ?? -1;
