// 把一份备份打成 ZIP 下载（docs/16-deployment.md 第 8.1、8.5 节）。
//
// 包里的布局与应用内导出相同：清单、文件夹树、每篇笔记一个 JSON，另有一份按文件夹组织的 Markdown，
// 方便直接阅读或迁移到别的工具。附件的文件不在包里（备份本身也不含它们），只有元数据。
// 私密笔记本里的条目原样放进 vault/ 下，仍然是密文。
import { ZipWriter } from '../../../utils/helper/zip';
import { type BackupIndex, type ReadFile, readNotes } from './backup-format';

export const EXPORT_FORMAT_VERSION = 1;

/** 文件名里不能用的字符换成下划线；太长的截断；空的给一个默认名。 */
export function safeName(name: string, fallback: string): string {
    const cleaned = name
        // eslint-disable-next-line no-control-regex
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/^[\s.]+|[\s.]+$/g, '')
        .slice(0, 80);
    return cleaned || fallback;
}

/** 同一个目录下不重名：重复的在后面加上（2）、（3）…… */
export function uniquePath(taken: Set<string>, path: string, extension: string): string {
    let candidate = `${path}${extension}`;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${path}（${n}）${extension}`;
    taken.add(candidate.toLowerCase());
    return candidate;
}

export async function buildBackupZip(
    index: BackupIndex,
    read: ReadFile,
    options: { untitled: string; trashName: string; now?: Date; onProgress?(done: number, total: number): void },
): Promise<Blob> {
    const zip = new ZipWriter(options.now);
    const json = (value: unknown): string => JSON.stringify(value, null, 2);
    const normalFolders = index.folders.filter((folder) => folder.scope === 'normal');
    const vaultFolders = index.folders.filter((folder) => folder.scope !== 'normal');

    zip.add(
        'manifest.json',
        json({
            kind: 'securenote-export',
            format: EXPORT_FORMAT_VERSION,
            source: 'backup',
            backup_id: index.manifest.backup_id,
            instance_id: index.manifest.instance_id,
            exported_at: index.manifest.completed_at,
            // 验证码器的条目不进包：网页解不开，也没有地方导入（备份里的计数不带过来）
            counts: {
                folders: index.manifest.counts.folders,
                notes: index.manifest.counts.notes,
                attachments: index.manifest.counts.attachments,
                references: index.manifest.counts.references,
            },
            // 附件的文件不在包里：它们还在实例的存储桶里
            attachments_included: false,
        }),
    );
    zip.add('folders.json', json(normalFolders));
    zip.add('attachments.json', json([...index.attachments.values()]));
    if (vaultFolders.length > 0) zip.add('vault/folders.json', json(vaultFolders));

    // 文件夹 id → 它在包里的目录。回收站里的条目放在单独的目录下
    const byId = new Map(normalFolders.map((folder) => [folder.id, folder]));
    const paths = new Map<string, string>();
    const taken = new Set<string>();
    const pathOf = (id: string | null, depth = 0): string => {
        if (id === null || depth > 32) return 'markdown';
        const known = paths.get(id);
        if (known) return known;
        const folder = byId.get(id);
        if (!folder) return 'markdown';
        const path = uniquePath(
            taken,
            `${pathOf(folder.parent_id, depth + 1)}/${safeName(folder.name ?? '', options.untitled)}`,
            '',
        );
        paths.set(id, path);
        return path;
    };

    let done = 0;
    for await (const note of readNotes(read, index, null)) {
        if (note.scope !== 'normal') {
            zip.add(`vault/notes/${note.id}.json`, json(note));
        } else {
            const { content, ...meta } = note;
            zip.add(
                `notes/${note.id}.json`,
                json({
                    ...meta,
                    pinned: note.pinned === 1,
                    attachment_ids: index.references.get(note.id) ?? [],
                    // 富文本笔记的正文是 Tiptap JSON；Markdown 笔记只有源码
                    doc: content.doc ? (JSON.parse(content.doc) as unknown) : null,
                    markdown: content.markdown ?? '',
                }),
            );
            const directory = note.deleted_at === null ? pathOf(note.folder_id) : `markdown/${options.trashName}`;
            zip.add(
                uniquePath(taken, `${directory}/${safeName(note.title ?? '', options.untitled)}`, '.md'),
                content.markdown ?? '',
            );
        }
        options.onProgress?.(++done, index.notes.length);
    }
    return zip.finish();
}
