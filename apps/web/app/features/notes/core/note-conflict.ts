// 正文保存遇到冲突、笔记已被彻底删除时怎么处理（docs/09-sync-protocol.md 第 7 节）。
// 不依赖 Vue：编辑页（useNoteEditorPane.ts）和双端联合测试里的 Web 一侧（apps/mobile/tool/joint/web-side.ts）共用，
// 测试走的就是界面上的这几步（D44）。
import type { Note, NoteDetail } from '@securenote/api-contract';
import type { NoteDocument, NoteSession } from './note-session';
import type { NotesGateway } from './notes.gateway';

/** 冲突时的三个选择：覆盖、另存副本、放弃我的修改 */
export type ConflictChoice = 'overwrite' | 'copy' | 'discard';

/** 另建副本要的：都取编辑页此刻的状态 */
export interface NoteCopyDeps {
    gateway: Pick<NotesGateway, 'get' | 'create'>;
    /** 这篇笔记现在的元数据。已经离开这篇时为 null，或者是另一篇 */
    note(): Note | null;
    /** 标题框里现在的标题（可能还没保存） */
    title(): string;
    /** 编辑器里现在的内容 */
    readDocument(): Promise<NoteDocument>;
    newMutationId(): string;
    newId(): string;
    /** 没有标题时副本用的标题 */
    untitled: string;
}

/** 处理冲突还要这篇笔记的保存会话 */
export interface NoteConflictDeps extends NoteCopyDeps {
    session: Pick<NoteSession, 'noteId' | 'overwrite' | 'adopt'>;
}

const pad = (value: number): string => value.toString().padStart(2, '0');

/** 冲突副本标题里的时间：月-日 时:分 */
export function copyStamp(now: number): string {
    const date = new Date(now);
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 用编辑器里现在的内容另建一篇笔记：冲突时「另存副本」（标题加上 suffix），原笔记没了时「另存为新笔记」（suffix 为空）。
 * 副本和原笔记在同一个文件夹，共用附件。没有这篇笔记时返回 null
 */
export async function createNoteCopy(deps: NoteCopyDeps, suffix: string): Promise<Note | null> {
    const current = deps.note();
    if (!current) return null;
    const document = await deps.readDocument();
    const result = await deps.gateway.create({
        mutation_id: deps.newMutationId(),
        id: deps.newId(),
        folder_id: current.folder_id,
        title: `${deps.title() || deps.untitled}${suffix}`,
        pinned: false,
        format: document.format,
        doc: document.doc,
        markdown: document.markdown,
        excerpt: document.excerpt,
        schema_version: document.schemaVersion,
        // 副本和原笔记共用附件
        ...(document.attachmentIds ? { attachment_ids: document.attachmentIds } : {}),
    });
    return result.note;
}

/**
 * 覆盖：以服务端的最新版本为基准重新提交。latest 是冲突时服务端给的元数据，没有时先问一次服务端。
 * 拿到版本号之后、重新提交之前调 onReady（界面在这时关掉对话框）
 */
export async function overwriteConflict(
    deps: NoteConflictDeps,
    latest: Note | null,
    onReady?: () => void,
): Promise<void> {
    const version = (latest ?? (await deps.gateway.get(deps.session.noteId)).note).content_version;
    onReady?.();
    await deps.session.overwrite(version);
}

/**
 * 放弃本地的改动，以服务端现在的版本为准（「另存副本」之后、「放弃我的修改」）。
 * 返回服务端的这篇笔记，由调用方载入编辑器；等服务端的这段时间里已经离开这篇时返回 null，什么都不改
 */
export async function adoptServerVersion(deps: NoteConflictDeps): Promise<NoteDetail | null> {
    const current = deps.note();
    if (!current) return null;
    const detail = await deps.gateway.get(current.id);
    if (deps.note()?.id !== current.id) return null;
    await deps.session.adopt(detail.note.content_version);
    return detail;
}
