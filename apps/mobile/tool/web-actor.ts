// 验收脚本里的「Web」一侧（tool/acceptance.py）：在电脑上直接调实例的接口，不经过手机。
// App 的集成测试里扮演 Web 的客户端也在手机上，和 App 走同一个转发的端口，App 断网时它也断了；
// 这里的请求从电脑直接发给本机的实例，App 断网期间也能写。
//
//   node --import tsx apps/mobile/tool/web-actor.ts --base http://localhost:8791 <命令>
//
// 命令：
//   offline-edits  App 断网期间 Web 一侧的改动：改「行程安排」的正文（和 App 的改动冲突）、在「工作」里新建一篇、
//                  给「生活」改名。打印一行 JSON
//   dump           服务端普通流的文件夹和笔记：名字、所在的文件夹、删了没有、正文的 Markdown。打印一行 JSON
//   vault-seed     私密笔记本的验收（M11，tool/acceptance.py --vault）：建私密笔记本（二级密码每次随机），写一个文件夹、
//                  两篇富文本笔记，其中一篇引用一张加密上传的图。名称、标题、正文、图片的字节每次都不一样，App 那边
//                  拿它们当明文的标记去找残留。打印一行 JSON（含二级密码）
//   vault-dump     用二级密码解锁，解开私密流里的全部文件夹、笔记、正文和附件（附件给明文的 SHA-256）。打印一行 JSON
//   compat-seed    新旧版本的兼容测试（tool/compat.py、integration_test/compat_test.dart）：普通区一个文件夹、里面一篇
//                  Markdown 笔记，再照 vault-seed 建私密笔记本。名称、正文每次都不一样。打印一行 JSON
//   upgrade-seed   升级测试（tool/upgrade.py、integration_test/upgrade_seed_test.dart）：普通区一个文件夹，里面一篇引用
//                  一张普通附件（明文上传）的富文本笔记、一篇等着手机断网时插入附件的 Markdown 笔记，再照 vault-seed 建
//                  私密笔记本。图片每次都不一样，返回它明文中间的一段字节，App 那边拿它找缓存里的明文。打印一行 JSON
//
// 私密笔记本的建立、加密写入和解密都直接调 Web 的代码（apps/web 的 vault-setup.ts、vault-library.ts、
// vault-attachments.ts、upload.ts），这里只补上 Node 里发请求的那一层（带会话令牌，不经过浏览器）。
// 「Web 一侧解开一致」核对的就是 Web 的实现，不只是两边共用的加密向量。
//
// 登录用测试实例的主密码（tool/test-password.ts），会话令牌记在系统临时目录里，下次接着用（登录接口每分钟有次数限制）。
// vault-seed 生成的二级密码也记在系统临时目录里，给 vault-dump 用；tool/acceptance.py 开始时删掉。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type {
    Attachment,
    components,
    KdfParams,
    MutationResult,
    SyncChanges,
    SyncHead,
    UploadSession,
} from '@securenote/api-contract';
import * as vaultCrypto from '@securenote/crypto';
import { deriveLoginAuth } from '@securenote/crypto';
import type { AttachmentsGateway } from '../../web/app/features/attachments/core/attachments.gateway';
import { type UploadDeps, uploadFile } from '../../web/app/features/attachments/core/upload';
import { createSealer, openAttachment, openFile } from '../../web/app/features/attachments/core/vault-attachments';
import { ApiError } from '../../web/app/features/shell/core/api';
import type { VaultStreamApi } from '../../web/app/features/vault/core/vault.api';
import { VaultLibrary, type VaultKeys } from '../../web/app/features/vault/core/vault-library';
import { prepareVault } from '../../web/app/features/vault/core/vault-setup';
import { newMutationId, uuidv7 as webId } from '../../web/app/utils/helper/id';
import { keyBetween } from '../../web/app/utils/helper/sort-key';
import { TEST_PASSWORD } from './test-password';

const args = process.argv.slice(2);
const baseIndex = args.indexOf('--base');
if (baseIndex < 0 || !args[baseIndex + 1]) throw new Error('missing --base <instance url>');
const base = args[baseIndex + 1]!.replace(/\/$/, '');
const command = args.filter((_, i) => i !== baseIndex && i !== baseIndex + 1)[0];
const sessionFile = join(tmpdir(), `securenote-web-actor-${new URL(base).port}.json`);

type Json = Record<string, unknown>;

async function request(method: string, path: string, token: string | null, body?: unknown): Promise<Response> {
    return fetch(`${base}${path}`, {
        method,
        headers: {
            'content-type': 'application/json',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

/** 主密码派生的登录认证值（登录和再次验证都用它） */
async function loginAuth(): Promise<string> {
    const params = (await (await request('GET', '/api/v1/auth/params', null)).json()) as { salt: string; kdf: never };
    return deriveLoginAuth(TEST_PASSWORD, params.salt, params.kdf);
}

async function login(): Promise<string> {
    const response = await request('POST', '/api/v1/auth/login', null, {
        login_auth: await loginAuth(),
        device_name: 'acceptance (web)',
        client: 'app',
    });
    if (!response.ok) throw new Error(`login failed: ${response.status} ${await response.text()}`);
    const token = ((await response.json()) as { token: string }).token;
    writeFileSync(sessionFile, JSON.stringify({ base, token }));
    return token;
}

let token: string | null = null;
if (existsSync(sessionFile)) {
    const saved = JSON.parse(readFileSync(sessionFile, 'utf8')) as { base: string; token: string };
    if (saved.base === base) token = saved.token;
}

/** 带会话调接口；会话不认了（实例是新起的）就重新登录一次 */
async function api(method: string, path: string, body?: unknown): Promise<Json> {
    token ??= await login();
    let response = await request(method, path, token, body);
    if (response.status === 401) {
        token = await login();
        response = await request(method, path, token, body);
    }
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return (await response.json()) as Json;
}

type Folder = { id: string; name: string; parent_id: string | null; deleted_at: number | null };
type Note = { id: string; title: string; folder_id: string | null; deleted_at: number | null; format: string };
type Content = { id: string; markdown: string; content_version: number };

async function snapshot(): Promise<{ folders: Folder[]; notes: Note[]; contents: Map<string, Content> }> {
    const folders = new Map<string, Folder>();
    const notes = new Map<string, Note>();
    let cursor = 0;
    for (;;) {
        const page = (await api('GET', `/api/v1/sync/changes?scope=normal&cursor=${cursor}`)) as {
            folders: Folder[];
            notes: Note[];
            next_cursor: number;
            has_more: boolean;
        };
        for (const folder of page.folders) folders.set(folder.id, folder);
        for (const note of page.notes) notes.set(note.id, note);
        cursor = page.next_cursor;
        if (!page.has_more) break;
    }
    const contents = new Map<string, Content>();
    let queue = [...notes.keys()];
    while (queue.length) {
        const page = (await api('POST', '/api/v1/sync/contents', { scope: 'normal', ids: queue.slice(0, 50) })) as {
            contents: Content[];
            remaining_ids: string[];
        };
        for (const content of page.contents) contents.set(content.id, content);
        queue = [...page.remaining_ids, ...queue.slice(50)];
    }
    return { folders: [...folders.values()], notes: [...notes.values()], contents };
}

let serial = 0;
async function push(type: string, id: string, fields: Json): Promise<void> {
    const mutationId = `web-actor-${Date.now()}-${serial++}`;
    const result = (await api('POST', '/api/v1/sync/push', {
        scope: 'normal',
        mutations: [{ mutation_id: mutationId, type, id, ...fields }],
    })) as { results: { status: string; error?: unknown }[] };
    const status = result.results[0]?.status;
    if (status !== 'ok') throw new Error(`${type} ${id}: ${JSON.stringify(result.results[0])}`);
}

function uuidv7(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const now = BigInt(Date.now());
    for (let i = 0; i < 6; i++) bytes[i] = Number((now >> BigInt(8 * (5 - i))) & 0xffn);
    bytes[6] = (bytes[6]! & 0x0f) | 0x70;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 和 integration_test/acceptance_test.dart 里的名字一致 */
export const WEB_TEXT = 'Web 改的：周六改去西山';
export const WEB_NOTE = 'Web 断网期间写的';
export const WEB_RENAMED = '生活（Web 改名）';

async function offlineEdits(): Promise<Json> {
    const state = await snapshot();
    const live = state.notes.filter((note) => note.deleted_at === null);
    const trip = live.find((note) => note.title === '行程安排');
    const work = state.folders.find((folder) => folder.name === '工作' && folder.deleted_at === null);
    const life = state.folders.find((folder) => folder.name === '生活' && folder.deleted_at === null);
    if (!trip || !work || !life) throw new Error('setup data not found on the server');
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: WEB_TEXT }] }] };
    await push('note.put_content', trip.id, {
        base_content_version: state.contents.get(trip.id)!.content_version,
        format: 'rich',
        doc: JSON.stringify(doc),
        markdown: WEB_TEXT,
        excerpt: WEB_TEXT,
        schema_version: 3,
    });
    const created = uuidv7();
    await push('note.create', created, {
        title: WEB_NOTE,
        folder_id: work.id,
        format: 'markdown',
        markdown: '这篇是 App 断网期间在 Web 上写的。',
        excerpt: '这篇是 App 断网期间在 Web 上写的。',
        schema_version: 0,
    });
    await push('folder.put', life.id, { name: WEB_RENAMED });
    return { trip: trip.id, created, renamed: life.id };
}

async function dump(): Promise<Json> {
    const state = await snapshot();
    const folderName = new Map(state.folders.map((folder) => [folder.id, folder.name]));
    return {
        folders: state.folders.map((folder) => ({ name: folder.name, deleted: folder.deleted_at !== null })),
        notes: state.notes.map((note) => ({
            title: note.title,
            folder: note.folder_id ? (folderName.get(note.folder_id) ?? null) : null,
            deleted: note.deleted_at !== null,
            markdown: state.contents.get(note.id)?.markdown ?? null,
        })),
    };
}

// ---------------------------------------------------------------- 私密笔记本

const vaultStateFile = join(tmpdir(), `securenote-web-actor-${new URL(base).port}-vault.json`);

/** 调接口，失败时抛出和 Web 一样的 ApiError（Web 的代码按它的 code 分支） */
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    token ??= await login();
    let response = await request(method, path, token, body);
    if (response.status === 401 && !path.startsWith('/api/v1/vault/unlock')) {
        token = await login();
        response = await request(method, path, token, body);
    }
    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as unknown) : null;
    if (!response.ok) {
        const error = (parsed as { error?: { code?: string; message?: string; details?: Record<string, unknown> } })
            ?.error;
        throw new ApiError(
            error?.code ?? 'unexpected_response',
            response.status,
            `${method} ${path}: ${error?.message ?? text}`,
            error?.details ?? {},
        );
    }
    return parsed as T;
}

async function sendBinary(path: string, body: Blob, contentType = 'application/octet-stream'): Promise<void> {
    token ??= await login();
    const response = await fetch(`${base}${path}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': contentType },
        body: Buffer.from(await body.arrayBuffer()),
    });
    if (!response.ok) throw new ApiError('upload_failed', response.status, `PUT ${path}: ${await response.text()}`);
}

async function fetchBinary(path: string): Promise<Uint8Array> {
    token ??= await login();
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new ApiError('download_failed', response.status, `GET ${path}: ${await response.text()}`);
    return new Uint8Array(await response.arrayBuffer());
}

/** 私密流（和 Web 的 vaultStreamApi 一样，只是请求从 Node 发） */
const streamApi: VaultStreamApi = {
    head: () => call<SyncHead>('GET', '/api/v1/sync/head'),
    changes: (cursor) => call<SyncChanges>('GET', `/api/v1/sync/changes?scope=vault&cursor=${cursor}`),
    contents: (ids) => call<components['schemas']['SyncContents']>('POST', '/api/v1/sync/contents', { scope: 'vault', ids }),
    push: async (mutation) => {
        const { results } = await call<{ results: MutationResult[] }>('POST', '/api/v1/sync/push', {
            scope: 'vault',
            mutations: [mutation],
        });
        const result = results[0];
        if (!result || result.mutation_id !== mutation.mutation_id) {
            throw new Error('The push result does not match the request');
        }
        return result;
    },
};

/** 附件的上传接口（和 Web 的 attachmentsGateway 一样，只是请求从 Node 发） */
const attachmentsGateway: AttachmentsGateway = {
    init: (body) => call<UploadSession>('POST', '/api/v1/attachments', body),
    getUpload: (id) => call<UploadSession>('GET', `/api/v1/attachments/${id}/upload`),
    putBody: (id, body) => sendBinary(`/api/v1/attachments/${id}/body`, body),
    putPart: (id, part, body) => sendBinary(`/api/v1/attachments/${id}/parts/${part}`, body),
    putThumb: (id, body) => sendBinary(`/api/v1/attachments/${id}/thumb`, body, body.type || 'image/jpeg'),
    complete: (id) => call<Attachment>('POST', `/api/v1/attachments/${id}/complete`),
    cancel: async (id) => {
        await call('DELETE', `/api/v1/attachments/${id}/upload`);
    },
    listLargest: () => Promise.reject(new Error('not used')),
    restore: () => Promise.reject(new Error('not used')),
};

/** 上传用到的环境：浏览器里由页面提供，这里没有缩略图（Web 生成不了缩略图时也这样传） */
const uploadDeps = (width: number, height: number): UploadDeps => ({
    gateway: attachmentsGateway,
    newId: () => webId(),
    limits: async () => null,
    hash: async () => null,
    inspect: async () => ({ thumb: null, width, height, durationMs: null }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    isOnline: () => true,
    waitOnline: async () => undefined,
});

/** 一张 PNG：渐变加上随机的噪点，每次的字节都不一样 */
function samplePng(width: number, height: number): Uint8Array {
    const stride = width * 3 + 1;
    const raw = Buffer.alloc(stride * height);
    const noise = randomBytes(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const n = noise[y * width + x]! & 0x3f;
            const at = y * stride + 1 + x * 3;
            raw[at] = Math.round((x / width) * 180) + n;
            raw[at + 1] = Math.round((y / height) * 150) + n;
            raw[at + 2] = 120 + n;
        }
    }
    const chunk = (type: string, data: Buffer): Buffer => {
        const head = Buffer.alloc(8);
        head.writeUInt32BE(data.length, 0);
        head.write(type, 4, 'ascii');
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
        return Buffer.concat([head, data, crc]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8; // 每个通道 8 位
    header[9] = 2; // RGB
    return new Uint8Array(
        Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            chunk('IHDR', header),
            chunk('IDAT', deflateSync(raw)),
            chunk('IEND', Buffer.alloc(0)),
        ]),
    );
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

async function instanceId(): Promise<string> {
    const id = (await call<{ instance_id: string | null }>('GET', '/api/v1/meta')).instance_id;
    if (!id) throw new Error('the instance has no id');
    return id;
}

/** 让这个会话在服务端进入解锁态 */
async function unlockServer(password: string, salt: string, kdf: KdfParams): Promise<void> {
    const keys = await vaultCrypto.deriveVaultPasswordKeys(password, salt, kdf);
    try {
        await call('POST', '/api/v1/vault/unlock', { method: 'password', auth: keys.auth });
    } finally {
        keys.kek.fill(0);
    }
}

async function vaultSeed(): Promise<Json> {
    const tag = randomBytes(3).toString('hex');
    const vaultPassword = `vault-${randomBytes(6).toString('hex')}`;
    const id = await instanceId();
    // 建私密笔记本要求最近再次验证过身份
    await call('POST', '/api/v1/auth/reauth', { login_auth: await loginAuth() });
    const prepared = await prepareVault(
        { crypto: vaultCrypto, deriveVaultKeys: vaultCrypto.deriveVaultPasswordKeys, instanceId: id },
        vaultPassword,
    );
    await call('POST', '/api/v1/vault', prepared.request);
    writeFileSync(vaultStateFile, JSON.stringify({ base, vaultPassword }));
    await unlockServer(vaultPassword, prepared.request.kdf_salt, prepared.request.kdf);
    const keys: VaultKeys = { vaultKey: prepared.vaultKey, vkId: prepared.request.vk_id, instanceId: id };
    const library = new VaultLibrary({ api: streamApi, crypto: vaultCrypto, keys });

    const folder = { id: webId(), name: `家里的事 ${tag}` };
    await library.folderTree.put(folder.id, {
        mutation_id: newMutationId(),
        name: folder.name,
        parent_id: null,
        sort_key: keyBetween(null, null),
    });

    const png = samplePng(300, 200);
    const imageName = `体检单 ${tag}.png`;
    const image = await uploadFile(new File([png as Uint8Array<ArrayBuffer>], imageName, { type: 'image/png' }), uploadDeps(300, 200), {
        seal: createSealer(keys),
    });

    const checkup = {
        id: webId(),
        title: `体检报告 ${tag}`,
        lines: [`转氨酶偏高，乙肝表面抗体阳性 ${tag}`, `明年三月去城东医院复查 ${tag}`],
    };
    await library.notes.create({
        mutation_id: newMutationId(),
        id: checkup.id,
        folder_id: folder.id,
        title: checkup.title,
        pinned: false,
        format: 'rich',
        schema_version: 3,
        doc: JSON.stringify({
            type: 'doc',
            content: [
                paragraph(checkup.lines[0]!),
                { type: 'image', attrs: { attachmentId: image.id, alt: '体检单' } },
                paragraph(checkup.lines[1]!),
            ],
        }),
        markdown: `${checkup.lines[0]}\n\n![体检单](sn-attachment:${image.id})\n\n${checkup.lines[1]}\n`,
        excerpt: checkup.lines[0]!,
        attachment_ids: [image.id],
    });

    const card = { id: webId(), title: `银行卡备忘 ${tag}`, lines: [`工资卡尾号 4821，开户行是城西支行 ${tag}`] };
    await library.notes.create({
        mutation_id: newMutationId(),
        id: card.id,
        folder_id: null,
        title: card.title,
        pinned: false,
        format: 'rich',
        schema_version: 3,
        doc: JSON.stringify({ type: 'doc', content: [paragraph(card.lines[0]!)] }),
        markdown: `${card.lines[0]}\n`,
        excerpt: card.lines[0]!,
    });

    await call('POST', '/api/v1/vault/lock').catch(() => undefined);
    library.close();
    prepared.vaultKey.fill(0);
    const middle = Math.floor(png.length / 2);
    return {
        vault_password: vaultPassword,
        tag,
        folder,
        notes: [checkup, card],
        image: {
            id: image.id,
            name: imageName,
            width: 300,
            height: 200,
            size: png.length,
            sha256: sha256(png),
            // 明文中间的一段字节：App 那边拿它找图片的明文
            sample: Buffer.from(png.subarray(middle, middle + 48)).toString('hex'),
        },
    };
}

async function vaultDump(): Promise<Json> {
    const saved = JSON.parse(readFileSync(vaultStateFile, 'utf8')) as { base: string; vaultPassword: string };
    if (saved.base !== base) throw new Error('vault-seed was run against another instance');
    const id = await instanceId();
    const status = await call<components['schemas']['VaultStatus']>('GET', '/api/v1/vault');
    if (!status.params) throw new Error('the vault does not exist');
    const keys = await vaultCrypto.deriveVaultPasswordKeys(saved.vaultPassword, status.params.kdf_salt, status.params.kdf);
    let vaultKey: Uint8Array;
    let vkId: string;
    try {
        const grant = await call<components['schemas']['VaultUnlock']>('POST', '/api/v1/vault/unlock', {
            method: 'password',
            auth: keys.auth,
        });
        vkId = grant.vk_id;
        vaultKey = await vaultCrypto.unwrapVaultKey(keys.kek, vaultCrypto.envelopeFromText(grant.keyslot.wrapped_vk), {
            instanceId: id,
            vkId,
            slotId: grant.keyslot.id,
        });
    } finally {
        keys.kek.fill(0);
    }
    const context: VaultKeys = { vaultKey, vkId, instanceId: id };
    const library = new VaultLibrary({ api: streamApi, crypto: vaultCrypto, keys: context });
    try {
        for (let cursor = 0; ; ) {
            const page = await library.notes.syncChanges(cursor);
            cursor = page.next_cursor;
            if (!page.has_more) break;
        }
        const snapshot = library.snapshot();
        const notes: Json[] = [];
        for (const note of snapshot.notes) {
            const detail = await library.notes.get(note.id);
            notes.push({
                id: note.id,
                title: note.title,
                folder_id: note.folder_id,
                deleted: note.deleted_at !== null,
                format: note.format,
                content_version: note.content_version,
                doc: detail.doc ?? null,
                markdown: detail.markdown,
            });
        }
        const attachments: Json[] = [];
        for (const sealed of snapshot.attachments) {
            const opened = await openAttachment(context, sealed);
            try {
                const cipher = await fetchBinary(`/api/v1/files/${sealed.id}`);
                const plain = new Uint8Array(
                    await (await openFile(context, opened, new Blob([cipher as Uint8Array<ArrayBuffer>]))).arrayBuffer(),
                );
                attachments.push({
                    id: sealed.id,
                    name: opened.meta.name,
                    mime: opened.meta.mime,
                    size: opened.meta.size,
                    width: opened.meta.width,
                    height: opened.meta.height,
                    plain_size: plain.length,
                    sha256: sha256(plain),
                });
            } finally {
                opened.dek.fill(0);
            }
        }
        return {
            folders: snapshot.folders.map((folder) => ({
                id: folder.id,
                name: folder.name,
                parent_id: folder.parent_id,
                deleted: folder.deleted_at !== null,
            })),
            notes,
            attachments,
        };
    } finally {
        await call('POST', '/api/v1/vault/lock').catch(() => undefined);
        library.close();
        vaultKey.fill(0);
    }
}

// ---------------------------------------------------------------- 兼容测试

/** 新旧版本的兼容测试要的数据：普通区一个文件夹、里面一篇 Markdown 笔记，再加 vault-seed 的私密笔记本 */
async function compatSeed(): Promise<Json> {
    const tag = randomBytes(3).toString('hex');
    const folder = { id: uuidv7(), name: `兼容测试 ${tag}` };
    await push('folder.put', folder.id, { name: folder.name, sort_key: 'a0' });
    const note = { id: uuidv7(), title: `Web 写的笔记 ${tag}`, text: `这段正文是 Web 写的，手机同步下来要能看到 ${tag}` };
    await push('note.create', note.id, {
        title: note.title,
        folder_id: folder.id,
        format: 'markdown',
        markdown: note.text,
        excerpt: note.text,
        schema_version: 0,
    });
    return { folder, note, vault: await vaultSeed() };
}

async function upgradeSeed(): Promise<Json> {
    const tag = randomBytes(3).toString('hex');
    const folder = { id: uuidv7(), name: `升级测试 ${tag}` };
    await push('folder.put', folder.id, { name: folder.name, sort_key: 'a0' });
    // 普通附件：明文上传（不带 seal），1.0 之前的 App 看过之后缓存里是明文
    const png = samplePng(320, 240);
    const imageName = `升级前的图 ${tag}.png`;
    const image = await uploadFile(new File([png as Uint8Array<ArrayBuffer>], imageName, { type: 'image/png' }), uploadDeps(320, 240));
    const photo = { id: uuidv7(), title: `带图的笔记 ${tag}`, text: `升级之前就缓存在手机上的图 ${tag}` };
    await push('note.create', photo.id, {
        title: photo.title,
        folder_id: folder.id,
        format: 'rich',
        schema_version: 3,
        doc: JSON.stringify({
            type: 'doc',
            content: [paragraph(photo.text), { type: 'image', attrs: { attachmentId: image.id, alt: imageName } }],
        }),
        markdown: `${photo.text}\n\n![${imageName}](sn-attachment:${image.id})\n`,
        excerpt: photo.text,
        attachment_ids: [image.id],
    });
    const draft = { id: uuidv7(), title: `断网时加附件的笔记 ${tag}`, text: `断网时在这篇里插入一个文件 ${tag}` };
    await push('note.create', draft.id, {
        title: draft.title,
        folder_id: folder.id,
        format: 'markdown',
        markdown: draft.text,
        excerpt: draft.text,
        schema_version: 0,
    });
    const middle = Math.floor(png.length / 2);
    return {
        tag,
        folder,
        photo,
        draft,
        image: {
            id: image.id,
            size: png.length,
            sha256: sha256(png),
            sample: Buffer.from(png.subarray(middle, middle + 48)).toString('hex'),
        },
        vault: await vaultSeed(),
    };
}

const commands: Record<string, () => Promise<Json>> = {
    'offline-edits': offlineEdits,
    dump,
    'vault-seed': vaultSeed,
    'vault-dump': vaultDump,
    'compat-seed': compatSeed,
    'upgrade-seed': upgradeSeed,
};
const run = command ? commands[command] : undefined;
if (!run) throw new Error(`unknown command: ${command ?? '(none)'}; use one of ${Object.keys(commands).join(', ')}`);
console.log(JSON.stringify(await run()));
