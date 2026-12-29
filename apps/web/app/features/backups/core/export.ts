// 应用内导出（docs/16-deployment.md 第 8.1 节）：把整个实例的内容在浏览器里打成一个 ZIP。
//
// 数据来自同步接口：先拉取全部元数据，再分批取正文，附件逐个下载。数据不经过任何第三方。
// 包里的布局：
//
//   manifest.json                      格式版本、实例 id、导出时间、条目数量
//   folders.json                       文件夹树
//   attachments.json                   附件的元数据
//   notes/<id>.json                    每篇笔记的元数据和内容
//   markdown/<文件夹路径>/<标题>.md     每篇笔记的 Markdown，方便直接阅读或迁移到别的工具
//   attachments/<id>/<文件名>          附件的文件
//   vault/…                            私密笔记本，见 vault-package.ts
//
// 这里不依赖浏览器的具体能力和接口客户端：数据源由调用方传入，流程本身可以单独测试。
import type { Attachment, Folder, Note, NoteContent } from '@securenote/api-contract';
import { ZipWriter } from '../../../utils/helper/zip';
import { EXPORT_FORMAT_VERSION, safeName, uniquePath } from './export-zip';

export const EXPORT_KIND = 'securenote-export';

/** 私密笔记本在这个包里是什么形态。 */
export type VaultExportMode = 'none' | 'encrypted' | 'plain';

export interface ExportManifest {
    kind: string;
    format: number;
    /** app：应用内导出；backup：由一份定期备份打包而来 */
    source: 'app' | 'backup';
    instance_id: string | null;
    exported_at: number;
    counts: { folders: number; notes: number; attachments: number };
    /** 包里有没有附件的文件。没有时只有它们的元数据 */
    attachments_included: boolean;
    vault: VaultExportMode;
}

/** 包里的一篇笔记。 */
export interface ExportedNote {
    type: 'note';
    id: string;
    scope: 'normal' | 'vault';
    folder_id: string | null;
    title: string;
    excerpt: string;
    format: string;
    pinned: boolean;
    schema_version: number;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    attachment_ids: string[];
    /** 富文本笔记的正文（Tiptap JSON）。Markdown 笔记为 null */
    doc: unknown;
    /** 富文本笔记是派生的 Markdown；Markdown 笔记是源码本身 */
    markdown: string;
}

/** 导出时读数据的地方。正式的实现走同步接口。 */
export interface ExportSource {
    /** 普通区的全部元数据，含回收站里的 */
    pull(): Promise<{ folders: Folder[]; notes: Note[]; attachments: Attachment[] }>;
    /** 一批笔记的正文。可以少返回（已经不存在的） */
    contents(ids: string[]): Promise<NoteContent[]>;
    /** 一个附件的文件。取不到（已经被回收、没有启用附件）时返回 null */
    file(id: string): Promise<Blob | null>;
}

export interface ExportOptions {
    instanceId: string | null;
    now: Date;
    /** 没有标题的笔记、没有名字的文件夹在包里叫什么 */
    untitled: string;
    /** 回收站里的条目放在哪个目录下 */
    trashName: string;
    /** 要不要把附件的文件放进包里 */
    includeAttachments: boolean;
    /** 从正文里找出引用的附件 id */
    attachmentIds(format: string, doc: unknown, markdown: string): string[];
    /**
     * 把私密笔记本写进包里（vault/ 下）。不导出私密笔记本时不传。
     * 明文导出时 write 用 writeLibrary 把解密后的内容按同样的布局写一遍；加密导出见 vault-package.ts。
     */
    vault?: { mode: Exclude<VaultExportMode, 'none'>; write(zip: ZipWriter): Promise<void> };
    onProgress?(progress: ExportProgress): void;
}

export interface ExportProgress {
    stage: 'notes' | 'attachments' | 'vault';
    done: number;
    total: number;
}

export interface ExportReport {
    folders: number;
    notes: number;
    attachments: number;
    /** 文件取不到的附件的名字。它们的元数据还在包里 */
    missingAttachments: string[];
    bytes: number;
}

/** 一次取多少篇正文 */
const CONTENT_BATCH = 50;

const ATTACHMENT_URL =
    /sn-attachment:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(#(?:video|audio))?/g;

/**
 * 把 Markdown 里的附件地址（sn-attachment:<id>）改写成指向包内文件的相对路径，
 * 这样解压出来之后用别的 Markdown 工具打开，图片就能显示。
 * depth 是这个 .md 文件在 markdown/ 下有多深（直接在 markdown/ 下是 0）。
 */
export function rewriteAttachmentUrls(markdown: string, depth: number, files: ReadonlyMap<string, string>): string {
    const up = '../'.repeat(depth + 1);
    return markdown.replace(ATTACHMENT_URL, (whole: string, id: string) => {
        const path = files.get(id);
        if (!path) return whole;
        return up + path.split('/').map(encodeURIComponent).join('/');
    });
}

/** 写一份内容时要用到的选项。 */
export type LibraryOptions = Pick<
    ExportOptions,
    'untitled' | 'trashName' | 'includeAttachments' | 'attachmentIds' | 'onProgress'
>;

/**
 * 把一份内容（文件夹、笔记、附件）写进包里。base 是它在包里的位置：
 * 普通区直接在最外层（空串），明文导出的私密笔记本在 vault/ 下，布局相同。
 */
export async function writeLibrary(
    zip: ZipWriter,
    base: string,
    scope: 'normal' | 'vault',
    source: ExportSource,
    options: LibraryOptions,
): Promise<ExportReport> {
    const json = (value: unknown): string => JSON.stringify(value, null, 2);
    const { folders, notes, attachments } = await source.pull();
    const report: ExportReport = {
        folders: folders.length,
        notes: notes.length,
        attachments: attachments.length,
        missingAttachments: [],
        bytes: 0,
    };

    // 同步序号、上传状态这类内部字段不导出
    zip.add(
        `${base}folders.json`,
        json(folders.map((folder) => ({ type: 'folder', scope, ...folder, change_seq: undefined }))),
    );
    zip.add(
        `${base}attachments.json`,
        json(attachments.map((item) => ({ type: 'attachment', ...item, change_seq: undefined, status: undefined }))),
    );

    // ---- 附件在包里的路径（相对于 base）。先定下来：笔记的 Markdown 要指向它们
    const files = new Map<string, string>();
    const taken = new Set<string>();
    if (options.includeAttachments) {
        for (const attachment of attachments) {
            files.set(
                attachment.id,
                uniquePath(taken, `attachments/${attachment.id}/${safeName(attachment.name, 'file')}`, ''),
            );
        }
    }

    // ---- 文件夹 id → 它在包里的目录
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const paths = new Map<string, string>();
    const pathOf = (id: string | null, depth = 0): string => {
        if (id === null || depth > 32) return 'markdown';
        const known = paths.get(id);
        if (known) return known;
        const folder = byId.get(id);
        if (!folder) return 'markdown';
        const path = uniquePath(
            taken,
            `${pathOf(folder.parent_id, depth + 1)}/${safeName(folder.name, options.untitled)}`,
            '',
        );
        paths.set(id, path);
        return path;
    };
    /** 文件夹自己或者它的上级在回收站里 */
    const inTrash = (id: string | null, depth = 0): boolean => {
        const folder = id === null ? undefined : byId.get(id);
        if (!folder || depth > 32) return false;
        return folder.deleted_at !== null || inTrash(folder.parent_id, depth + 1);
    };

    // ---- 笔记：分批取正文
    let done = 0;
    options.onProgress?.({ stage: 'notes', done, total: notes.length });
    for (let at = 0; at < notes.length; at += CONTENT_BATCH) {
        const batch = notes.slice(at, at + CONTENT_BATCH);
        const contents = new Map((await source.contents(batch.map((note) => note.id))).map((c) => [c.id, c]));
        for (const note of batch) {
            const content = contents.get(note.id);
            // 拉取元数据之后、取正文之前被彻底删除了：不导出
            if (content) {
                const doc = content.doc === null ? null : (JSON.parse(content.doc) as unknown);
                const exported: ExportedNote = {
                    type: 'note',
                    id: note.id,
                    scope,
                    folder_id: note.folder_id,
                    title: note.title,
                    excerpt: note.excerpt,
                    format: content.format,
                    pinned: note.pinned,
                    schema_version: content.schema_version,
                    created_at: note.created_at,
                    updated_at: note.updated_at,
                    deleted_at: note.deleted_at,
                    attachment_ids: options.attachmentIds(content.format, doc, content.markdown),
                    doc,
                    markdown: content.markdown,
                };
                zip.add(`${base}notes/${note.id}.json`, json(exported));

                const trashed = note.deleted_at !== null || inTrash(note.folder_id);
                const directory = trashed ? `markdown/${options.trashName}` : pathOf(note.folder_id);
                const path = uniquePath(taken, `${directory}/${safeName(note.title, options.untitled)}`, '.md');
                // markdown/ 后面有几级目录
                const depth = path.split('/').length - 2;
                zip.add(base + path, rewriteAttachmentUrls(content.markdown, depth, files));
            } else {
                report.notes--;
            }
            options.onProgress?.({ stage: 'notes', done: ++done, total: notes.length });
        }
    }

    // ---- 附件的文件：逐个取，以 Blob 的形式加入，不读进内存
    if (options.includeAttachments) {
        let fetched = 0;
        options.onProgress?.({ stage: 'attachments', done: fetched, total: attachments.length });
        for (const attachment of attachments) {
            const blob = await source.file(attachment.id).catch(() => null);
            if (blob) await zip.addBlob(base + files.get(attachment.id)!, blob);
            else report.missingAttachments.push(attachment.name || attachment.id);
            options.onProgress?.({ stage: 'attachments', done: ++fetched, total: attachments.length });
        }
    }
    return report;
}

export async function buildExport(
    source: ExportSource,
    options: ExportOptions,
): Promise<{ blob: Blob; report: ExportReport }> {
    const zip = new ZipWriter({ now: options.now });
    // 清单要写在最前面，而条目的数量要等内容写完才知道：先把内容写进另一个写入器里
    const content = new ZipWriter({ now: options.now });
    const report = await writeLibrary(content, '', 'normal', source, options);

    const manifest: ExportManifest = {
        kind: EXPORT_KIND,
        format: EXPORT_FORMAT_VERSION,
        source: 'app',
        instance_id: options.instanceId,
        exported_at: options.now.getTime(),
        counts: { folders: report.folders, notes: report.notes, attachments: report.attachments },
        attachments_included: options.includeAttachments,
        vault: options.vault?.mode ?? 'none',
    };
    zip.add('manifest.json', JSON.stringify(manifest, null, 2));
    zip.append(content);

    if (options.vault) {
        options.onProgress?.({ stage: 'vault', done: 0, total: 1 });
        await options.vault.write(zip);
        options.onProgress?.({ stage: 'vault', done: 1, total: 1 });
    }

    const blob = zip.finish();
    report.bytes = blob.size;
    return { blob, report };
}
