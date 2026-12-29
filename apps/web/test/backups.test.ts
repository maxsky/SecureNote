// 备份在浏览器这一侧的逻辑：读取备份、从备份恢复、打包下载。
import type { Note } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import {
    aliveFolders,
    type BackupIndex,
    loadBackupIndex,
    parseManifest,
} from '../app/features/backups/core/backup-format';
import { buildBackupZip, safeName } from '../app/features/backups/core/export-zip';
import { type RestoreDeps, restoreFromBackup } from '../app/features/backups/core/restore';
import { formatBackupTime, otpRestoreMessage } from '../app/features/backups/core/useBackupsSection';
import { ApiError } from '../app/features/shell/core/api';
import { crc32, ZipWriter } from '../app/utils/helper/zip';

// ---------------------------------------------------------------- 一份示例备份

const folder = (id: string, parent: string | null, name: string, deleted: number | null = null) => ({
    type: 'folder',
    id,
    scope: 'normal',
    parent_id: parent,
    name,
    sort_key: 'a',
    created_at: 1,
    updated_at: 1,
    deleted_at: deleted,
});

const note = (id: string, fields: Record<string, unknown> = {}) => ({
    type: 'note',
    id,
    scope: 'normal',
    folder_id: null,
    title: `笔记 ${id}`,
    excerpt: '摘要',
    format: 'markdown',
    pinned: 0,
    schema_version: 0,
    content_version: 3,
    created_at: 1,
    updated_at: 100,
    deleted_at: null,
    content: { doc: null, markdown: `# ${id}`, content_enc: null },
    ...fields,
});

const attachment = (id: string, name: string) => ({
    type: 'attachment',
    id,
    scope: 'normal',
    kind: 'image',
    size: 1000,
    name,
    mime: 'image/png',
    width: 1,
    height: 1,
    duration_ms: null,
    sha256: null,
    created_at: 5,
});

const lines = (...records: unknown[]): string => records.map((record) => JSON.stringify(record)).join('\n') + '\n';

const FILES: Record<string, string> = {
    'manifest.json': JSON.stringify({
        kind: 'securenote-backup',
        format: 1,
        backup_id: 'b1',
        instance_id: 'i1',
        started_at: 1000,
        completed_at: 2000,
        chunks: ['00000.ndjson', '00001.ndjson'],
        counts: { folders: 4, notes: 5, attachments: 2, references: 3 },
    }),
    '00000.ndjson': lines(
        folder('f-child', 'f-top', '子文件夹'),
        folder('f-top', null, '工作'),
        folder('f-dead', null, '删掉的', 50),
        folder('f-under-dead', 'f-dead', '删掉的下面'),
        note('n1', { folder_id: 'f-child', title: '周报' }),
        note('n2', { title: '周报', pinned: 1 }),
    ),
    '00001.ndjson': lines(
        note('n3', {
            format: 'rich',
            schema_version: 1,
            content: { doc: '{"type":"doc","content":[]}', markdown: '富文本', content_enc: null },
        }),
        note('n4', { deleted_at: 60, title: '回收站里的' }),
        note('v1', { scope: 'vault', title: null, content: { doc: null, markdown: null, content_enc: 'ciphertext' } }),
        attachment('a1', '图一.png'),
        attachment('a2', '图二.png'),
        { type: 'reference', note_id: 'n1', attachment_id: 'a1' },
        { type: 'reference', note_id: 'n1', attachment_id: 'a2' },
        { type: 'reference', note_id: 'n3', attachment_id: 'a1' },
    ),
};

const read = vi.fn(async (name: string) => {
    const text = FILES[name];
    if (text === undefined) throw new Error(`没有 ${name}`);
    return text;
});

const loadIndex = (): Promise<BackupIndex> => loadBackupIndex(read);

// ---------------------------------------------------------------- ZIP

/** 读回一个只存储、不压缩的 ZIP：从末尾的目录找到每个文件。 */
async function unzip(blob: Blob): Promise<Map<string, string>> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const decoder = new TextDecoder();
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const files = new Map<string, string>();
    for (let n = 0; n < count; n++) {
        expect(view.getUint32(at, true)).toBe(0x02014b50);
        const crc = view.getUint32(at + 16, true);
        const size = view.getUint32(at + 20, true);
        const nameLength = view.getUint16(at + 28, true);
        const offset = view.getUint32(at + 42, true);
        const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
        expect(view.getUint32(offset, true)).toBe(0x04034b50);
        const dataStart = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
        const data = bytes.subarray(dataStart, dataStart + size);
        expect(crc32(data), name).toBe(crc);
        files.set(name, decoder.decode(data));
        at += 46 + nameLength;
    }
    return files;
}

describe('ZIP 写入器', () => {
    it('CRC32 与标准值一致', () => {
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
        expect(crc32(new Uint8Array(0))).toBe(0);
    });

    it('写进去的文件能原样读出来，中文路径也可以', async () => {
        const zip = new ZipWriter(new Date(2026, 10, 26, 12, 0, 0));
        zip.add('manifest.json', '{"a":1}');
        zip.add('markdown/工作/周报.md', '# 周报\n\n内容');
        zip.add('空.txt', '');
        const files = await unzip(zip.finish());
        expect([...files.keys()]).toEqual(['manifest.json', 'markdown/工作/周报.md', '空.txt']);
        expect(files.get('markdown/工作/周报.md')).toBe('# 周报\n\n内容');
        expect(files.get('空.txt')).toBe('');
    });
});

// ---------------------------------------------------------------- 读取备份

describe('读取备份', () => {
    it('清单不对、或者是更新的版本生成的：拒绝', () => {
        expect(() => parseManifest('{"kind":"other","chunks":[]}')).toThrow('Not a SecureNote backup');
        expect(() => parseManifest('{"kind":"securenote-backup","format":4,"chunks":[]}')).toThrow('newer version');
        expect(parseManifest('{"kind":"securenote-backup","format":2,"chunks":[]}').format).toBe(2);
        expect(parseManifest('{"kind":"securenote-backup","format":3,"chunks":[]}').format).toBe(3);
    });

    it('格式 3：最后几段是验证码器的条目，读目录时跳过，打包下载也不带', async () => {
        const files: Record<string, string> = {
            ...FILES,
            'manifest.json': JSON.stringify({
                ...(JSON.parse(FILES['manifest.json']!) as object),
                format: 3,
                chunks: ['00000.ndjson', '00001.ndjson', '00002.ndjson'],
                counts: { folders: 4, notes: 5, attachments: 2, references: 3, otp_items: 2 },
                otp: { otp_id: 'o1', items: 2 },
            }),
            '00002.ndjson': lines(
                { type: 'otp_item', id: 'i1', version: 1, data: 'U04BCA' },
                { type: 'otp_item', id: 'i2', version: 3, data: 'U04BCA' },
            ),
        };
        const fromFiles = async (name: string) => files[name]!;
        const index = await loadBackupIndex(fromFiles);
        expect(index.manifest.otp).toEqual({ otp_id: 'o1', items: 2 });
        expect(index.notes).toHaveLength(5);
        const zip = await unzip(await buildBackupZip(index, fromFiles, { untitled: '无标题', trashName: '回收站' }));
        expect(JSON.parse(zip.get('manifest.json')!).counts).toEqual({
            folders: 4,
            notes: 5,
            attachments: 2,
            references: 3,
        });
        expect([...zip.values()].some((text) => text.includes('otp_item'))).toBe(false);
    });

    it('读出目录：笔记不带正文、记着在哪个分段，引用关系按笔记归好', async () => {
        const progress: number[] = [];
        const index = await loadBackupIndex(read, (done) => progress.push(done));
        expect(index.notes.map((item) => [item.id, item.chunk])).toEqual([
            ['n1', '00000.ndjson'],
            ['n2', '00000.ndjson'],
            ['n3', '00001.ndjson'],
            ['n4', '00001.ndjson'],
            ['v1', '00001.ndjson'],
        ]);
        expect(index.notes.every((item) => !('content' in item))).toBe(true);
        expect(index.references.get('n1')).toEqual(['a1', 'a2']);
        expect([...index.attachments.keys()]).toEqual(['a1', 'a2']);
        expect(progress).toEqual([1, 2]);
    });

    it('活着的文件夹：自己和上级都不在回收站里，上级排在前面', async () => {
        expect(aliveFolders(await loadIndex()).map((item) => item.id)).toEqual(['f-top', 'f-child']);
    });
});

// ---------------------------------------------------------------- 恢复

function restoreSetup(current: Record<string, Pick<Note, 'content_version' | 'deleted_at'>> = {}) {
    const calls: string[] = [];
    let counter = 0;
    const deps: RestoreDeps = {
        normal: {
            notes: {
                create: vi.fn(async (body) => {
                    calls.push(`create ${body.id} "${body.title}" → ${body.folder_id}`);
                    return { note: {} as Note, adjusted: false };
                }),
                saveContent: vi.fn(async (id, body) => {
                    calls.push(`save ${id} @${body.base_content_version}`);
                    return { content_version: body.base_content_version + 1, change_seq: 1 };
                }),
                patch: vi.fn(async (id, body) => {
                    calls.push(`patch ${id} "${body.title}" → ${body.folder_id}`);
                    return { note: {} as Note, adjusted: false };
                }),
                restore: vi.fn(async (type, id) => {
                    calls.push(`untrash ${type} ${id}`);
                    return { adjusted: false };
                }),
            },
            folders: {
                put: vi.fn(async (id, body) => {
                    calls.push(`folder ${id} "${body.name}" → ${body.parent_id}`);
                    return { folder: {} as never, adjusted: false };
                }),
            },
            currentNote: (id) => current[id],
            folderAlive: (id) => id === 'f-child',
        },
        vault: null,
        attachments: {
            restore: vi.fn(async (id: string) => {
                calls.push(`attachment ${id}`);
                return {} as never;
            }),
        },
        newId: () => `new-${++counter}`,
        newMutationId: () => 'm',
        copySuffix: '（从备份恢复）',
        describeError: (error) => (error instanceof Error ? error.message : String(error)),
    };
    return { deps, calls };
}

const gone = () => new ApiError('gone', 410, '');

describe('从备份恢复', () => {
    it('恢复为副本：一律新建，标题带后缀，不动现有的', async () => {
        const t = restoreSetup({ n2: { content_version: 9, deleted_at: null } });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n2'], mode: 'copy' },
            t.deps,
        );
        expect(t.calls).toEqual(['create new-1 "周报（从备份恢复）" → null']);
        expect(report).toMatchObject({ copies: 1, restored: 0, failed: [] });
    });

    it('覆盖：笔记还在就以它现在的版本为基准写回去，标题和位置也改回来', async () => {
        const t = restoreSetup({ n1: { content_version: 9, deleted_at: null } });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n1'], mode: 'overwrite' },
            t.deps,
        );
        expect(t.calls).toEqual(['attachment a1', 'attachment a2', 'save n1 @9', 'patch n1 "周报" → f-child']);
        expect(t.deps.normal.notes.saveContent).toHaveBeenCalledWith(
            'n1',
            expect.objectContaining({ markdown: '# n1', attachment_ids: ['a1', 'a2'], format: 'markdown' }),
        );
        expect(report).toMatchObject({ restored: 1, copies: 0 });
    });

    it('覆盖：笔记现在在回收站里，写回去之后把它拿出来', async () => {
        const t = restoreSetup({ n2: { content_version: 4, deleted_at: 123 } });
        await restoreFromBackup({ index: await loadIndex(), read, noteIds: ['n2'], mode: 'overwrite' }, t.deps);
        expect(t.calls).toEqual(['save n2 @4', 'untrash note n2', 'patch n2 "周报" → null']);
    });

    it('覆盖：本机记的版本落后了，以服务端的最新版本为基准再来一次', async () => {
        const t = restoreSetup({ n2: { content_version: 4, deleted_at: null } });
        let first = true;
        t.deps.normal.notes.saveContent = vi.fn(async (id, body) => {
            t.calls.push(`save ${id} @${body.base_content_version}`);
            if (first) {
                first = false;
                throw new ApiError('conflict', 409, '', { note: { content_version: 7 } });
            }
            return { content_version: 8, change_seq: 1 };
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n2'], mode: 'overwrite' },
            t.deps,
        );
        expect(t.calls.slice(0, 2)).toEqual(['save n2 @4', 'save n2 @7']);
        expect(report.restored).toBe(1);
    });

    it('覆盖：笔记已经不在了，按原来的 id 放回来；原来的文件夹没了就放在根下', async () => {
        const t = restoreSetup();
        t.deps.normal.folderAlive = () => false;
        await restoreFromBackup({ index: await loadIndex(), read, noteIds: ['n1'], mode: 'overwrite' }, t.deps);
        expect(t.calls.at(-1)).toBe('create n1 "周报" → null');
    });

    it('覆盖：原来的 id 被彻底删除过、不能再用，换一个新的', async () => {
        const t = restoreSetup();
        t.deps.normal.notes.create = vi.fn(async (body) => {
            t.calls.push(`create ${body.id}`);
            if (body.id === 'n2') throw gone();
            return { note: {} as Note, adjusted: false };
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n2'], mode: 'overwrite' },
            t.deps,
        );
        expect(t.calls).toEqual(['create n2', 'create new-1']);
        expect(report).toMatchObject({ restored: 0, copies: 1 });
    });

    it('附件：每个只放回一次；文件已经不在的不再引用，并在结果里列出', async () => {
        const t = restoreSetup();
        t.deps.attachments.restore = vi.fn(async (id: string) => {
            t.calls.push(`attachment ${id}`);
            if (id === 'a2') throw new ApiError('not_found', 404, '');
            return {} as never;
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n1', 'n3'], mode: 'copy' },
            t.deps,
        );
        expect(t.calls.filter((call) => call.startsWith('attachment'))).toEqual(['attachment a1', 'attachment a2']);
        const created = vi.mocked(t.deps.normal.notes.create).mock.calls.map(([body]) => body.attachment_ids);
        expect(created).toEqual([['a1'], ['a1']]);
        expect(report.missingAttachments).toEqual(['图二.png']);
    });

    it('整体恢复：先建文件夹（上级在前），再写笔记；回收站里的跳过，私密笔记本没有解开时私密的也跳过', async () => {
        const t = restoreSetup({ n2: { content_version: 2, deleted_at: null } });
        const progress: [number, number][] = [];
        const report = await restoreFromBackup(
            {
                index: await loadIndex(),
                read,
                noteIds: 'all',
                mode: 'overwrite',
                onProgress: (done, total) => progress.push([done, total]),
            },
            t.deps,
        );
        expect(t.calls.slice(0, 2)).toEqual(['folder f-top "工作" → null', 'folder f-child "子文件夹" → f-top']);
        expect(t.calls).toContain('create n1 "周报" → f-child');
        expect(t.calls).toContain('save n2 @2');
        expect(t.calls).toContain('create n3 "笔记 n3" → null');
        expect(t.calls.some((call) => call.includes('n4') || call.includes('v1'))).toBe(false);
        expect(report).toMatchObject({ folders: 2, restored: 3, skippedTrashed: 1, skippedVault: 1, failed: [] });
        expect(progress.at(-1)).toEqual([3, 3]);
    });

    it('整体恢复：文件夹原来的 id 不能再用时换新的，里面的笔记和子文件夹跟着新的 id', async () => {
        const t = restoreSetup();
        t.deps.normal.folders.put = vi.fn(async (id, body) => {
            t.calls.push(`folder ${id} → ${body.parent_id}`);
            if (id === 'f-top') throw gone();
            return { folder: {} as never, adjusted: false };
        });
        await restoreFromBackup({ index: await loadIndex(), read, noteIds: 'all', mode: 'overwrite' }, t.deps);
        expect(t.calls.slice(0, 3)).toEqual(['folder f-top → null', 'folder new-1 → null', 'folder f-child → new-1']);
    });

    it('某一篇失败不影响别的，失败的原因列在结果里', async () => {
        const t = restoreSetup();
        t.deps.normal.notes.create = vi.fn(async (body) => {
            if (body.id === 'new-1') throw new Error('写保护中');
            return { note: {} as Note, adjusted: false };
        });
        const report = await restoreFromBackup(
            { index: await loadIndex(), read, noteIds: ['n2', 'n3'], mode: 'copy' },
            t.deps,
        );
        expect(report.copies).toBe(1);
        expect(report.failed).toEqual([{ title: '周报', reason: '写保护中' }]);
    });
});

// ---------------------------------------------------------------- 打包下载

describe('打包下载', () => {
    it('文件名里不能用的字符换掉，空的给默认名', () => {
        expect(safeName('a/b:c*?"<>|', 'x')).toBe('a_b_c______');
        expect(safeName('  ..  ', '无标题')).toBe('无标题');
        expect(safeName('很长'.repeat(100), 'x')).toHaveLength(80);
    });

    it('清单、文件夹、每篇笔记的 JSON，以及按文件夹组织的 Markdown；重名的加序号', async () => {
        const blob = await buildBackupZip(await loadIndex(), read, {
            untitled: '无标题',
            trashName: '回收站',
            now: new Date(2026, 0, 1),
        });
        const files = await unzip(blob);
        expect([...files.keys()].sort()).toEqual(
            [
                'manifest.json',
                'folders.json',
                'attachments.json',
                'notes/n1.json',
                'notes/n2.json',
                'notes/n3.json',
                'notes/n4.json',
                'markdown/工作/子文件夹/周报.md',
                'markdown/周报.md',
                'markdown/笔记 n3.md',
                'markdown/回收站/回收站里的.md',
                'vault/notes/v1.json',
            ].sort(),
        );
        expect(JSON.parse(files.get('manifest.json')!)).toMatchObject({
            kind: 'securenote-export',
            format: 1,
            source: 'backup',
            attachments_included: false,
        });
        const rich = JSON.parse(files.get('notes/n3.json')!) as Record<string, unknown>;
        // 富文本笔记的正文是解析过的 JSON，不是字符串
        expect(rich.doc).toEqual({ type: 'doc', content: [] });
        expect(rich.attachment_ids).toEqual(['a1']);
        expect(rich.pinned).toBe(false);
        expect(files.get('markdown/工作/子文件夹/周报.md')).toBe('# n1');
        // 私密条目原样放进去，仍然是密文
        expect(JSON.parse(files.get('vault/notes/v1.json')!).content.content_enc).toBe('ciphertext');
    });

    it('同一个目录下重名的笔记不互相覆盖', async () => {
        const files: Record<string, string> = {
            'manifest.json': FILES['manifest.json']!.replace('"00001.ndjson"', '"00000.ndjson"').replace(
                '["00000.ndjson","00000.ndjson"]',
                '["00000.ndjson"]',
            ),
            '00000.ndjson': lines(
                note('x1', { title: '同名' }),
                note('x2', { title: '同名' }),
                note('x3', { title: '同名' }),
            ),
        };
        const blob = await buildBackupZip(
            await loadBackupIndex(async (name) => files[name]!),
            async (name) => files[name]!,
            {
                untitled: '无标题',
                trashName: '回收站',
            },
        );
        const names = [...(await unzip(blob)).keys()].filter((name) => name.startsWith('markdown/'));
        expect(names).toEqual(['markdown/同名.md', 'markdown/同名（2）.md', 'markdown/同名（3）.md']);
    });
});

describe('恢复验证码器的确认框', () => {
    const startedAt = Date.UTC(2026, 11, 10, 8, 0);
    const rekeyedAt = Date.UTC(2026, 11, 1, 10, 30);

    it('写明是哪一份备份，提醒写回的是备份时的密钥', () => {
        const lines = otpRestoreMessage(startedAt, null).split('\n');
        expect(lines).toEqual([
            `把 ${formatBackupTime(startedAt)} 备份里的验证码器放回实例。正在使用的要先在 App 里停用或重置。`,
            '备份之后换过恢复密钥的话，写回的是换之前的密钥，要用当时的恢复密钥解锁。',
        ]);
    });

    it('备份时换过恢复密钥：多一句换的时间', () => {
        const lines = otpRestoreMessage(startedAt, rekeyedAt).split('\n');
        expect(lines).toHaveLength(3);
        expect(lines[1]).toBe(`备份时的恢复密钥是 ${formatBackupTime(rekeyedAt)} 换的。`);
    });

    it('旧的清单没有 rekeyed_at：和没换过一样', () => {
        expect(otpRestoreMessage(startedAt, undefined)).toBe(otpRestoreMessage(startedAt, null));
    });
});
