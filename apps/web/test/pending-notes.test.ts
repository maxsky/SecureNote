// 新建、还没在服务端建好的笔记（pending-notes.ts，2026-12-12 定的）：有了输入才建；断网时普通区留在本机、
// 列表里显示，连上以后补传；私密笔记本不留。
import type { Note, NoteCreateRequest } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import type { DraftTable } from '../app/features/notes/core/drafts';
import type { Draft, DraftStore } from '../app/features/notes/core/note-session';
import { PendingNotes, type UnsentRecord } from '../app/features/notes/core/pending-notes';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';

function memoryTable<T>(): DraftTable<T> & { rows: Map<string, T> } {
    const rows = new Map<string, T>();
    return {
        rows,
        get: async (id) => rows.get(id) ?? null,
        set: async (id, value) => void rows.set(id, structuredClone(value)),
        remove: async (id) => void rows.delete(id),
        count: async () => rows.size,
        keys: async () => [...rows.keys()],
        entries: async () => [...rows.entries()],
        clear: async () => rows.clear(),
    };
}

const offline = () => new ApiError(CLIENT_ERROR.network, 0, 'offline');

const serverNote = (body: NoteCreateRequest, fields: Partial<Note> = {}): Note => ({
    id: body.id,
    folder_id: body.folder_id,
    title: body.title,
    excerpt: '',
    format: body.format,
    pinned: false,
    schema_version: body.schema_version,
    content_version: 1,
    content_size: 0,
    created_at: 1,
    updated_at: 1,
    deleted_at: null,
    change_seq: 9,
    ...fields,
});

function setup(options: { keep?: boolean } = {}) {
    const records = memoryTable<UnsentRecord>();
    const drafts = memoryTable<Draft>();
    let ids = 0;
    const gateway = {
        create: vi.fn(async (body: NoteCreateRequest) => ({ note: serverNote(body), adjusted: false })),
        patch: vi.fn(async (id: string, body: { title?: string }) => ({
            note: serverNote({ id, title: body.title ?? '', format: 'rich' } as NoteCreateRequest, { change_seq: 10 }),
            adjusted: false,
        })),
        saveContent: vi.fn(async () => ({ content_version: 2, change_seq: 11 })),
    };
    const created = vi.fn();
    const changed = vi.fn();
    const pending = new PendingNotes({
        gateway,
        keep: options.keep === false ? null : { records, drafts: drafts as DraftStore },
        newMutationId: () => `m${++ids}`,
        newId: () => `n${++ids}`,
        now: () => 1000,
        created,
        changed,
    });
    return { pending, gateway, records, drafts, created, changed };
}

const draftOf = (markdown: string): Draft => ({
    baseVersion: 1,
    savedAt: 2000,
    document: { format: 'markdown', doc: null, markdown, excerpt: markdown, schemaVersion: 0 },
});

describe('有了输入才建', () => {
    it('准备的时候什么都不发；建好以后交给列表，本机不留记录', async () => {
        const { pending, gateway, records, created } = setup();
        const note = pending.prepare('markdown', 3, 'f');
        expect(gateway.create).not.toHaveBeenCalled();
        expect(pending.status(note.id)).toBe('fresh');
        expect(pending.listed()).toEqual([]);
        await pending.materialize(note.id);
        expect(gateway.create).toHaveBeenCalledWith(expect.objectContaining({ id: note.id, title: '', markdown: '' }));
        expect(created).toHaveBeenCalledWith(expect.objectContaining({ id: note.id, change_seq: 9 }));
        expect(pending.get(note.id)).toBeNull();
        expect(records.rows.size).toBe(0);
    });

    it('再点一次「新建」：上一篇没写过的丢掉，编辑页上开着的不丢', () => {
        const { pending } = setup();
        const first = pending.prepare('rich', 1, null);
        const second = pending.prepare('rich', 1, null);
        expect(pending.get(first.id)).toBeNull();
        pending.setOpen(second.id, true);
        const third = pending.prepare('rich', 1, null);
        expect(pending.get(second.id)).not.toBeNull();
        expect(pending.get(third.id)).not.toBeNull();
    });

    it('服务端明确拒绝（不是断网）：照常报错，不留在本机', async () => {
        const { pending, gateway, records } = setup();
        gateway.create.mockRejectedValueOnce(new ApiError('limit_exceeded', 409, 'too many'));
        const note = pending.prepare('rich', 1, null);
        await expect(pending.materialize(note.id)).rejects.toThrow();
        expect(pending.status(note.id)).toBe('fresh');
        expect(records.rows.size).toBe(0);
    });
});

describe('断网时新建（普通区）', () => {
    it('建不成：留在本机、列表里显示；改标题、摘要都记下', async () => {
        const { pending, gateway, records } = setup();
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('markdown', 3, 'f');
        await expect(pending.materialize(note.id)).rejects.toThrow();
        expect(pending.status(note.id)).toBe('unsent');
        expect(pending.reason(note.id)).toBe('offline');
        pending.edit(note.id, { title: '路上写的', excerpt: '第一段' });
        expect(pending.listed()).toEqual([expect.objectContaining({ id: note.id, title: '路上写的' })]);
        await vi.waitFor(() =>
            expect(records.rows.get(note.id)).toMatchObject({ created: false, note: { title: '路上写的' } }),
        );
    });

    it('暂停写入（写保护、D1 额度）也一样留在本机', async () => {
        const { pending, gateway } = setup();
        gateway.create.mockRejectedValueOnce(new ApiError('write_protected', 423, 'paused'));
        const note = pending.prepare('rich', 1, null);
        await expect(pending.materialize(note.id)).rejects.toThrow();
        expect(pending.reason(note.id)).toBe('paused');
    });

    it('连上以后补传：重发同一个建的请求，再存标题、正文（就是草稿），都存上了删掉记录和草稿', async () => {
        const { pending, gateway, records, drafts, created } = setup();
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('markdown', 0, null);
        await pending.materialize(note.id)?.catch(() => undefined);
        pending.edit(note.id, { title: '路上写的' });
        await drafts.set(note.id, draftOf('正文'));

        await pending.upload();
        expect(gateway.create).toHaveBeenCalledTimes(2);
        expect(gateway.create.mock.calls[1]![0]).toEqual(gateway.create.mock.calls[0]![0]);
        expect(gateway.patch).toHaveBeenCalledWith(note.id, expect.objectContaining({ title: '路上写的' }));
        expect(gateway.saveContent).toHaveBeenCalledWith(
            note.id,
            expect.objectContaining({ base_content_version: 1, markdown: '正文', updated_at: 2000 }),
        );
        expect(created).toHaveBeenCalled();
        expect(pending.get(note.id)).toBeNull();
        expect(records.rows.size).toBe(0);
        expect(drafts.rows.size).toBe(0);
    });

    it('补传到一半断了：记录标成已建好，刷新页面以后接着存正文，不再建', async () => {
        const { pending, gateway, records, drafts } = setup();
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('markdown', 0, null);
        await pending.materialize(note.id)?.catch(() => undefined);
        await drafts.set(note.id, draftOf('正文'));
        gateway.saveContent.mockRejectedValueOnce(offline());
        await pending.upload();
        expect(records.rows.get(note.id)).toMatchObject({ created: true });
        expect(drafts.rows.has(note.id)).toBe(true);

        // 刷新页面：新的一份从本机读回来
        const again = new PendingNotes({
            gateway,
            keep: { records, drafts },
            newMutationId: () => 'later',
            newId: () => 'unused',
            now: () => 3000,
            created: vi.fn(),
            changed: vi.fn(),
        });
        await again.upload();
        expect(gateway.create).toHaveBeenCalledTimes(2);
        expect(gateway.saveContent).toHaveBeenCalledTimes(2);
        // 已经建好的不进列表（服务端的那一篇由同步带来）
        expect(again.listed()).toEqual([]);
        expect(records.rows.size).toBe(0);
        expect(drafts.rows.size).toBe(0);
    });

    it('刷新页面以后，没建成的读回列表；编辑页上开着的不在后台补传', async () => {
        const { pending, gateway, records, drafts } = setup();
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('rich', 1, null);
        await pending.materialize(note.id)?.catch(() => undefined);
        pending.edit(note.id, { title: '标题' });
        await vi.waitFor(() => expect(records.rows.size).toBe(1));

        const again = new PendingNotes({
            gateway,
            keep: { records, drafts },
            newMutationId: () => 'x',
            newId: () => 'y',
            now: () => 1,
            created: vi.fn(),
            changed: vi.fn(),
        });
        await again.restore();
        expect(again.listed()).toEqual([expect.objectContaining({ id: note.id, title: '标题' })]);
        again.setOpen(note.id, true);
        await again.upload();
        expect(gateway.create).toHaveBeenCalledTimes(1);
        again.setOpen(note.id, false);
        await again.upload();
        expect(gateway.create).toHaveBeenCalledTimes(2);
    });

    it('在列表里删掉没上传的：本机的记录一起删', async () => {
        const { pending, gateway, records } = setup();
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('rich', 1, null);
        await pending.materialize(note.id)?.catch(() => undefined);
        await vi.waitFor(() => expect(records.rows.size).toBe(1));
        pending.discard(note.id);
        expect(pending.listed()).toEqual([]);
        await vi.waitFor(() => expect(records.rows.size).toBe(0));
    });
});

describe('私密笔记本不留在本机', () => {
    it('建不成时编辑页知道原因，但不进列表、不记到本机，也不补传', async () => {
        const { pending, gateway } = setup({ keep: false });
        gateway.create.mockRejectedValueOnce(offline());
        const note = pending.prepare('rich', 1, null);
        await expect(pending.materialize(note.id)).rejects.toThrow();
        expect(pending.keepsUnsent).toBe(false);
        expect(pending.reason(note.id)).toBe('offline');
        expect(pending.listed()).toEqual([]);
        await pending.upload();
        expect(gateway.create).toHaveBeenCalledTimes(1);
    });
});
