// 一篇打开着的笔记的保存流程（docs/14-web-client.md 第 5.2、5.3 节）。
//
// 规则：
// - 停止输入几秒后自动保存；持续输入时最长每隔一段时间保存一次（间隔取自服务端下发的建议值）。
// - 同一篇笔记的保存请求串行：前一个有结果之后才发下一个。
// - 每次保存带上基准版本号。基准过期时不覆盖别处的修改，交给界面让用户选择。
// - 每次内容变化都写一份本地草稿，保存成功后删除。断网、写保护、关掉页面时内容都还在草稿里。
//
// 这里不依赖 Vue 和编辑器：编辑器里的内容、接口、草稿的存放都由调用方传入，所以流程本身可以单独测试。
import type { Note, NoteContentPutRequest } from '@securenote/api-contract';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import type { NotesGateway } from './notes.gateway';

/** 编辑器里的一份内容。字段与保存正文的接口一一对应。 */
export interface NoteDocument {
    format: 'rich' | 'markdown';
    /** 富文本笔记的 JSON；Markdown 笔记为 null */
    doc: string | null;
    markdown: string;
    excerpt: string;
    schemaVersion: number;
    /** 这份内容引用的附件。旧的草稿里没有这一项，那时不动服务端的引用关系 */
    attachmentIds?: string[];
}

/** 本地草稿：还没有保存到服务端的内容。 */
export interface Draft {
    /** 写草稿时笔记的正文版本。打开时与服务端的版本比较，判断草稿是基于哪一版写的 */
    baseVersion: number;
    savedAt: number;
    document: NoteDocument;
}

export interface DraftStore {
    get(noteId: string): Promise<Draft | null>;
    set(noteId: string, draft: Draft): Promise<void>;
    remove(noteId: string): Promise<void>;
}

/**
 * clean：与服务端一致。dirty：有改动，等着保存。saving：正在保存。
 * offline：连不上服务器，稍后自动重试。write_protected：今日写入额度用完，改动只在本地草稿里。
 * quota_exhausted：Cloudflare 的 D1 当日额度用完，同样只在本地草稿里，次日 UTC 零点恢复。
 * conflict：别处改了这篇笔记，等用户选择。error：服务端拒绝了这次保存（例如内容太长），需要用户处理。
 */
export type SaveState =
    'clean' | 'dirty' | 'saving' | 'offline' | 'write_protected' | 'quota_exhausted' | 'conflict' | 'error';

/** 暂时不能保存的原因：自己设的写入预算用完（写保护），或者 Cloudflare 的 D1 额度用完 */
export type WritePause = 'write_protected' | 'quota_exhausted';

export interface NoteSessionDeps {
    gateway: Pick<NotesGateway, 'saveContent'>;
    drafts: DraftStore;
    /** 取出编辑器里当前的内容。内容不能保存时（例如超过大小上限）抛出错误 */
    read(): NoteDocument | Promise<NoteDocument>;
    now(): number;
    newMutationId(): string;
    /** 持续输入时最长多久保存一次，毫秒 */
    maxIntervalMs(): number;
    /** 此刻暂停保存的原因，没有暂停时为 null */
    writesPaused(): WritePause | null;
    onState(state: SaveState): void;
    /** 保存成功 */
    onSaved(result: { contentVersion: number; changeSeq: number; document: NoteDocument; savedAt: number }): void;
    /** 基准版本过期。current 是服务端当前的元数据 */
    onConflict(current: Note | null): void;
    /** 笔记已经被物理删除 */
    onGone(): void;
    /** 服务端拒绝了这次保存 */
    onRejected(error: unknown): void;
}

/** 一份正文 → 保存正文的请求。编辑页、后台补传断网时新建的、重新登录后存留下的草稿共用 */
export function contentRequest(
    document: NoteDocument,
    fields: { mutationId: string; baseVersion: number; updatedAt: number },
): NoteContentPutRequest {
    return {
        mutation_id: fields.mutationId,
        base_content_version: fields.baseVersion,
        format: document.format,
        doc: document.doc,
        markdown: document.markdown,
        excerpt: document.excerpt,
        schema_version: document.schemaVersion,
        ...(document.attachmentIds ? { attachment_ids: document.attachmentIds } : {}),
        updated_at: fields.updatedAt,
    };
}

/** 停止输入多久后保存 */
export const IDLE_SAVE_MS = 4000;
/** 内容变化后多久写一次草稿 */
export const DRAFT_DELAY_MS = 800;
/** 连不上服务器时的重试间隔，逐次拉长 */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000];

type Timer = ReturnType<typeof setTimeout>;

export class NoteSession {
    private state: SaveState = 'clean';
    /** 编辑器里的内容比最近一次发出去的那份更新 */
    private dirty = false;
    private saving: Promise<void> | null = null;
    /** 一次已经发出、但不知道服务端有没有收到的保存。重试时必须原样重发（同一个变更 id、同一份内容） */
    private unconfirmed: { mutationId: string; document: NoteDocument } | null = null;
    private retries = 0;
    private idleTimer: Timer | null = null;
    private maxTimer: Timer | null = null;
    private draftTimer: Timer | null = null;
    private retryTimer: Timer | null = null;
    private disposed = false;
    private abandoned = false;

    constructor(
        readonly noteId: string,
        private baseVersion: number,
        private readonly deps: NoteSessionDeps,
    ) {}

    get currentState(): SaveState {
        return this.state;
    }

    get version(): number {
        return this.baseVersion;
    }

    /** 编辑器里的内容变了。 */
    markDirty(): void {
        if (this.disposed) return;
        this.dirty = true;
        // 冲突和被拒绝的状态要等用户处理，不因为继续输入而消失
        if (this.state === 'clean' || this.state === 'saving') this.setState(this.saving ? 'saving' : 'dirty');
        this.draftTimer ??= setTimeout(() => {
            this.draftTimer = null;
            void this.writeDraft();
        }, DRAFT_DELAY_MS);
        if (this.state === 'conflict' || this.state === 'error') return;
        this.schedule();
    }

    /** 安排下一次自动保存：停止输入一会儿之后，或者距离上次安排已经够久了。 */
    private schedule(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => void this.save(), IDLE_SAVE_MS);
        this.maxTimer ??= setTimeout(() => void this.save(), this.deps.maxIntervalMs());
    }

    /** 立刻保存（离开这篇笔记、页面转到后台、用户按了保存）。没有改动时什么都不做。 */
    async flush(): Promise<void> {
        if (this.saving) await this.saving;
        const pending = this.dirty || this.unconfirmed !== null;
        if (pending && this.state !== 'conflict' && this.state !== 'error') await this.save();
    }

    /** 冲突时选择「用我的版本覆盖」：以服务端的最新版本为基准重新提交。 */
    async overwrite(serverVersion: number): Promise<void> {
        this.baseVersion = serverVersion;
        this.dirty = true;
        this.setState('dirty');
        await this.save();
    }

    /** 编辑器里已经换成了服务端的内容（冲突时放弃自己的修改，或者别处的修改被载入）。 */
    async adopt(serverVersion: number): Promise<void> {
        this.clearTimers();
        this.baseVersion = serverVersion;
        this.dirty = false;
        this.unconfirmed = null;
        this.retries = 0;
        this.setState('clean');
        await this.deps.drafts.remove(this.noteId).catch(() => undefined);
    }

    /** 被拒绝之后（例如内容太长）用户改了内容，再试一次。 */
    async retry(): Promise<void> {
        if (this.state === 'offline') {
            // 有一次没确认的保存在等着重发，不用另外标记
            await this.save();
        } else if (this.state === 'error' || this.state === 'write_protected' || this.state === 'quota_exhausted') {
            this.dirty = true;
            this.setState('dirty');
            await this.save();
        }
    }

    /** 关闭这篇笔记。不再保存；还没保存的内容留在草稿里。 */
    async dispose(): Promise<void> {
        this.disposed = true;
        this.clearTimers();
        if (this.dirty || this.unconfirmed !== null) await this.writeDraft();
    }

    /** 会话结束了（登出或失效）：不再保存，也不再往本机写草稿（草稿随会话一起清掉）。 */
    abandon(): void {
        this.disposed = true;
        this.abandoned = true;
        this.clearTimers();
    }

    // ---------------------------------------------------------------- 内部

    private setState(state: SaveState): void {
        if (this.state === state) return;
        this.state = state;
        this.deps.onState(state);
    }

    private clearTimers(): void {
        for (const timer of [this.idleTimer, this.maxTimer, this.draftTimer, this.retryTimer]) {
            if (timer) clearTimeout(timer);
        }
        this.idleTimer = this.maxTimer = this.draftTimer = this.retryTimer = null;
    }

    private async writeDraft(): Promise<void> {
        if (this.abandoned) return;
        try {
            const document = await this.deps.read();
            // 读内容的这一会儿会话可能结束了：草稿已经被清掉，不能再写回去
            if (this.abandoned) return;
            await this.deps.drafts.set(this.noteId, {
                baseVersion: this.baseVersion,
                savedAt: this.deps.now(),
                document,
            });
        } catch {
            // 草稿写不进去（浏览器禁用了本地存储等）不影响正常的保存
        }
    }

    private save(): Promise<void> {
        // 串行：上一个还没结束时不发新的。期间又有改动的话，它结束后会重新安排一次自动保存
        this.saving ??= this.saveOnce().finally(() => {
            this.saving = null;
        });
        return this.saving;
    }

    private async saveOnce(): Promise<void> {
        if (this.disposed || (!this.dirty && !this.unconfirmed)) return;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        if (this.maxTimer) clearTimeout(this.maxTimer);
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.idleTimer = this.maxTimer = this.retryTimer = null;

        const paused = this.deps.writesPaused();
        if (paused !== null) {
            // 不发请求，改动只写本地草稿。额度恢复后由调用方再触发
            this.setState(paused);
            await this.writeDraft();
            return;
        }

        // 上一次的请求不知道有没有到达服务端时，原样重发那一次：
        // 换了内容却沿用同一个变更 id，服务端会当成重复的请求而不保存新内容
        const sendingLatest = this.unconfirmed === null;
        if (sendingLatest) this.dirty = false;
        this.setState('saving');

        let attempt = this.unconfirmed;
        try {
            attempt ??= { mutationId: this.deps.newMutationId(), document: await this.deps.read() };
            const saved = await this.deps.gateway.saveContent(
                this.noteId,
                contentRequest(attempt.document, {
                    mutationId: attempt.mutationId,
                    baseVersion: this.baseVersion,
                    updatedAt: this.deps.now(),
                }),
            );
            this.baseVersion = saved.content_version;
            this.unconfirmed = null;
            this.retries = 0;
            this.deps.onSaved({
                contentVersion: saved.content_version,
                changeSeq: saved.change_seq,
                document: attempt.document,
                savedAt: this.deps.now(),
            });
            if (this.dirty) {
                // 保存期间又有改动：不立刻再存（否则持续输入时会一个接一个地发请求），按正常的节奏再安排
                this.setState('dirty');
                if (!this.disposed) this.schedule();
            } else {
                this.setState('clean');
                // 等着写的那份草稿也不用写了：内容已经在服务器上
                if (this.draftTimer) clearTimeout(this.draftTimer);
                this.draftTimer = null;
                await this.deps.drafts.remove(this.noteId).catch(() => undefined);
            }
        } catch (error) {
            const code = isApiError(error) ? error.code : null;
            if (code === CLIENT_ERROR.network && attempt) {
                // 请求可能已经到了服务端。记下这一次，重试时原样重发
                this.unconfirmed = attempt;
                this.setState('offline');
                await this.writeDraft();
                const delay = RETRY_DELAYS_MS[Math.min(this.retries, RETRY_DELAYS_MS.length - 1)]!;
                this.retries++;
                this.retryTimer = setTimeout(() => void this.save(), delay);
                return;
            }
            // 服务端明确没有保存：这份内容仍然是待保存的改动
            this.unconfirmed = null;
            this.dirty = true;
            await this.writeDraft();
            if (code === 'conflict') {
                this.setState('conflict');
                const current = isApiError(error) ? (error.details.note as Note | null | undefined) : null;
                this.deps.onConflict(current ?? null);
            } else if (code === 'gone') {
                this.setState('error');
                this.deps.onGone();
            } else if (code === 'write_protected' || code === 'quota_exhausted') {
                this.setState(code);
            } else {
                this.setState('error');
                this.deps.onRejected(error);
            }
        }
    }
}
