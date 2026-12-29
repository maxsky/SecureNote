// 私密笔记本的数据源：私密流在内存里的一份解密后的副本，外加读写它的「网关」。
//
// 服务端手里只有密文（docs/06-crypto-spec.md 第 5 节）。解锁之后，这里：
//   - 把私密流的全部元数据拉下来，用 Vault Key 解出每个条目自己的密钥（DEK），再解出名称、标题和摘要，只放在内存里；
//   - 对外提供和普通区一模一样的 NotesGateway、FoldersGateway：读的时候解密，写的时候先加密再推送
//     （POST /sync/push，scope=vault，一次一个变更），并把变更的结果转成普通区接口的结果或错误。
// 所以文件夹、列表、编辑、冲突、回收站、搜索这些现成的流程不用知道自己面对的是密文。
//
// 明文的格式（JSON，UTF-8）：
//   文件夹元数据（种类 5）  {"name": "…"}
//   笔记元数据（种类 3）    {"title": "…", "excerpt": "…"}      摘要也在里面，见 docs/19-decisions.md 的 D30
//   笔记正文（种类 4）      {"format":"rich","doc":{…},"markdown":"…"} 或 {"format":"markdown","markdown":"…"}
//                           修订号是保存成功之后的 content_version：新建是 1，保存是基准版本加 1
//   草稿（种类 4，修订号 0）草稿对象本身，见 vault-drafts.ts
//
// 一个实例对应一次解锁：上锁时 close()，里面的密钥清零、内容全部丢弃；下次解锁新建一个。
// 这个文件不依赖 Vue，接口和加密包都由调用方传入，可以单独测试。
import type {
    Folder,
    FolderPutRequest,
    FolderResult,
    Mutation,
    MutationResult,
    Note,
    NoteContentPutRequest,
    NoteContentSaved,
    NoteCreateRequest,
    NoteDetail,
    NoteList,
    NotePatchRequest,
    NoteResult,
    Purged,
    Restored,
    SyncChanges,
    SyncContents,
    SyncHead,
    Trash,
} from '@securenote/api-contract';
import { DecryptError, generateDek } from '@securenote/crypto/lite';
import type { FoldersGateway } from '../../folders/core/folders.gateway';
import type { Draft } from '../../notes/core/note-session';
import { ContentTooLargeError, type NotesGateway, type TrashItemType } from '../../notes/core/notes.gateway';
import { ApiError, CLIENT_ERROR } from '../../shell/core/api';
import { newMutationId } from '../../../utils/helper/id';
import type { VaultCrypto } from './crypto';
import { VAULT_TEXT } from './texts';
import type { VaultAttachment, VaultFolder, VaultNote, VaultStreamApi } from './vault.api';

/** 一次解锁期间用来加解密的东西。 */
export interface VaultKeys {
    /** Vault Key，32 字节。只在内存里 */
    vaultKey: Uint8Array;
    /** Vault Key 的 id，来自 /vault */
    vkId: string;
    /** 实例的 id，来自 /api/v1/meta */
    instanceId: string;
}

/** 解不开的条目：密文损坏了，或者被换过。 */
export interface BrokenItem {
    id: string;
    type: 'folder' | 'note';
    updatedAt: number;
    deletedAt: number | null;
}

export interface VaultLibraryDeps {
    api: VaultStreamApi;
    crypto: VaultCrypto;
    keys: VaultKeys;
    /** 探测时发现服务端的解锁态已经没有了 */
    onServerLocked?(): void;
    /** 解不开的条目有变化 */
    onBrokenChange?(items: BrokenItem[]): void;
}

/**
 * 长度上限。密文的几项与服务端一致（apps/server/src/config.ts 的 VAULT）；
 * 标题和名称的字符数服务端看不到，只能由客户端自己守住，取普通区的同一个数。
 */
export const VAULT_LIMITS = {
    /** 正文密文 768 KiB，写成 Base64URL 之后的字符数 */
    contentEncChars: 1_048_576,
    noteMetaEncChars: 8192,
    folderMetaEncChars: 4096,
    titleChars: 500,
    folderNameChars: 200,
} as const;

/** 搜索时一次取多少篇正文，和服务端的上限一致（docs/10-api.md 第 5 节） */
const CONTENTS_BATCH = 50;
/** 搜索时最多在内存里留多少正文（字符数，每个字符 2 字节） */
const SEARCH_CACHE_CHARS = 16 * 1024 * 1024;

/** 被拒绝的变更对应的 HTTP 状态码，与普通区的接口相同（apps/server/src/routes/library.ts）。 */
const REJECTED_STATUS: Record<string, number> = {
    invalid_request: 400,
    too_large: 413,
    conflict: 409,
    database_full: 507,
};

type NoteMetaPlain = { title: string; excerpt: string };
/** 一次保存加密好的正文，连同当时的基准版本和正文：重发时核对是同一份才沿用 */
type SealedContent = { base: number; format: string; doc: string | null; markdown: string; contentEnc: string };
type NoteContentPlain = { format: 'rich'; doc: unknown; markdown: string } | { format: 'markdown'; markdown: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const charLength = (value: string): number => [...value].length;

const lockedError = (): ApiError => new ApiError('vault_locked', 423, 'The vault is locked');
const goneError = (): ApiError => new ApiError('gone', 410, 'This item no longer exists');
const undecryptable = (): ApiError => new ApiError(CLIENT_ERROR.undecryptable, 0, 'Decryption failed');

export class VaultLibrary {
    /** 全部文件夹，含回收站里的。解不开的也在里面（名称是一句说明），否则它下面的内容就找不到了 */
    private readonly folders = new Map<string, Folder>();
    /** 全部笔记的元数据，含回收站里的。解不开的不在里面 */
    private readonly noteMetas = new Map<string, Note>();
    /** 每个条目自己的密钥。wrapped 是它在服务端的密文，用来判断是不是换过 */
    private readonly deks = new Map<string, { wrapped: string; key: Uint8Array }>();
    /** 搜过正文的笔记解密出来的正文（小写），上锁时丢掉。版本变了的下次重新取 */
    private readonly searchTexts = new Map<string, { version: number; text: string }>();
    private searchChars = 0;
    private searchRun = 0;
    private searching: Promise<unknown> = Promise.resolve();
    private readonly broken = new Map<string, BrokenItem>();
    /** 私密附件在服务端的那一行：只有密文。解开它们是 vault-files.ts 的事 */
    private readonly attachments = new Map<string, VaultAttachment>();
    /** 同一个条目的写入串行：后一个要用到前一个写下的标题和摘要 */
    private readonly queues = new Map<string, Promise<unknown>>();
    /** 没删完的文件夹：接着发的时候用同一个变更 id */
    private readonly purging = new Map<string, string>();
    /**
     * 保存正文时加密好的密文，按变更 id 留着：同一个变更重发时（上一次的请求可能到了服务端、只是响应丢了）原样再发这一份。
     * 重新加密的话密文每次都不一样，服务端就比较不出「要存的正文和现在的一样」，认不出上一次其实已经存上（D44）。
     * 推送有了结果（成功、冲突、被拒绝）就丢掉，只有网络错误时留着
     */
    private readonly sealedContents = new Map<string, SealedContent>();
    private closed = false;

    /** 笔记的数据源，接口与普通区的相同。 */
    readonly notes: NotesGateway;
    /** 文件夹的数据源，接口与普通区的相同。 */
    readonly folderTree: FoldersGateway;

    constructor(private readonly deps: VaultLibraryDeps) {
        this.notes = {
            searchBody: (keyword) => this.searchBody(keyword),
            get: (id) => this.getNote(id),
            create: (body) => this.createNote(body),
            patch: (id, body) => this.patchNote(id, body),
            saveContent: (id, body) => this.saveContent(id, body),
            trash: (id) => this.trashNote(id),
            listTrash: async () => this.listTrash(),
            restore: (type, id) => this.restore(type, id),
            purge: (type, id) => this.purge(type, id),
            syncHead: () => this.syncHead(),
            syncChanges: (cursor) => this.syncChanges(cursor),
        };
        this.folderTree = {
            list: async () => this.aliveFolders(),
            put: (id, body) => this.putFolder(id, body),
            trash: (id) => this.trashFolder(id),
        };
    }

    // ---------------------------------------------------------------- 上锁

    /** 上锁：条目的密钥清零，解密出来的内容全部丢掉。之后的任何调用都按「未解锁」失败。 */
    close(): void {
        this.closed = true;
        for (const { key } of this.deks.values()) key.fill(0);
        this.deks.clear();
        this.folders.clear();
        this.noteMetas.clear();
        this.clearSearchTexts();
        this.broken.clear();
        this.attachments.clear();
        this.queues.clear();
        this.purging.clear();
        this.sealedContents.clear();
    }

    /** 这一次解锁用来加解密的东西。私密附件的加解密（vault-files.ts）和导出导入要用到 */
    get context(): VaultKeys {
        this.assertOpen();
        return this.deps.keys;
    }

    /** 丢掉副本，从头再同步一遍（同步纪元变了、游标失效时）。密钥还在。 */
    clear(): void {
        this.clearSearchTexts();
        this.folders.clear();
        this.noteMetas.clear();
        this.attachments.clear();
        if (this.broken.size > 0) {
            this.broken.clear();
            this.emitBroken();
        }
    }

    private assertOpen(): void {
        if (this.closed) throw lockedError();
    }

    // ---------------------------------------------------------------- 同步

    /** 探测同步序号。私密流的序号是 null 说明服务端的解锁态已经没有了。 */
    private async syncHead(): Promise<SyncHead> {
        this.assertOpen();
        const head = await this.deps.api.head();
        if (head.vault === null && !this.closed) this.deps.onServerLocked?.();
        return head;
    }

    /**
     * 拉取一页变更并解密。返回值的形状与普通流相同：解密后的条目放在 folders 和 notes 里。
     * 解不开的笔记不在 notes 里，而是放进 deleted：对界面来说它没有了，在「无法解密」的名单里单独列出。
     */
    private async syncChanges(cursor: number): Promise<SyncChanges> {
        this.assertOpen();
        const page = await this.deps.api.changes(cursor);
        this.assertOpen();

        const folders: Folder[] = [];
        const notes: Note[] = [];
        const deleted = [...page.deleted];
        for (const raw of page.vault_folders) folders.push(await this.acceptFolder(raw));
        for (const raw of page.vault_notes) {
            const note = await this.acceptNote(raw).catch((error: unknown) => {
                if (error instanceof DecryptError) return null;
                throw error;
            });
            if (note) notes.push(note);
            else deleted.push({ type: 'note', id: raw.id });
        }
        // 附件的元数据原样留着（密文），显示的时候才解
        for (const raw of page.vault_attachments) this.attachments.set(raw.id, raw);
        for (const gone of page.deleted) this.forget(gone.type, gone.id);
        this.assertOpen();
        return { ...page, folders, notes, vault_folders: [], vault_notes: [], vault_attachments: [], deleted };
    }

    // ---------------------------------------------------------------- 笔记

    private async getNote(id: string): Promise<NoteDetail> {
        this.assertOpen();
        const known = this.noteMetas.get(id);
        if (!known) throw new ApiError('not_found', 404, 'Note not found');
        const page = await this.deps.api.contents([id]);
        this.assertOpen();
        const content = page.vault_contents.find((item) => item.id === id);
        if (!content) throw new ApiError('not_found', 404, 'Note not found');
        const { format, doc, markdown } = await this.openContent(content);
        return {
            note: {
                ...known,
                format,
                schema_version: content.schema_version,
                content_version: content.content_version,
            },
            doc,
            markdown,
        };
    }

    /** 解开一篇正文。解不开、内容不像正文时抛出 undecryptable。 */
    private async openContent(
        content: SyncContents['vault_contents'][number],
    ): Promise<{ format: 'rich' | 'markdown'; doc: string | null; markdown: string }> {
        const { id } = content;
        const dek = this.dekOf(id);
        let plain: unknown;
        try {
            plain = await this.deps.crypto.openJson(
                this.deps.crypto.ENVELOPE_KIND.noteContent,
                dek,
                this.deps.crypto.envelopeFromText(content.content_enc),
                // 修订号对不上（旧的正文配了新的版本号）同样解不开
                this.aad(id, content.content_version),
            );
        } catch (error) {
            if (error instanceof DecryptError) throw undecryptable();
            throw error;
        }
        if (!isRecord(plain) || typeof plain.markdown !== 'string') throw undecryptable();

        // 类型以密文里的为准：服务端那一列是明文，改得动
        if (plain.format === 'rich' && isRecord(plain.doc)) {
            return { format: 'rich', doc: JSON.stringify(plain.doc), markdown: plain.markdown };
        }
        if (plain.format === 'markdown') return { format: 'markdown', doc: null, markdown: plain.markdown };
        throw undecryptable();
    }

    // ---------------------------------------------------------------- 搜索正文

    /**
     * 在正文里搜（标题和摘要由笔记的状态在内存里搜）。服务端看不到内容，所以把正文取下来、在本机解开再找：
     * 第一次搜要取全部的正文，之后只取改过的。又搜了一次新的时，前一次取完手上这一批就停。
     */
    private searchBody(keyword: string): Promise<NoteList> {
        const run = ++this.searchRun;
        // 一次只跑一个：后一次接着用前一次取回来的
        const result = this.searching.then(() => this.scanBodies(keyword.trim().toLowerCase(), run));
        this.searching = result.catch(() => undefined);
        return result;
    }

    private async scanBodies(needle: string, run: number): Promise<NoteList> {
        this.assertOpen();
        const found: Note[] = [];
        const waiting: string[] = [];
        const check = (id: string, text: string): void => {
            const note = this.noteMetas.get(id);
            if (note && text.includes(needle)) found.push(note);
        };
        for (const note of needle === '' ? [] : this.noteMetas.values()) {
            if (note.deleted_at !== null) continue;
            const known = this.searchTexts.get(note.id);
            if (known?.version === note.content_version) check(note.id, known.text);
            else waiting.push(note.id);
        }
        while (waiting.length > 0 && run === this.searchRun) {
            const page = await this.deps.api.contents(waiting.splice(0, CONTENTS_BATCH));
            this.assertOpen();
            waiting.unshift(...page.remaining_ids);
            for (const content of page.vault_contents) {
                // 解不开的跳过，打开它时会说明
                const plain = await this.openContent(content).catch((error: unknown) => {
                    if (error instanceof ApiError && error.code === CLIENT_ERROR.undecryptable) return null;
                    throw error;
                });
                this.assertOpen();
                if (!plain) continue;
                const text = plain.markdown.toLowerCase();
                this.keepSearchText(content.id, content.content_version, text);
                check(content.id, text);
            }
        }
        return { items: found, next_cursor: null };
    }

    /** 留着给下一次搜。总量有上限，放不下的下次再取 */
    private keepSearchText(id: string, version: number, text: string): void {
        this.dropSearchText(id);
        if (this.searchChars + text.length > SEARCH_CACHE_CHARS) return;
        this.searchTexts.set(id, { version, text });
        this.searchChars += text.length;
    }

    private dropSearchText(id: string): void {
        this.searchChars -= this.searchTexts.get(id)?.text.length ?? 0;
        this.searchTexts.delete(id);
    }

    private clearSearchTexts(): void {
        this.searchTexts.clear();
        this.searchChars = 0;
    }

    private createNote(body: NoteCreateRequest & { created_at?: number }): Promise<NoteResult> {
        return this.serial(body.id, async () => {
            this.assertOpen();
            const title = body.title ?? '';
            this.assertTitle(title);
            // 每篇笔记自己的密钥。冲突副本、转换出来的副本也走这里，所以它们都是新 id、新密钥
            const dek = generateDek();
            const wrapped = await this.wrap(body.id, dek);
            const mutation: Mutation = {
                mutation_id: body.mutation_id,
                type: 'note.create',
                id: body.id,
                folder_id: body.folder_id ?? null,
                pinned: body.pinned ?? false,
                format: body.format,
                schema_version: body.schema_version,
                wrapped_dek: wrapped,
                meta_enc: await this.sealNoteMeta(dek, body.id, { title, excerpt: body.excerpt ?? '' }),
                content_enc: await this.sealContent(dek, body.id, 1, body),
                ...(body.attachment_ids ? { attachment_ids: body.attachment_ids } : {}),
                ...(body.created_at !== undefined ? { created_at: body.created_at } : {}),
                ...(body.updated_at !== undefined ? { updated_at: body.updated_at } : {}),
            };
            const result = await this.push(mutation, 'note', body.id);
            // 这个 id 已经存在时（上一次其实成功了）服务端返回的是那一行，密钥以它的为准
            if (!this.deks.has(body.id)) this.deks.set(body.id, { wrapped, key: dek });
            return { note: await this.resultNote(result), adjusted: result.status === 'adjusted' };
        });
    }

    private patchNote(id: string, body: NotePatchRequest): Promise<NoteResult> {
        return this.serial(id, async () => {
            this.assertOpen();
            const known = this.noteMetas.get(id);
            if (!known) throw goneError();
            const mutation: Mutation = { mutation_id: body.mutation_id, type: 'note.put_meta', id };
            if (body.title !== undefined) {
                this.assertTitle(body.title);
                // 标题和摘要加密在同一段密文里，改标题要连摘要一起重新加密
                mutation.meta_enc = await this.sealNoteMeta(this.dekOf(id), id, {
                    title: body.title,
                    excerpt: known.excerpt,
                });
            }
            if (body.folder_id !== undefined) mutation.folder_id = body.folder_id;
            if (body.pinned !== undefined) mutation.pinned = body.pinned;
            if (body.updated_at !== undefined) mutation.updated_at = body.updated_at;
            const result = await this.push(mutation, 'note', id);
            return { note: await this.resultNote(result), adjusted: result.status === 'adjusted' };
        });
    }

    private saveContent(id: string, body: NoteContentPutRequest): Promise<NoteContentSaved> {
        return this.serial(id, async () => {
            this.assertOpen();
            const known = this.noteMetas.get(id);
            if (!known) throw goneError();
            const dek = this.dekOf(id);
            const contentEnc = await this.contentSealedFor(dek, id, body);
            // 摘要跟着正文变，所以元数据的密文也一起换。它每次都按现在的标题重新加密：重发的那次如果真的写进去，
            // 也不会用旧的标题盖掉别处刚改的
            const metaEnc = await this.sealNoteMeta(dek, id, { title: known.title, excerpt: body.excerpt });
            let result: MutationResult;
            try {
                result = await this.push(
                    {
                        mutation_id: body.mutation_id,
                        type: 'note.put_content',
                        id,
                        base_content_version: body.base_content_version,
                        format: body.format,
                        schema_version: body.schema_version,
                        content_enc: contentEnc,
                        meta_enc: metaEnc,
                        ...(body.attachment_ids ? { attachment_ids: body.attachment_ids } : {}),
                        ...(body.updated_at !== undefined ? { updated_at: body.updated_at } : {}),
                    },
                    'note',
                    id,
                );
            } catch (error) {
                if (!(error instanceof ApiError && error.code === CLIENT_ERROR.network)) {
                    this.sealedContents.delete(body.mutation_id);
                }
                throw error;
            }
            this.sealedContents.delete(body.mutation_id);
            if (result.content_version === null || result.change_seq === null) {
                throw new ApiError(CLIENT_ERROR.unexpected, 0, 'The save result has no version');
            }
            if (result.vault_note) {
                // 这次保存上一回其实已经成功（响应丢了）：服务端返回的是当前的那一行
                await this.resultNote(result);
            } else {
                const current = this.noteMetas.get(id) ?? known;
                this.putNote({
                    ...current,
                    excerpt: body.excerpt,
                    format: body.format,
                    schema_version: body.schema_version,
                    content_version: result.content_version,
                    content_size: contentEnc.length,
                    updated_at: body.updated_at ?? current.updated_at,
                    change_seq: result.change_seq,
                });
            }
            return { content_version: result.content_version, change_seq: result.change_seq };
        });
    }

    private trashNote(id: string): Promise<Note> {
        return this.serial(id, async () => {
            this.assertOpen();
            const result = await this.push({ mutation_id: newMutationId(), type: 'note.delete', id }, 'note', id);
            return this.resultNote(result);
        });
    }

    // ---------------------------------------------------------------- 文件夹

    private putFolder(
        id: string,
        body: FolderPutRequest & { created_at?: number; updated_at?: number },
    ): Promise<FolderResult> {
        return this.serial(id, async () => {
            this.assertOpen();
            const known = this.folders.get(id);
            const mutation: Mutation = { mutation_id: body.mutation_id, type: 'folder.put', id };
            if (body.name !== undefined) {
                if (body.name.trim() === '')
                    throw new ApiError('invalid_request', 400, 'The folder name cannot be empty');
                if (charLength(body.name) > VAULT_LIMITS.folderNameChars) {
                    throw new ApiError('too_large', 413, 'The folder name is too long', {
                        max_chars: VAULT_LIMITS.folderNameChars,
                    });
                }
                let dek = known ? this.deks.get(id)?.key : undefined;
                if (!dek) {
                    // 新建；或者原来的密钥解不开了：文件夹的密钥只保护它的名称，改名时换一把新的就修好了
                    dek = generateDek();
                    const wrapped = await this.wrap(id, dek);
                    this.deks.set(id, { wrapped, key: dek });
                    mutation.wrapped_dek = wrapped;
                }
                mutation.meta_enc = await this.sealMeta(
                    this.deps.crypto.ENVELOPE_KIND.folderMeta,
                    dek,
                    id,
                    { name: body.name },
                    VAULT_LIMITS.folderMetaEncChars,
                );
            } else if (!known) {
                throw new ApiError('invalid_request', 400, 'A new folder needs a name');
            }
            if (body.parent_id !== undefined) mutation.parent_id = body.parent_id;
            if (body.sort_key !== undefined) mutation.sort_key = body.sort_key;
            if (body.created_at !== undefined) mutation.created_at = body.created_at;
            if (body.updated_at !== undefined) mutation.updated_at = body.updated_at;
            const result = await this.push(mutation, 'folder', id);
            return { folder: await this.resultFolder(result), adjusted: result.status === 'adjusted' };
        });
    }

    private trashFolder(id: string): Promise<FolderResult> {
        return this.serial(id, async () => {
            this.assertOpen();
            const result = await this.push({ mutation_id: newMutationId(), type: 'folder.delete', id }, 'folder', id);
            return { folder: await this.resultFolder(result), adjusted: false };
        });
    }

    /** 还在树上的文件夹：它和它的上级都没进回收站。与服务端列出普通区文件夹的规则相同。 */
    private aliveFolders(): Folder[] {
        this.assertOpen();
        const dead = this.deadFolderIds();
        return [...this.folders.values()].filter((folder) => !dead.has(folder.id));
    }

    /** 在回收站里的文件夹：自己被删除了，或者某一级上级被删除了（或者不见了）。 */
    private deadFolderIds(): Set<string> {
        const verdict = new Map<string, boolean>();
        const isDead = (folder: Folder, depth: number): boolean => {
            const known = verdict.get(folder.id);
            if (known !== undefined) return known;
            let dead = folder.deleted_at !== null;
            if (!dead && folder.parent_id !== null) {
                const parent = this.folders.get(folder.parent_id);
                // 上级不存在（正在被物理删除），或者层数异常，都按不可见处理
                dead = parent === undefined || depth >= 64 || isDead(parent, depth + 1);
            }
            verdict.set(folder.id, dead);
            return dead;
        };
        const out = new Set<string>();
        for (const folder of this.folders.values()) if (isDead(folder, 0)) out.add(folder.id);
        return out;
    }

    // ---------------------------------------------------------------- 回收站

    /**
     * 回收站是从内存里的元数据算出来的，不问服务端：直接被删除的文件夹和笔记
     * （上级或所在的文件夹不在回收站里），最近删除的在前。全部一次给出。
     */
    private listTrash(): Trash {
        this.assertOpen();
        const dead = this.deadFolderIds();
        const byDeletion = (a: { deleted_at: number | null; id: string }, b: typeof a): number =>
            (b.deleted_at ?? 0) - (a.deleted_at ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const folders = [...this.folders.values()]
            .filter((item) => item.deleted_at !== null && (item.parent_id === null || !dead.has(item.parent_id)))
            .sort(byDeletion);
        const notes = [...this.noteMetas.values()]
            .filter((item) => item.deleted_at !== null && (item.folder_id === null || !dead.has(item.folder_id)))
            .sort(byDeletion);
        return { folders, notes, next_cursor: null };
    }

    private restore(type: TrashItemType, id: string): Promise<Restored> {
        return this.serial(id, async () => {
            this.assertOpen();
            const mutation: Mutation = {
                mutation_id: newMutationId(),
                type: type === 'folder' ? 'folder.restore' : 'note.restore',
                id,
            };
            const result = await this.push(mutation, type, id);
            const adjusted = result.status === 'adjusted';
            if (type === 'folder') return { folder: await this.resultFolder(result), adjusted };
            return { note: await this.resultNote(result), adjusted };
        });
    }

    /** 彻底删除。文件夹里的内容太多时一次删不完，结果里 has_more 为真，调用方接着调用。 */
    private purge(type: TrashItemType, id: string): Promise<Purged> {
        return this.serial(id, async () => {
            this.assertOpen();
            // 只能彻底删除回收站里的条目，防止误删还在用的（普通区由服务端的接口检查，私密流的推送不检查）
            const row = type === 'folder' ? this.folders.get(id) : this.noteMetas.get(id);
            if (row && row.deleted_at === null) {
                throw new ApiError('conflict', 409, 'This item is not in the trash; delete it first');
            }
            // 没删完时用同一个变更再发一次
            const mutationId = this.purging.get(id) ?? newMutationId();
            this.purging.set(id, mutationId);
            let result: MutationResult;
            try {
                result = await this.push(
                    { mutation_id: mutationId, type: type === 'folder' ? 'folder.purge' : 'note.purge', id },
                    type,
                    id,
                );
            } catch (error) {
                this.purging.delete(id);
                throw error;
            }
            if (!result.has_more) {
                this.purging.delete(id);
                if (type === 'folder') this.forgetFolderTree(id);
                else this.forget('note', id);
            }
            return { has_more: result.has_more };
        });
    }

    /** 彻底删除一篇解不开的笔记：它的内容已经读不出来了，留着只占地方。 */
    async purgeBroken(id: string): Promise<void> {
        this.assertOpen();
        const item = this.broken.get(id);
        if (!item || item.type !== 'note') return;
        try {
            await this.push({ mutation_id: newMutationId(), type: 'note.purge', id }, 'note', id);
        } catch (error) {
            // 已经不在了也算删掉了
            if (!(error instanceof ApiError) || error.code !== 'gone') throw error;
        }
        this.forget('note', id);
    }

    // ---------------------------------------------------------------- 从别处来、到别处去

    /**
     * 写进一篇带着原来的创建时间和编辑时间的笔记：导入，或者从普通区移入。
     * 和新建一样在这里加密；被拒绝时抛出对应的错误。
     */
    async importNote(body: NoteCreateRequest & { created_at?: number }): Promise<Note> {
        return (await this.createNote(body)).note;
    }

    /** 写进一个带着原来时间的文件夹：导入，或者从普通区移入。 */
    async importFolder(
        id: string,
        body: FolderPutRequest & { created_at?: number; updated_at?: number },
    ): Promise<Folder> {
        return (await this.putFolder(id, body)).folder;
    }

    /**
     * 把已经移到普通区的条目彻底删除，不经过回收站（docs/09-sync-protocol.md 第 9.2 节）。
     * 笔记带「安全清除」：只被它引用的私密附件连同文件立刻删除。文件夹里的内容太多时接着发，直到删完。
     */
    purgeMoved(type: TrashItemType, id: string): Promise<void> {
        return this.serial(id, async () => {
            this.assertOpen();
            // 没删完时用同一个变更再发一次
            const mutationId = newMutationId();
            for (;;) {
                const result = await this.push(
                    type === 'folder'
                        ? { mutation_id: mutationId, type: 'folder.purge', id }
                        : { mutation_id: mutationId, type: 'note.purge', id, secure: true },
                    type,
                    id,
                );
                if (!result.has_more) break;
            }
            if (type === 'folder') this.forgetFolderTree(id);
            else this.forget('note', id);
        });
    }

    /** 内存里的全部文件夹和笔记，含回收站里的；以及全部私密附件的密文元数据。明文导出、移动整个文件夹时用。 */
    snapshot(): { folders: Folder[]; notes: Note[]; attachments: VaultAttachment[] } {
        this.assertOpen();
        return {
            folders: [...this.folders.values()],
            notes: [...this.noteMetas.values()],
            attachments: [...this.attachments.values()],
        };
    }

    // ---------------------------------------------------------------- 附件

    /** 一个私密附件的密文元数据。还没有同步下来时为 null */
    sealedAttachment(id: string): VaultAttachment | null {
        this.assertOpen();
        return this.attachments.get(id) ?? null;
    }

    // ---------------------------------------------------------------- 草稿

    /** 加密一份草稿：用这篇笔记的密钥，种类与正文相同，修订号 0（正文的修订号从 1 开始，不会撞上）。 */
    async sealDraft(noteId: string, draft: Draft): Promise<string> {
        this.assertOpen();
        const { crypto } = this.deps;
        return crypto.envelopeToText(
            await crypto.sealJson(crypto.ENVELOPE_KIND.noteContent, this.dekOf(noteId), draft, this.aad(noteId, 0)),
        );
    }

    /** 解开一份草稿。解不开时抛出错误。 */
    async openDraft(noteId: string, sealed: string): Promise<Draft> {
        this.assertOpen();
        const { crypto } = this.deps;
        return crypto.openJson<Draft>(
            crypto.ENVELOPE_KIND.noteContent,
            this.dekOf(noteId),
            crypto.envelopeFromText(sealed),
            this.aad(noteId, 0),
        );
    }

    // ---------------------------------------------------------------- 推送

    /** 推送一个变更，把结果转成普通区接口的语义：成功的原样返回，其余的抛出对应的错误。 */
    private async push(mutation: Mutation, type: 'folder' | 'note', id: string): Promise<MutationResult> {
        const result = await this.deps.api.push(mutation);
        this.assertOpen();
        switch (result.status) {
            case 'ok':
            case 'adjusted':
                return result;
            case 'conflict': {
                // 错误详情里带着服务端当前的元数据（解密后的），界面据此得知最新的版本
                const note = result.vault_note ? await this.acceptNote(result.vault_note).catch(() => null) : null;
                throw new ApiError('conflict', 409, 'The content was modified elsewhere', { note });
            }
            case 'gone':
                this.forget(type, id);
                throw goneError();
            case 'rejected': {
                const error = result.error ?? { code: 'invalid_request' as const, message: 'Invalid request' };
                throw new ApiError(error.code, REJECTED_STATUS[error.code] ?? 400, error.message, error.details ?? {});
            }
        }
    }

    private async resultNote(result: MutationResult): Promise<Note> {
        if (!result.vault_note) throw new ApiError(CLIENT_ERROR.unexpected, 0, 'The mutation result has no note');
        try {
            return await this.acceptNote(result.vault_note);
        } catch (error) {
            if (error instanceof DecryptError) throw undecryptable();
            throw error;
        }
    }

    private async resultFolder(result: MutationResult): Promise<Folder> {
        if (!result.vault_folder) throw new ApiError(CLIENT_ERROR.unexpected, 0, 'The mutation result has no folder');
        return this.acceptFolder(result.vault_folder);
    }

    private serial<T>(id: string, task: () => Promise<T>): Promise<T> {
        const previous = this.queues.get(id) ?? Promise.resolve();
        const run = previous.then(task);
        const tail = run.catch(() => undefined);
        this.queues.set(id, tail);
        void tail.then(() => {
            if (this.queues.get(id) === tail) this.queues.delete(id);
        });
        return run;
    }

    // ---------------------------------------------------------------- 加解密

    /** 附加认证数据：把密文绑定到它所属的实例、Vault Key 和条目上（docs/06-crypto-spec.md 第 5.2 节）。 */
    private aad(itemId: string, revision?: number) {
        const { instanceId, vkId } = this.deps.keys;
        return revision === undefined ? { instanceId, vkId, itemId } : { instanceId, vkId, itemId, revision };
    }

    private async wrap(id: string, dek: Uint8Array): Promise<string> {
        const { crypto, keys } = this.deps;
        return crypto.envelopeToText(await crypto.wrapDek(keys.vaultKey, dek, this.aad(id)));
    }

    private dekOf(id: string): Uint8Array {
        const entry = this.deks.get(id);
        if (!entry) throw undecryptable();
        return entry.key;
    }

    /** 解出一个条目的密钥。密文没换过时用上一次解出来的。 */
    private async unwrap(id: string, wrapped: string): Promise<Uint8Array> {
        const cached = this.deks.get(id);
        if (cached?.wrapped === wrapped) return cached.key;
        const { crypto, keys } = this.deps;
        const key = await crypto.unwrapDek(keys.vaultKey, crypto.envelopeFromText(wrapped), this.aad(id));
        cached?.key.fill(0);
        this.deks.set(id, { wrapped, key });
        return key;
    }

    private async sealMeta(
        kind: 3 | 5,
        dek: Uint8Array,
        id: string,
        value: unknown,
        maxChars: number,
    ): Promise<string> {
        const { crypto } = this.deps;
        const text = crypto.envelopeToText(await crypto.sealJson(kind, dek, value, this.aad(id)));
        if (text.length > maxChars)
            throw new ApiError('too_large', 413, 'The name or title is too long', { max_chars: maxChars });
        return text;
    }

    private sealNoteMeta(dek: Uint8Array, id: string, meta: NoteMetaPlain): Promise<string> {
        return this.sealMeta(this.deps.crypto.ENVELOPE_KIND.noteMeta, dek, id, meta, VAULT_LIMITS.noteMetaEncChars);
    }

    /**
     * 加密正文。密文超过上限时抛出 ContentTooLargeError：加密之后才知道有多大，
     * 在这里拦下，不发注定被拒绝的请求。
     */
    /** 这个变更上一次发出去的正文密文（基准版本和正文都没变时）；没有就新加密一份，记下来给重发用 */
    private async contentSealedFor(dek: Uint8Array, id: string, body: NoteContentPutRequest): Promise<string> {
        const previous = this.sealedContents.get(body.mutation_id);
        const doc = body.doc ?? null;
        if (
            previous &&
            previous.base === body.base_content_version &&
            previous.format === body.format &&
            previous.doc === doc &&
            previous.markdown === body.markdown
        ) {
            return previous.contentEnc;
        }
        const contentEnc = await this.sealContent(dek, id, body.base_content_version + 1, body);
        this.sealedContents.set(body.mutation_id, {
            base: body.base_content_version,
            format: body.format,
            doc,
            markdown: body.markdown,
            contentEnc,
        });
        return contentEnc;
    }

    private async sealContent(
        dek: Uint8Array,
        id: string,
        revision: number,
        body: { format: string; doc?: string | null; markdown: string },
    ): Promise<string> {
        let plain: NoteContentPlain;
        if (body.format === 'markdown') {
            plain = { format: 'markdown', markdown: body.markdown };
        } else if (body.format === 'rich') {
            let doc: unknown;
            try {
                doc = JSON.parse(body.doc ?? '');
            } catch {
                throw new ApiError('invalid_request', 400, 'The rich text content is not valid JSON');
            }
            plain = { format: 'rich', doc, markdown: body.markdown };
        } else {
            throw new ApiError('invalid_request', 400, 'Unknown note format', { format: body.format });
        }
        const { crypto } = this.deps;
        const text = crypto.envelopeToText(
            await crypto.sealJson(crypto.ENVELOPE_KIND.noteContent, dek, plain, this.aad(id, revision)),
        );
        if (text.length > VAULT_LIMITS.contentEncChars) throw new ContentTooLargeError();
        return text;
    }

    private assertTitle(title: string): void {
        if (charLength(title) > VAULT_LIMITS.titleChars) {
            throw new ApiError('too_large', 413, 'The title is too long', { max_chars: VAULT_LIMITS.titleChars });
        }
    }

    // ---------------------------------------------------------------- 副本

    /**
     * 解密一篇笔记的元数据并放进副本。解不开时把它记进「无法解密」的名单、从副本里拿掉，并抛出 DecryptError。
     */
    private async acceptNote(raw: VaultNote): Promise<Note> {
        const { crypto } = this.deps;
        let meta: unknown;
        try {
            const dek = await this.unwrap(raw.id, raw.wrapped_dek);
            meta = await crypto.openJson(
                crypto.ENVELOPE_KIND.noteMeta,
                dek,
                crypto.envelopeFromText(raw.meta_enc),
                this.aad(raw.id),
            );
            if (!isRecord(meta) || typeof meta.title !== 'string') throw new DecryptError();
        } catch (error) {
            if (!(error instanceof DecryptError)) throw error;
            this.noteMetas.delete(raw.id);
            this.markBroken({ id: raw.id, type: 'note', updatedAt: raw.updated_at, deletedAt: raw.deleted_at });
            throw error;
        }
        this.unmarkBroken(raw.id);
        return this.putNote({
            id: raw.id,
            folder_id: raw.folder_id,
            title: meta.title,
            excerpt: typeof meta.excerpt === 'string' ? meta.excerpt : '',
            format: raw.format,
            pinned: raw.pinned,
            schema_version: raw.schema_version,
            content_version: raw.content_version,
            content_size: raw.content_size,
            created_at: raw.created_at,
            updated_at: raw.updated_at,
            deleted_at: raw.deleted_at,
            change_seq: raw.change_seq,
        });
    }

    /**
     * 解密一个文件夹并放进副本。解不开时它仍然留在树上（名称换成一句说明），
     * 并记进「无法解密」的名单：拿掉它的话，它下面的文件夹和笔记就都找不到了。
     */
    private async acceptFolder(raw: VaultFolder): Promise<Folder> {
        const { crypto } = this.deps;
        let name: string;
        try {
            const dek = await this.unwrap(raw.id, raw.wrapped_dek);
            const meta = await crypto.openJson(
                crypto.ENVELOPE_KIND.folderMeta,
                dek,
                crypto.envelopeFromText(raw.meta_enc),
                this.aad(raw.id),
            );
            if (!isRecord(meta) || typeof meta.name !== 'string') throw new DecryptError();
            name = meta.name;
            this.unmarkBroken(raw.id);
        } catch (error) {
            if (!(error instanceof DecryptError)) throw error;
            name = VAULT_TEXT.broken.folderName;
            this.markBroken({ id: raw.id, type: 'folder', updatedAt: raw.updated_at, deletedAt: raw.deleted_at });
        }
        const folder: Folder = {
            id: raw.id,
            parent_id: raw.parent_id,
            name,
            sort_key: raw.sort_key,
            created_at: raw.created_at,
            updated_at: raw.updated_at,
            deleted_at: raw.deleted_at,
            change_seq: raw.change_seq,
        };
        const known = this.folders.get(folder.id);
        if (known && known.change_seq > folder.change_seq) return known;
        this.folders.set(folder.id, folder);
        return folder;
    }

    /** 放进一篇笔记的最新元数据。比副本里还旧的（慢的请求带回来的）不要。 */
    private putNote(note: Note): Note {
        const known = this.noteMetas.get(note.id);
        if (known && known.change_seq > note.change_seq) return known;
        this.noteMetas.set(note.id, note);
        return note;
    }

    /** 一个条目被物理删除了。 */
    private forget(type: string, id: string): void {
        if (type === 'folder') this.folders.delete(id);
        else if (type === 'note') {
            this.noteMetas.delete(id);
            this.dropSearchText(id);
        } else {
            // 附件没有自己的密钥留在这里，拿掉那一行就行
            if (type === 'attachment') this.attachments.delete(id);
            return;
        }
        const entry = this.deks.get(id);
        if (entry) {
            entry.key.fill(0);
            this.deks.delete(id);
        }
        this.unmarkBroken(id);
    }

    /** 一个文件夹连同它下面的全部内容被物理删除了。 */
    private forgetFolderTree(id: string): void {
        const gone = new Set([id]);
        for (let changed = true; changed;) {
            changed = false;
            for (const folder of this.folders.values()) {
                if (folder.parent_id !== null && gone.has(folder.parent_id) && !gone.has(folder.id)) {
                    gone.add(folder.id);
                    changed = true;
                }
            }
        }
        for (const note of [...this.noteMetas.values()]) {
            if (note.folder_id !== null && gone.has(note.folder_id)) this.forget('note', note.id);
        }
        for (const folderId of gone) this.forget('folder', folderId);
    }

    private markBroken(item: BrokenItem): void {
        this.broken.set(item.id, item);
        this.emitBroken();
    }

    private unmarkBroken(id: string): void {
        if (this.broken.delete(id)) this.emitBroken();
    }

    private emitBroken(): void {
        this.deps.onBrokenChange?.([...this.broken.values()]);
    }
}
