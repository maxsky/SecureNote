// 导出与导入（docs/16-deployment.md 第 8.1 节）：导出包的布局、导出再导入内容完整、导入 .md 文件。
import type { Attachment, Folder, Mutation, MutationResult, Note, NoteContent } from '@securenote/api-contract';
import { describe, expect, it } from 'vitest';
import {
    buildExport,
    type ExportedNote,
    type ExportManifest,
    type ExportOptions,
    type ExportSource,
    rewriteAttachmentUrls,
} from '../app/features/backups/core/export';
import {
    type ImportDeps,
    ImportFormatError,
    importMarkdownFiles,
    importPackage,
    isMarkdownFile,
    type MarkdownFile,
    readManifest,
} from '../app/features/backups/core/import';
import { ApiError } from '../app/features/shell/core/api';
import { ZipReader, ZipWriter } from '../app/utils/helper/zip';

const uuid = (n: number): string => `00000000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const folder = (n: number, fields: Partial<Folder> = {}): Folder => ({
    id: uuid(n),
    parent_id: null,
    name: `文件夹 ${n}`,
    sort_key: `a${n}`,
    created_at: 1000 + n,
    updated_at: 2000 + n,
    deleted_at: null,
    change_seq: n,
    ...fields,
});

const note = (n: number, fields: Partial<Note> = {}): Note => ({
    id: uuid(n),
    folder_id: null,
    title: `笔记 ${n}`,
    excerpt: `摘要 ${n}`,
    format: 'markdown',
    pinned: false,
    schema_version: 0,
    content_version: 1,
    content_size: 10,
    created_at: 3000 + n,
    updated_at: 4000 + n,
    deleted_at: null,
    change_seq: n,
    ...fields,
});

const attachment = (n: number, fields: Partial<Attachment> = {}): Attachment => ({
    id: uuid(n),
    kind: 'image',
    status: 'committed',
    size: 4,
    name: `图 ${n}.png`,
    mime: 'image/png',
    width: 10,
    height: 10,
    duration_ms: null,
    sha256: null,
    has_thumb: false,
    created_at: 5000 + n,
    change_seq: n,
    ...fields,
});

const IMAGE = uuid(0x101);
const VIDEO = uuid(0x102);
const ORPHAN = uuid(0x103);

const richDoc = {
    type: 'doc',
    content: [
        { type: 'paragraph', content: [{ type: 'text', text: '带图的笔记' }] },
        { type: 'image', attrs: { attachmentId: IMAGE, alt: '图' } },
    ],
};

/** 一个小的实例：两层文件夹、一个回收站里的文件夹、五篇笔记、三个附件。 */
function library() {
    const folders = [
        folder(1, { name: '工作' }),
        folder(2, { name: '周报', parent_id: uuid(1) }),
        folder(3, { deleted_at: 9 }),
    ];
    const notes = [
        note(10, { title: '在最外层', format: 'rich', schema_version: 1 }),
        note(11, { title: '周报/一', folder_id: uuid(2), pinned: true }),
        note(12, { title: '在回收站里', deleted_at: 99 }),
        note(13, { title: '文件夹在回收站里', folder_id: uuid(3) }),
        note(14, { title: '', folder_id: uuid(1) }),
    ];
    const contents = new Map<string, NoteContent>([
        [
            uuid(10),
            {
                id: uuid(10),
                format: 'rich',
                schema_version: 1,
                content_version: 3,
                doc: JSON.stringify(richDoc),
                markdown: `带图的笔记\n\n![图](sn-attachment:${IMAGE})`,
            },
        ],
        [
            uuid(11),
            {
                id: uuid(11),
                format: 'markdown',
                schema_version: 0,
                content_version: 1,
                doc: null,
                markdown: `# 周报\n\n![](sn-attachment:${IMAGE})\n\n![片](sn-attachment:${VIDEO}#video)`,
            },
        ],
        [
            uuid(12),
            { id: uuid(12), format: 'markdown', schema_version: 0, content_version: 1, doc: null, markdown: '删掉的' },
        ],
        [
            uuid(13),
            {
                id: uuid(13),
                format: 'markdown',
                schema_version: 0,
                content_version: 1,
                doc: null,
                markdown: '跟着文件夹删掉的',
            },
        ],
        [
            uuid(14),
            {
                id: uuid(14),
                format: 'markdown',
                schema_version: 0,
                content_version: 1,
                doc: null,
                markdown: '没有标题',
            },
        ],
    ]);
    const attachments = [
        attachment(0x101),
        attachment(0x102, { kind: 'video', name: '片.mp4', mime: 'video/mp4' }),
        attachment(0x103, { name: '没人用.png' }),
    ];
    const files = new Map<string, Blob>([
        [IMAGE, new Blob([Uint8Array.from([1, 2, 3, 4])])],
        [VIDEO, new Blob([Uint8Array.from([9, 9])])],
    ]);
    return { folders, notes, contents, attachments, files };
}

function sourceOf(data: ReturnType<typeof library>): ExportSource & { contentCalls: string[][] } {
    const contentCalls: string[][] = [];
    return {
        contentCalls,
        pull: () => Promise.resolve({ folders: data.folders, notes: data.notes, attachments: data.attachments }),
        contents: (ids) => {
            contentCalls.push(ids);
            return Promise.resolve(ids.flatMap((id) => data.contents.get(id) ?? []));
        },
        file: (id) => Promise.resolve(data.files.get(id) ?? null),
    };
}

const ID_IN_TEXT = /sn-attachment:([0-9a-f-]{36})/g;

const options = (fields: Partial<ExportOptions> = {}): ExportOptions => ({
    instanceId: 'instance-1',
    now: new Date(Date.UTC(2026, 10, 27, 8, 0)),
    untitled: '无标题',
    trashName: '回收站',
    includeAttachments: true,
    attachmentIds: (_format, doc, markdown) => [
        ...new Set([
            ...[...JSON.stringify(doc ?? '').matchAll(/"attachmentId":"([^"]+)"/g)].map((m) => m[1]!),
            ...[...markdown.matchAll(ID_IN_TEXT)].map((m) => m[1]!),
        ]),
    ],
    ...fields,
});

describe('导出包', () => {
    it('布局：清单、文件夹、附件的元数据、每篇笔记一个 JSON、按文件夹组织的 Markdown、附件的文件', async () => {
        const { blob, report } = await buildExport(sourceOf(library()), options());
        const reader = await ZipReader.open(blob);
        const paths = reader.entries.map((entry) => entry.path).sort();
        expect(paths).toEqual(
            [
                'manifest.json',
                'folders.json',
                'attachments.json',
                ...[10, 11, 12, 13, 14].map((n) => `notes/${uuid(n)}.json`),
                'markdown/在最外层.md',
                'markdown/工作/周报/周报_一.md',
                'markdown/工作/无标题.md',
                'markdown/回收站/在回收站里.md',
                'markdown/回收站/文件夹在回收站里.md',
                `attachments/${IMAGE}/图 257.png`,
                `attachments/${VIDEO}/片.mp4`,
            ].sort(),
        );
        expect(report).toMatchObject({ folders: 3, notes: 5, attachments: 3, missingAttachments: ['没人用.png'] });
        expect(report.bytes).toBe(blob.size);

        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as ExportManifest;
        expect(manifest).toEqual({
            kind: 'securenote-export',
            format: 1,
            source: 'app',
            instance_id: 'instance-1',
            exported_at: Date.UTC(2026, 10, 27, 8, 0),
            counts: { folders: 3, notes: 5, attachments: 3 },
            attachments_included: true,
            vault: 'none',
        });
    });

    it('笔记的 JSON：富文本的正文是对象，带着引用的附件；同步序号这类内部字段不导出', async () => {
        const { blob } = await buildExport(sourceOf(library()), options());
        const reader = await ZipReader.open(blob);
        const rich = JSON.parse(await reader.text(reader.find(`notes/${uuid(10)}.json`)!)) as ExportedNote;
        expect(rich).toEqual({
            type: 'note',
            id: uuid(10),
            scope: 'normal',
            folder_id: null,
            title: '在最外层',
            excerpt: '摘要 10',
            format: 'rich',
            pinned: false,
            schema_version: 1,
            created_at: 3010,
            updated_at: 4010,
            deleted_at: null,
            attachment_ids: [IMAGE],
            doc: richDoc,
            markdown: `带图的笔记\n\n![图](sn-attachment:${IMAGE})`,
        });
        const markdownNote = JSON.parse(await reader.text(reader.find(`notes/${uuid(11)}.json`)!)) as ExportedNote;
        expect(markdownNote).toMatchObject({ doc: null, pinned: true, attachment_ids: [IMAGE, VIDEO] });
        const folders = JSON.parse(await reader.text(reader.find('folders.json')!)) as Record<string, unknown>[];
        expect(folders[0]).not.toHaveProperty('change_seq');
        expect(folders.map((item) => item.name)).toEqual(['工作', '周报', '文件夹 3']);
    });

    it('Markdown 文件里的附件地址改成了指向包内文件的相对路径；JSON 里的保持原样', async () => {
        const { blob } = await buildExport(sourceOf(library()), options());
        const reader = await ZipReader.open(blob);
        expect(await reader.text(reader.find('markdown/在最外层.md')!)).toBe(
            `带图的笔记\n\n![图](../attachments/${IMAGE}/${encodeURIComponent('图 257.png')})`,
        );
        expect(await reader.text(reader.find('markdown/工作/周报/周报_一.md')!)).toBe(
            `# 周报\n\n![](../../../attachments/${IMAGE}/${encodeURIComponent('图 257.png')})\n\n![片](../../../attachments/${VIDEO}/${encodeURIComponent('片.mp4')})`,
        );
        expect(
            new Uint8Array(await (await reader.blob(reader.find(`attachments/${IMAGE}/图 257.png`)!)).arrayBuffer()),
        ).toEqual(Uint8Array.from([1, 2, 3, 4]));
    });

    it('不带附件时：没有附件的文件，Markdown 里的地址不改', async () => {
        const { blob, report } = await buildExport(sourceOf(library()), options({ includeAttachments: false }));
        const reader = await ZipReader.open(blob);
        expect(reader.entries.some((entry) => entry.path.startsWith('attachments/'))).toBe(false);
        expect(await reader.text(reader.find('markdown/在最外层.md')!)).toContain(`sn-attachment:${IMAGE}`);
        expect(report.missingAttachments).toEqual([]);
        const manifest = JSON.parse(await reader.text(reader.find('manifest.json')!)) as ExportManifest;
        expect(manifest.attachments_included).toBe(false);
    });

    it('正文分批取，一批最多 50 篇；重名的笔记不互相覆盖', async () => {
        const data = library();
        data.notes = Array.from({ length: 120 }, (_, i) => note(1000 + i, { title: '同名' }));
        data.contents = new Map(
            data.notes.map((item) => [
                item.id,
                {
                    id: item.id,
                    format: 'markdown',
                    schema_version: 0,
                    content_version: 1,
                    doc: null,
                    markdown: item.id,
                },
            ]),
        );
        const source = sourceOf(data);
        const { blob } = await buildExport(source, options());
        expect(source.contentCalls.map((ids) => ids.length)).toEqual([50, 50, 20]);
        const reader = await ZipReader.open(blob);
        const files = reader.entries.filter((entry) => entry.path.startsWith('markdown/')).map((entry) => entry.path);
        expect(new Set(files).size).toBe(120);
        expect(files).toContain('markdown/同名.md');
        expect(files).toContain('markdown/同名（120）.md');
    });

    it('拉取之后被彻底删除的笔记不导出', async () => {
        const data = library();
        data.contents.delete(uuid(14));
        const { blob, report } = await buildExport(sourceOf(data), options());
        expect(report.notes).toBe(4);
        expect((await ZipReader.open(blob)).find(`notes/${uuid(14)}.json`)).toBeUndefined();
    });

    it('私密笔记本的部分由传入的函数写进同一个包', async () => {
        const { blob } = await buildExport(
            sourceOf(library()),
            options({
                vault: { mode: 'encrypted', write: (zip) => Promise.resolve(zip.add('vault/vault.json', '{}')) },
            }),
        );
        const reader = await ZipReader.open(blob);
        expect(reader.find('vault/vault.json')).toBeDefined();
        expect((JSON.parse(await reader.text(reader.find('manifest.json')!)) as ExportManifest).vault).toBe(
            'encrypted',
        );
    });

    it('改写附件地址：不认识的 id 不动', () => {
        const files = new Map([[IMAGE, `attachments/${IMAGE}/a b.png`]]);
        expect(rewriteAttachmentUrls(`![](sn-attachment:${IMAGE}) [x](sn-attachment:${ORPHAN})`, 0, files)).toBe(
            `![](../attachments/${IMAGE}/a%20b.png) [x](sn-attachment:${ORPHAN})`,
        );
    });
});

/** 一个记录推送的假服务端，和一个假的上传。 */
function target(overrides: Partial<ImportDeps> = {}) {
    const pushed: Mutation[] = [];
    const uploaded: { name: string; type: string; bytes: number[] }[] = [];
    let counter = 0x9000;
    const deps: ImportDeps = {
        push: (mutation) => {
            pushed.push(mutation);
            return Promise.resolve<MutationResult>({
                mutation_id: mutation.mutation_id,
                status: 'ok',
                change_seq: pushed.length,
                content_version: 1,
                has_more: false,
            });
        },
        upload: async (file) => {
            uploaded.push({ name: file.name, type: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] });
            return { id: uuid(0x7000 + uploaded.length) };
        },
        newId: () => uuid(counter++),
        newMutationId: () => `mutation-${counter++}`,
        describeError: (error) =>
            error instanceof ApiError ? error.code : error instanceof Error ? error.message : '?',
        schemaVersion: 1,
        text: { untitledFolder: '未命名', newerSchema: '版本太新' },
        ...overrides,
    };
    return { deps, pushed, uploaded };
}

const exported = async (fields: Partial<ExportOptions> = {}) =>
    ZipReader.open((await buildExport(sourceOf(library()), options(fields))).blob);

describe('导入一个导出包', () => {
    it('文件夹、笔记、附件都用新的 id 建出来，结构、内容、时间保持原样；回收站里的不导入', async () => {
        const { deps, pushed, uploaded } = target();
        const report = await importPackage(await exported(), deps);
        expect(report).toEqual({
            folders: 2,
            notes: 3,
            attachments: 2,
            // 一个文件夹、一篇自己在回收站里的笔记、一篇文件夹在回收站里的笔记
            skippedTrashed: 3,
            skippedAttachments: [],
            failed: [],
            vault: 'none',
        });

        const folders = pushed.filter((m) => m.type === 'folder.put');
        expect(folders.map((m) => [m.name, m.sort_key, m.created_at, m.updated_at])).toEqual([
            ['工作', 'a1', 1001, 2001],
            ['周报', 'a2', 1002, 2002],
        ]);
        expect(folders[0]!.parent_id).toBeNull();
        expect(folders[1]!.parent_id).toBe(folders[0]!.id);
        // 没有沿用导出时的 id
        const oldIds = new Set([1, 2, 3, 10, 11, 12, 13, 14].map(uuid));
        expect(pushed.every((m) => !oldIds.has(m.id))).toBe(true);

        expect(uploaded.map((file) => [file.name, file.type, file.bytes])).toEqual([
            ['图 257.png', 'image/png', [1, 2, 3, 4]],
            ['片.mp4', 'video/mp4', [9, 9]],
        ]);
        const newImage = uuid(0x7001);
        const newVideo = uuid(0x7002);

        const notes = pushed.filter((m) => m.type === 'note.create');
        const rich = notes.find((m) => m.title === '在最外层')!;
        expect(rich).toMatchObject({
            folder_id: null,
            format: 'rich',
            schema_version: 1,
            pinned: false,
            excerpt: '摘要 10',
            created_at: 3010,
            updated_at: 4010,
            attachment_ids: [newImage],
            markdown: `带图的笔记\n\n![图](sn-attachment:${newImage})`,
        });
        expect(JSON.parse(rich.doc!)).toEqual({
            ...richDoc,
            content: [richDoc.content[0], { type: 'image', attrs: { attachmentId: newImage, alt: '图' } }],
        });
        const weekly = notes.find((m) => m.title === '周报/一')!;
        expect(weekly).toMatchObject({
            folder_id: folders[1]!.id,
            pinned: true,
            doc: null,
            schema_version: 0,
            attachment_ids: [newImage, newVideo],
        });
        expect(weekly.markdown).toContain(`sn-attachment:${newVideo}#video`);
        expect(notes.find((m) => m.title === '')!.folder_id).toBe(folders[0]!.id);
    });

    it('实例没有启用附件：笔记照常导入，附件被跳过并列出来', async () => {
        const { deps, pushed } = target({ upload: null });
        const report = await importPackage(await exported(), deps);
        expect(report.notes).toBe(3);
        expect(report.attachments).toBe(0);
        expect(report.skippedAttachments.sort()).toEqual(['图 257.png', '片.mp4'].sort());
        const rich = pushed.find((m) => m.title === '在最外层')!;
        // 正文里的引用留着（显示成占位），但不声明引用关系
        expect(rich.attachment_ids).toEqual([]);
        expect(rich.markdown).toContain(`sn-attachment:${IMAGE}`);
    });

    it('导出时没带附件的包：同样跳过并列出来', async () => {
        const { deps } = target();
        const report = await importPackage(await exported({ includeAttachments: false }), deps);
        expect(report.skippedAttachments.length).toBe(2);
        expect(report.notes).toBe(3);
    });

    it('某一条被服务端拒绝：记进失败的清单，其余继续', async () => {
        const { deps, pushed } = target();
        const push = deps.push;
        deps.push = (mutation) =>
            mutation.type === 'note.create' && mutation.title === '周报/一'
                ? Promise.resolve<MutationResult>({
                      mutation_id: mutation.mutation_id,
                      status: 'rejected',
                      change_seq: null,
                      content_version: null,
                      error: { code: 'database_full', message: 'x' },
                      has_more: false,
                  })
                : push(mutation);
        const report = await importPackage(await exported(), deps);
        expect(report.notes).toBe(2);
        expect(report.failed).toEqual([{ title: '周报/一', reason: 'database_full' }]);
        expect(pushed.filter((m) => m.type === 'note.create').length).toBe(2);
    });

    it('比当前编辑器新的富文本笔记不导入', async () => {
        const { deps } = target({ schemaVersion: 0 });
        const report = await importPackage(await exported(), deps);
        expect(report.failed).toEqual([{ title: '在最外层', reason: '版本太新' }]);
    });

    it('报告里说明包里有没有私密笔记本', async () => {
        const reader = await exported({ vault: { mode: 'plain', write: () => Promise.resolve() } });
        expect((await importPackage(reader, target().deps)).vault).toBe('plain');
    });

    it('定期备份打成的 ZIP 里有私密笔记：不导入，报告里说明', async () => {
        const zipOf = (files: Record<string, unknown>) => {
            const zip = new ZipWriter();
            const manifest = { kind: 'securenote-export', format: 1, source: 'backup' };
            for (const [path, value] of Object.entries({ 'manifest.json': manifest, ...files })) {
                zip.add(path, JSON.stringify(value));
            }
            return ZipReader.open(zip.finish());
        };
        const { deps, pushed } = target();
        const report = await importPackage(await zipOf({ 'vault/notes/v1.json': { id: 'v1' } }), deps);
        expect(report.vault).toBe('backup');
        expect(pushed).toEqual([]);
        expect((await importPackage(await zipOf({}), deps)).vault).toBe('none');
    });

    it('不是导出包、或者是更新的格式：明确地拒绝，什么都不写', async () => {
        const zipOf = async (files: Record<string, string>) => {
            const zip = new ZipWriter();
            for (const [path, content] of Object.entries(files)) zip.add(path, content);
            return ZipReader.open(zip.finish());
        };
        const { deps, pushed } = target();
        await expect(importPackage(await zipOf({ 'a.md': '# x' }), deps)).rejects.toMatchObject({
            reason: 'not_export',
        });
        await expect(readManifest(await zipOf({ 'manifest.json': '不是 JSON' }))).rejects.toBeInstanceOf(
            ImportFormatError,
        );
        await expect(readManifest(await zipOf({ 'manifest.json': '{"kind":"other"}' }))).rejects.toMatchObject({
            reason: 'not_export',
        });
        await expect(
            readManifest(await zipOf({ 'manifest.json': '{"kind":"securenote-export","format":2}' })),
        ).rejects.toMatchObject({ reason: 'newer_format' });
        expect(pushed).toEqual([]);
    });
});

describe('导入 Markdown 文件', () => {
    const file = (path: string, content: string, size = new TextEncoder().encode(content).length): MarkdownFile => ({
        path,
        size,
        text: () => Promise.resolve(content),
    });

    const markdownDeps = (base = target()) => ({
        ...base,
        deps: { ...base.deps, excerpt: (markdown: string) => markdown.slice(0, 5), maxBytes: 100, tooLarge: '太大' },
    });

    it('每个文件一篇 Markdown 笔记，源码原样保留，标题取文件名；目录变成文件夹', async () => {
        const { deps, pushed } = markdownDeps();
        const report = await importMarkdownFiles(
            [
                file('笔记/工作/周报.md', '# 周报\n\n  保留缩进  \n'),
                file('笔记/工作/计划.markdown', '计划'),
                file('笔记/随手记.txt', '随手'),
                file('笔记/图片.png', '不是文字'),
                file('单独的.md', '单独'),
            ],
            deps,
        );
        expect(report).toMatchObject({ folders: 2, notes: 4, failed: [] });

        const folders = pushed.filter((m) => m.type === 'folder.put');
        expect(folders.map((m) => m.name)).toEqual(['笔记', '工作']);
        expect(folders[1]!.parent_id).toBe(folders[0]!.id);

        const notes = pushed.filter((m) => m.type === 'note.create');
        expect(notes.map((m) => [m.title, m.folder_id])).toEqual([
            ['单独的', null],
            ['周报', folders[1]!.id],
            ['计划', folders[1]!.id],
            ['随手记', folders[0]!.id],
        ]);
        expect(notes[1]).toMatchObject({
            format: 'markdown',
            doc: null,
            schema_version: 0,
            markdown: '# 周报\n\n  保留缩进  \n',
            excerpt: '# 周报\n',
            attachment_ids: [],
        });
    });

    it('同级的文件夹按出现的顺序排', async () => {
        const { deps, pushed } = markdownDeps();
        await importMarkdownFiles([file('b/x.md', '1'), file('a/y.md', '2'), file('c/z.md', '3')], deps);
        const keys = pushed.filter((m) => m.type === 'folder.put').map((m) => [m.name, m.sort_key]);
        expect(keys.map((k) => k[0])).toEqual(['a', 'b', 'c']);
        expect([...keys].sort((x, y) => (x[1]! < y[1]! ? -1 : 1)).map((k) => k[0])).toEqual(['a', 'b', 'c']);
    });

    it('太大的文件不导入，说明原因；别的照常', async () => {
        const { deps } = markdownDeps();
        const report = await importMarkdownFiles([file('大.md', 'x'.repeat(101)), file('小.md', '好')], deps);
        expect(report.notes).toBe(1);
        expect(report.failed).toEqual([{ title: '大.md', reason: '太大' }]);
    });

    it('哪些文件算 Markdown', () => {
        expect(['a.md', 'a.MD', 'a.markdown', 'a.txt'].every(isMarkdownFile)).toBe(true);
        expect(['a.png', 'a.md.bak', 'md', 'a.docx'].some(isMarkdownFile)).toBe(false);
    });
});
