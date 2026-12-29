// 导入（docs/16-deployment.md 第 8.1 节）：把一个导出包、或者一批 .md 文件里的内容写进当前实例。
//
// 导入出来的内容一律用新的 id：同一个包可以导入到原来的实例而不和现有的条目冲突
// （彻底删除过的 id 也不能复活），导入两次得到两份。文件夹结构照原样建在最外层。
// 附件从包里读出来重新上传，正文里的附件 id 换成新的；实例没有启用附件时跳过附件并列出来，笔记照常导入。
//
// 写入走同步的推送接口：它能带上原来的创建时间和编辑时间。
// 这里不依赖浏览器的具体能力和接口客户端，由调用方传入。
import type { Mutation, MutationResult } from '@securenote/api-contract';
import { keyBetween } from '../../../utils/helper/sort-key';
import { ApiError } from '../../shell/core/api';
import { EXPORT_KIND, type ExportedNote, type ExportManifest } from './export';
import { EXPORT_FORMAT_VERSION } from './export-zip';

/** 导出包里读文件用到的那一部分 ZipReader。 */
export interface PackageReader {
    entries: readonly { path: string; size: number }[];
    find(path: string): { path: string; size: number } | undefined;
    text(entry: { path: string }): Promise<string>;
    blob(entry: { path: string }): Promise<Blob>;
}

export interface ImportDeps {
    /** 向普通流推送一个变更 */
    push(mutation: Mutation): Promise<MutationResult>;
    /** 上传一个附件，返回新的附件 id。实例没有启用附件时为 null */
    upload: ((file: File) => Promise<{ id: string }>) | null;
    newId(): string;
    newMutationId(): string;
    describeError(error: unknown): string;
    /** 富文本笔记的 schema 版本上限：比它新的笔记这个版本的编辑器打不开 */
    schemaVersion: number;
    /** 几处给用户看的文字 */
    text: { untitledFolder: string; newerSchema: string };
}

export interface ImportReport {
    folders: number;
    notes: number;
    attachments: number;
    /** 导出时就在回收站里的条目，不导入 */
    skippedTrashed: number;
    /** 没能导入的附件的名字（实例没有启用附件、包里没有它的文件、上传失败） */
    skippedAttachments: string[];
    failed: { title: string; reason: string }[];
    /** 包里有私密笔记本的内容，这里没有处理。backup：由定期备份打包的，私密部分是密文、没有密钥信息，导入不了 */
    vault: 'none' | 'encrypted' | 'plain' | 'backup';
}

export interface ImportProgress {
    stage: 'folders' | 'attachments' | 'notes';
    done: number;
    total: number;
}

/** 这个文件不是能导入的导出包。 */
export class ImportFormatError extends Error {
    constructor(readonly reason: 'not_export' | 'newer_format') {
        super(reason);
        this.name = 'ImportFormatError';
    }
}

interface ExportedFolder {
    id: string;
    parent_id: string | null;
    name: string | null;
    sort_key: string;
    created_at?: number;
    updated_at?: number;
    deleted_at: number | null;
}

interface ExportedAttachment {
    id: string;
    name: string | null;
    mime: string | null;
}

const emptyReport = (): ImportReport => ({
    folders: 0,
    notes: 0,
    attachments: 0,
    skippedTrashed: 0,
    skippedAttachments: [],
    failed: [],
    vault: 'none',
});

/** 推送一个变更；没有被接受时抛出原因。 */
async function apply(
    deps: Pick<ImportDeps, 'push' | 'newMutationId'>,
    mutation: Omit<Mutation, 'mutation_id'>,
): Promise<MutationResult> {
    const result = await deps.push({ mutation_id: deps.newMutationId(), ...mutation } as Mutation);
    if (result.status !== 'ok' && result.status !== 'adjusted') {
        // 和单条写接口被拒绝时是同一种错误，说明文字由调用方按错误码给
        throw new ApiError(
            result.error?.code ?? result.status,
            400,
            result.error?.message ?? result.status,
            result.error?.details ?? {},
        );
    }
    return result;
}

export async function readManifest(reader: PackageReader): Promise<ExportManifest> {
    const entry = reader.find('manifest.json');
    if (!entry) throw new ImportFormatError('not_export');
    let manifest: Partial<ExportManifest>;
    try {
        manifest = JSON.parse(await reader.text(entry)) as Partial<ExportManifest>;
    } catch {
        throw new ImportFormatError('not_export');
    }
    if (manifest.kind !== EXPORT_KIND) throw new ImportFormatError('not_export');
    if ((manifest.format ?? 0) > EXPORT_FORMAT_VERSION) throw new ImportFormatError('newer_format');
    return manifest as ExportManifest;
}

/** 把导出时的 id 换成新的。文字里出现的每一处都换：富文本的 JSON 和 Markdown 源码里都是完整的 id。 */
export function replaceIds(text: string, ids: ReadonlyMap<string, string>): string {
    let out = text;
    for (const [from, to] of ids) if (out.includes(from)) out = out.split(from).join(to);
    return out;
}

/**
 * 导入一个导出包里普通区的内容。私密笔记本的部分由 vault-import 处理，这里只在报告里说明包里有。
 */
export async function importPackage(
    reader: PackageReader,
    deps: ImportDeps,
    onProgress?: (progress: ImportProgress) => void,
): Promise<ImportReport> {
    const manifest = await readManifest(reader);
    const report = emptyReport();
    const backupVault = manifest.source === 'backup' && reader.entries.some((entry) => entry.path.startsWith('vault/'));
    report.vault = backupVault ? 'backup' : (manifest.vault ?? 'none');

    const readJson = async <T>(path: string, fallback: T): Promise<T> => {
        const entry = reader.find(path);
        return entry ? (JSON.parse(await reader.text(entry)) as T) : fallback;
    };
    const folders = await readJson<ExportedFolder[]>('folders.json', []);
    const attachments = new Map(
        (await readJson<ExportedAttachment[]>('attachments.json', [])).map((item) => [item.id, item]),
    );

    // ---- 文件夹：上级先建。回收站里的（自己或上级）不导入
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const alive = (folder: ExportedFolder, depth = 0): boolean => {
        if (folder.deleted_at !== null || depth > 32) return false;
        if (folder.parent_id === null) return true;
        const parent = byId.get(folder.parent_id);
        return parent !== undefined && alive(parent, depth + 1);
    };
    const depthOf = (folder: ExportedFolder): number => {
        let depth = 0;
        for (let at = folder; at.parent_id !== null && depth < 32; depth++) at = byId.get(at.parent_id)!;
        return depth;
    };
    const wanted = folders.filter((folder) => alive(folder)).sort((a, b) => depthOf(a) - depthOf(b));
    report.skippedTrashed += folders.length - wanted.length;

    const aliveIds = new Set(wanted.map((folder) => folder.id));
    const folderIds = new Map<string, string>();
    let done = 0;
    onProgress?.({ stage: 'folders', done, total: wanted.length });
    for (const folder of wanted) {
        const id = deps.newId();
        try {
            await apply(deps, {
                type: 'folder.put',
                id,
                name: folder.name || deps.text.untitledFolder,
                parent_id: folder.parent_id === null ? null : (folderIds.get(folder.parent_id) ?? null),
                sort_key: folder.sort_key,
                created_at: folder.created_at,
                updated_at: folder.updated_at,
            });
            folderIds.set(folder.id, id);
            report.folders++;
        } catch (error) {
            report.failed.push({ title: folder.name ?? '', reason: deps.describeError(error) });
        }
        onProgress?.({ stage: 'folders', done: ++done, total: wanted.length });
    }

    // ---- 笔记：先读一遍，知道要用到哪些附件
    const noteEntries = reader.entries.filter((entry) => /^notes\/[^/]+\.json$/.test(entry.path));
    const notes: ExportedNote[] = [];
    for (const entry of noteEntries) {
        try {
            const note = JSON.parse(await reader.text(entry)) as ExportedNote;
            // 笔记自己在回收站里，或者它所在的文件夹（及其上级）在回收站里
            const trashed =
                note.deleted_at !== null ||
                (note.folder_id !== null && byId.has(note.folder_id) && !aliveIds.has(note.folder_id));
            if (trashed) report.skippedTrashed++;
            else notes.push(note);
        } catch (error) {
            report.failed.push({ title: entry.path, reason: deps.describeError(error) });
        }
    }

    // ---- 附件：被要导入的笔记引用到的才上传，每个只传一次
    const used = [...new Set(notes.flatMap((note) => note.attachment_ids ?? []))];
    const attachmentIds = new Map<string, string>();
    done = 0;
    onProgress?.({ stage: 'attachments', done, total: used.length });
    for (const id of used) {
        const meta = attachments.get(id);
        const label = meta?.name || id;
        const entry = reader.entries.find((item) => item.path.startsWith(`attachments/${id}/`));
        if (!deps.upload || !entry) {
            report.skippedAttachments.push(label);
        } else {
            try {
                const blob = await reader.blob(entry);
                const name = meta?.name || entry.path.slice(entry.path.lastIndexOf('/') + 1);
                const file = new File([blob], name, { type: meta?.mime ?? 'application/octet-stream' });
                attachmentIds.set(id, (await deps.upload(file)).id);
                report.attachments++;
            } catch {
                report.skippedAttachments.push(label);
            }
        }
        onProgress?.({ stage: 'attachments', done: ++done, total: used.length });
    }

    // ---- 笔记
    done = 0;
    onProgress?.({ stage: 'notes', done, total: notes.length });
    for (const note of notes) {
        try {
            const rich = note.format === 'rich';
            if (rich && note.schema_version > deps.schemaVersion) {
                throw new Error(deps.text.newerSchema);
            }
            await apply(deps, {
                type: 'note.create',
                id: deps.newId(),
                folder_id: note.folder_id === null ? null : (folderIds.get(note.folder_id) ?? null),
                title: note.title ?? '',
                pinned: note.pinned === true,
                format: note.format,
                doc: rich ? replaceIds(JSON.stringify(note.doc), attachmentIds) : null,
                markdown: replaceIds(note.markdown ?? '', attachmentIds),
                excerpt: note.excerpt ?? '',
                schema_version: rich ? note.schema_version : 0,
                // 没能导入的附件不声明引用：正文里它显示成「附件不存在」的占位
                attachment_ids: (note.attachment_ids ?? []).flatMap((id) => attachmentIds.get(id) ?? []),
                created_at: note.created_at,
                updated_at: note.updated_at,
            });
            report.notes++;
        } catch (error) {
            report.failed.push({ title: note.title ?? '', reason: deps.describeError(error) });
        }
        onProgress?.({ stage: 'notes', done: ++done, total: notes.length });
    }
    return report;
}

// ---------------------------------------------------------------- 导入 .md 文件

/** 要导入的一个 Markdown 文件。path 是相对路径，目录结构会变成文件夹。 */
export interface MarkdownFile {
    path: string;
    size: number;
    text(): Promise<string>;
}

export interface MarkdownImportDeps extends Pick<ImportDeps, 'push' | 'newId' | 'newMutationId' | 'describeError'> {
    /** 由 Markdown 源码生成摘要 */
    excerpt(markdown: string): string;
    /** Markdown 源码的大小上限（字节） */
    maxBytes: number;
    /** 文件太大时的说明 */
    tooLarge: string;
}

const MARKDOWN_EXTENSION = /\.(md|markdown|mdown|txt)$/i;

export const isMarkdownFile = (name: string): boolean => MARKDOWN_EXTENSION.test(name);

/**
 * 导入一批 Markdown 文件：每个文件成为一篇 Markdown 笔记，源码原样保留，标题取文件名；
 * 文件所在的目录变成文件夹。不是 Markdown 的文件跳过。
 */
export async function importMarkdownFiles(
    files: readonly MarkdownFile[],
    deps: MarkdownImportDeps,
    onProgress?: (progress: ImportProgress) => void,
): Promise<ImportReport> {
    const report = emptyReport();
    const wanted = files
        .map((file) => ({ file, parts: file.path.split(/[\\/]+/).filter((part) => part !== '' && part !== '.') }))
        .filter((item) => item.parts.length > 0 && isMarkdownFile(item.parts.at(-1)!))
        .sort((a, b) => a.file.path.localeCompare(b.file.path));

    // ---- 目录 → 文件夹。按路径建，同一个目录只建一次；同级按出现的顺序排
    const folderIds = new Map<string, string | null>([['', null]]);
    const lastKey = new Map<string, string>();
    const ensureFolder = async (parts: string[]): Promise<string | null> => {
        const path = parts.join('/');
        const known = folderIds.get(path);
        if (known !== undefined) return known;
        const parentPath = parts.slice(0, -1).join('/');
        const parentId = await ensureFolder(parts.slice(0, -1));
        const id = deps.newId();
        const sortKey = keyBetween(lastKey.get(parentPath) ?? null, null);
        try {
            await apply(deps, {
                type: 'folder.put',
                id,
                name: parts.at(-1)!.slice(0, 200),
                parent_id: parentId,
                sort_key: sortKey,
            });
            lastKey.set(parentPath, sortKey);
            folderIds.set(path, id);
            report.folders++;
            return id;
        } catch (error) {
            // 建不了（例如层级太深）：里面的笔记放到它的上一级
            report.failed.push({ title: path, reason: deps.describeError(error) });
            folderIds.set(path, parentId);
            return parentId;
        }
    };

    let done = 0;
    onProgress?.({ stage: 'notes', done, total: wanted.length });
    for (const { file, parts } of wanted) {
        const title = parts.at(-1)!.replace(MARKDOWN_EXTENSION, '');
        try {
            if (file.size > deps.maxBytes) throw new Error(deps.tooLarge);
            const markdown = await file.text();
            if (new TextEncoder().encode(markdown).length > deps.maxBytes) throw new Error(deps.tooLarge);
            await apply(deps, {
                type: 'note.create',
                id: deps.newId(),
                folder_id: await ensureFolder(parts.slice(0, -1)),
                title: title.slice(0, 500),
                pinned: false,
                format: 'markdown',
                doc: null,
                markdown,
                excerpt: deps.excerpt(markdown),
                schema_version: 0,
                attachment_ids: [],
            });
            report.notes++;
        } catch (error) {
            report.failed.push({ title: file.path, reason: deps.describeError(error) });
        }
        onProgress?.({ stage: 'notes', done: ++done, total: wanted.length });
    }
    return report;
}
