// 新建、还没在服务端建好的笔记（docs/14-web-client.md 第 5.2 节，2026-12-12 定的）。
//
// 点「新建」时只在本机准备一篇（fresh），标题或正文第一次有输入时才在服务端建；什么都没写就离开，它就没有存在过。
// 有了输入却建不成（断网，或者暂停写入）时（unsent）：
//   - 普通区：这篇留在这台设备上。列表里照常显示并标出「未上传」，可以再打开接着写。
//     标题、所在文件夹这些记在 IndexedDB 里（drafts.ts 的 indexedDbUnsent），正文就是它的草稿。
//     连上以后在后台补传：先建（和当初同一个请求，重发不会建出两篇），再存标题和正文。
//   - 私密笔记本不留（维护者定的：不允许离线写私密笔记）：编辑页说明存不上，离开就没了。
//     点「新建」之前还会先确认连得上服务器（useNoteListPane.ts）。
//
// 这里不依赖 Vue：变化时调用 changed()，由笔记的状态（notes.store.ts）转成响应式的。
import type { Note, NoteCreateRequest } from '@securenote/api-contract';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import type { DraftTable } from './drafts';
import { isBlankTitle } from './note-blank';
import { contentRequest, type DraftStore } from './note-session';
import type { NotesGateway } from './notes.gateway';

/** 空的富文本文档：只有一个空段落。 */
export const EMPTY_RICH_DOC = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] });

export type NoteFormat = 'rich' | 'markdown';

/** fresh：刚点了「新建」，还没有输入。unsent：有了输入，但没能在服务端建好 */
export type PendingStatus = 'fresh' | 'unsent';
/** 为什么没建成：连不上服务器，或者暂停写入（写保护、D1 的额度用完） */
export type UnsentReason = 'offline' | 'paused';

/** 留在本机的一篇（只有普通区）。 */
export interface UnsentRecord {
    v: 1;
    /** 建这一篇的请求：正文是空的，变更 id 固定。重发它，服务端收到过的话返回当初的结果，不会建出两篇 */
    body: NoteCreateRequest;
    /** 列表上显示的样子：标题、摘要、所在文件夹、时间 */
    note: Note;
    /** 已经在服务端建好，标题和正文还没存上 */
    created: boolean;
}

export interface PendingNotesDeps {
    gateway: Pick<NotesGateway, 'create' | 'patch' | 'saveContent'>;
    /** 建不成的新笔记留在哪里：记录、草稿。null：这个空间不留（私密笔记本） */
    keep: { records: DraftTable<UnsentRecord>; drafts: DraftStore } | null;
    newMutationId(): string;
    newId(): string;
    now(): number;
    /** 在服务端建好了（或者标题存上了）：放进列表 */
    created(note: Note): void;
    changed(): void;
}

interface Entry {
    note: Note;
    body: NoteCreateRequest;
    status: PendingStatus;
    reason: UnsentReason | null;
    creating: Promise<Note> | null;
    /** 正在编辑页上打开着：后台不补传它，交给编辑页 */
    open: boolean;
}

/** 建不成的原因里，哪些算「先留在本机、之后再试」。别的（服务端明确拒绝）照常报错 */
function unsentReason(error: unknown): UnsentReason | null {
    if (!isApiError(error)) return null;
    if (error.code === CLIENT_ERROR.network) return 'offline';
    return error.code === 'write_protected' || error.code === 'quota_exhausted' ? 'paused' : null;
}

export class PendingNotes {
    private readonly entries = new Map<string, Entry>();
    /** 服务端已经建好、标题和正文还没存上的（上次补传到一半） */
    private readonly unfinished = new Map<string, UnsentRecord>();
    /** 正在后台补传的，按笔记 */
    private readonly uploads = new Map<string, Promise<void>>();
    private restoring: Promise<void> | null = null;

    constructor(private readonly deps: PendingNotesDeps) {}

    /** 这个空间会不会把建不成的新笔记留在本机 */
    get keepsUnsent(): boolean {
        return this.deps.keep !== null;
    }

    /** 准备一篇空笔记。这时不发请求；上一篇准备着、没写过的直接丢掉 */
    prepare(format: NoteFormat, schemaVersion: number, folderId: string | null): Note {
        for (const [id, entry] of this.entries) {
            if (entry.status === 'fresh' && !entry.creating && !entry.open) this.entries.delete(id);
        }
        const now = this.deps.now();
        const body: NoteCreateRequest = {
            mutation_id: this.deps.newMutationId(),
            id: this.deps.newId(),
            folder_id: folderId,
            title: '',
            pinned: false,
            format,
            doc: format === 'rich' ? EMPTY_RICH_DOC : null,
            markdown: '',
            excerpt: '',
            schema_version: format === 'rich' ? schemaVersion : 0,
        };
        const note: Note = {
            id: body.id,
            folder_id: folderId,
            title: '',
            excerpt: '',
            format,
            pinned: false,
            schema_version: body.schema_version,
            // 服务端新建的笔记正文版本是 1，编辑页的保存流程以它为基准
            content_version: 1,
            content_size: 0,
            created_at: now,
            updated_at: now,
            deleted_at: null,
            change_seq: 0,
        };
        this.entries.set(note.id, { note, body, status: 'fresh', reason: null, creating: null, open: false });
        this.deps.changed();
        return note;
    }

    /** 还没在服务端建好的那一篇。不是时为 null */
    get(id: string): Note | null {
        return this.entries.get(id)?.note ?? null;
    }

    status(id: string): PendingStatus | null {
        return this.entries.get(id)?.status ?? null;
    }

    reason(id: string): UnsentReason | null {
        return this.entries.get(id)?.reason ?? null;
    }

    /** 列表里要显示的：留在本机、没上传的那些 */
    listed(): Note[] {
        if (!this.keepsUnsent) return [];
        return [...this.entries.values()].filter((entry) => entry.status === 'unsent').map((entry) => entry.note);
    }

    /**
     * 在服务端建好这一篇（编辑页用）。已经建好、或者不是还没建的那一篇时返回 null。
     * 同时调用的共用一次请求。建不成而原因是断网或暂停写入时，这一篇变成 unsent（普通区记到本机），照样抛出
     */
    materialize(id: string): Promise<Note> | null {
        const entry = this.entries.get(id);
        if (!entry) return null;
        entry.creating ??= this.create(entry);
        return entry.creating;
    }

    private async create(entry: Entry): Promise<Note> {
        const id = entry.note.id;
        try {
            const { note } = await this.deps.gateway.create(entry.body);
            this.entries.delete(id);
            // 编辑页接着自己存标题和正文，本机的记录用不着了
            await this.deps.keep?.records.remove(id).catch(() => undefined);
            this.deps.created(note);
            this.deps.changed();
            return note;
        } catch (error) {
            entry.creating = null;
            const reason = unsentReason(error);
            if (reason && this.entries.get(id) === entry) {
                entry.status = 'unsent';
                entry.reason = reason;
                this.save(entry);
                this.deps.changed();
            }
            throw error;
        }
    }

    /** 改了列表上显示的东西（标题、摘要、时间、类型）。留在本机的一并记下 */
    edit(id: string, fields: Partial<Pick<Note, 'title' | 'excerpt' | 'updated_at' | 'format'>>): void {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.note = { ...entry.note, ...fields };
        if (entry.status === 'unsent') this.save(entry);
        this.deps.changed();
    }

    /** 不要这一篇了：没写过就离开、清空了再离开，或者在列表里删掉没上传的。正在建的不动 */
    discard(id: string): void {
        const entry = this.entries.get(id);
        if (!entry || entry.creating) return;
        this.entries.delete(id);
        if (entry.status === 'unsent') void this.deps.keep?.records.remove(id).catch(() => undefined);
        this.deps.changed();
    }

    setOpen(id: string, open: boolean): void {
        const entry = this.entries.get(id);
        if (entry) entry.open = open;
    }

    /** 这一篇正在后台补传时，等它传完（编辑页打开之前） */
    async settle(id: string): Promise<void> {
        await this.uploads.get(id)?.catch(() => undefined);
    }

    /** 读回上次留在本机的（每次登录只读一次） */
    restore(): Promise<void> {
        const keep = this.deps.keep;
        if (!keep) return Promise.resolve();
        this.restoring ??= keep.records
            .entries()
            .then((rows) => {
                for (const [id, record] of rows) {
                    if (record?.v !== 1 || record.body?.id !== id) continue;
                    if (record.created) this.unfinished.set(id, record);
                    else if (!this.entries.has(id)) {
                        this.entries.set(id, {
                            note: record.note,
                            body: record.body,
                            status: 'unsent',
                            reason: 'offline',
                            creating: null,
                            open: false,
                        });
                    }
                }
                this.deps.changed();
            })
            .catch(() => undefined);
        return this.restoring;
    }

    /** 补传留在本机的（编辑页上打开着的除外）。一次补不完的下次再试，不提示。返回这次传完了几篇 */
    async upload(): Promise<number> {
        // 不留在本机的空间（私密笔记本）没有要补传的：没建成的那一篇只由编辑页去建
        if (!this.keepsUnsent) return 0;
        await this.restore();
        const jobs: Promise<boolean>[] = [];
        for (const entry of this.entries.values()) {
            const id = entry.note.id;
            if (entry.status !== 'unsent' || entry.open || entry.creating || this.uploads.has(id)) continue;
            jobs.push(this.track(id, this.uploadOne(entry)));
        }
        for (const [id, record] of this.unfinished) {
            if (!this.uploads.has(id)) jobs.push(this.track(id, this.finish(record)));
        }
        return (await Promise.all(jobs)).filter(Boolean).length;
    }

    /** 登出、会话失效：忘掉内存里的（本机的记录由登出时的清理删掉） */
    reset(): void {
        this.entries.clear();
        this.unfinished.clear();
        this.restoring = null;
        this.deps.changed();
    }

    // ---------------------------------------------------------------- 内部

    private track(id: string, job: Promise<boolean>): Promise<boolean> {
        const running = job.finally(() => this.uploads.delete(id));
        this.uploads.set(
            id,
            running.then(() => undefined),
        );
        return running;
    }

    private recordOf(entry: Entry, created: boolean): UnsentRecord {
        return { v: 1, body: entry.body, note: entry.note, created };
    }

    private save(entry: Entry): void {
        void this.deps.keep?.records.set(entry.note.id, this.recordOf(entry, false)).catch(() => undefined);
    }

    /** 补传一篇：先建，再存标题和正文。全部存上了返回 true */
    private async uploadOne(entry: Entry): Promise<boolean> {
        const id = entry.note.id;
        let created: Note;
        try {
            entry.creating = this.deps.gateway.create(entry.body).then((result) => result.note);
            created = await entry.creating;
        } catch {
            entry.creating = null;
            return false;
        }
        // 建好了：列表里换成服务端的这一篇。标题和正文还没存上，先记下来，存上之前刷新页面也会接着存
        const record = this.recordOf(entry, true);
        this.unfinished.set(id, record);
        await this.deps.keep?.records.set(id, record).catch(() => undefined);
        this.entries.delete(id);
        this.deps.created(created);
        this.deps.changed();
        return this.finish(record);
    }

    /** 服务端已经建好：存标题和正文（正文就是它的草稿），都存上了再删掉记录并返回 true */
    private async finish(record: UnsentRecord): Promise<boolean> {
        const keep = this.deps.keep;
        if (!keep) return false;
        const id = record.body.id;
        try {
            if (!isBlankTitle(record.note.title)) {
                const { note } = await this.deps.gateway.patch(id, {
                    mutation_id: this.deps.newMutationId(),
                    title: record.note.title,
                    updated_at: record.note.updated_at,
                });
                this.deps.created(note);
                // 标题存上了：重来时不用再存
                const rest: UnsentRecord = { ...record, note: { ...record.note, title: '' } };
                this.unfinished.set(id, rest);
                await keep.records.set(id, rest);
            }
            const draft = await keep.drafts.get(id);
            if (draft) {
                await this.deps.gateway.saveContent(
                    id,
                    contentRequest(draft.document, {
                        mutationId: this.deps.newMutationId(),
                        baseVersion: draft.baseVersion,
                        updatedAt: draft.savedAt,
                    }),
                );
                await keep.drafts.remove(id);
            }
        } catch (error) {
            // 连不上、暂停写入：下次再试。服务端明确拒绝（例如别处已经改过这篇）：不再自动存，
            // 草稿留着，打开这篇时会提示恢复
            if (unsentReason(error)) return false;
            this.unfinished.delete(id);
            await keep.records.remove(id).catch(() => undefined);
            return false;
        }
        this.unfinished.delete(id);
        await keep.records.remove(id).catch(() => undefined);
        return true;
    }
}
