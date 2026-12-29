// 正文冲突、笔记已被彻底删除时的处理（note-conflict.ts）：编辑页和双端联合测试共用的几步。
import type { Note, NoteCreateRequest, NoteDetail } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import {
    adoptServerVersion,
    copyStamp,
    createNoteCopy,
    type NoteConflictDeps,
    overwriteConflict,
} from '../app/features/notes/core/note-conflict';
import type { NoteDocument } from '../app/features/notes/core/note-session';

const note = (overrides: Partial<Note> = {}): Note =>
    ({
        id: 'n1',
        folder_id: 'f1',
        title: '行程',
        content_version: 3,
        change_seq: 7,
        pinned: true,
        ...overrides,
    }) as Note;

const document: NoteDocument = {
    format: 'markdown',
    doc: null,
    markdown: '本机的内容',
    excerpt: '本机的内容',
    schemaVersion: 3,
    attachmentIds: ['a1'],
};

function setup(current: Note | null = note()) {
    let shown = current;
    const created: NoteCreateRequest[] = [];
    const deps: NoteConflictDeps = {
        gateway: {
            get: vi.fn(async (id: string) => ({ note: note({ id, content_version: 5 }) }) as NoteDetail),
            create: vi.fn(async (body: NoteCreateRequest) => {
                created.push(body);
                return { note: note({ id: body.id, title: body.title, folder_id: body.folder_id }) } as never;
            }),
        },
        session: { noteId: 'n1', overwrite: vi.fn(async () => undefined), adopt: vi.fn(async () => undefined) },
        note: () => shown,
        title: () => '行程（没保存的标题）',
        readDocument: async () => document,
        newMutationId: () => 'm1',
        newId: () => 'copy-1',
        untitled: '无标题',
    };
    return { deps, created, show: (next: Note | null) => (shown = next) };
}

describe('冲突和笔记已被删除时', () => {
    it('另建副本：标题框里的标题加上后缀，同一个文件夹，不置顶，带着正文和附件', async () => {
        const t = setup();
        const copy = await createNoteCopy(t.deps, '（冲突副本 12-05 21:30）');
        expect(copy?.id).toBe('copy-1');
        expect(t.created).toEqual([
            {
                mutation_id: 'm1',
                id: 'copy-1',
                folder_id: 'f1',
                title: '行程（没保存的标题）（冲突副本 12-05 21:30）',
                pinned: false,
                format: 'markdown',
                doc: null,
                markdown: '本机的内容',
                excerpt: '本机的内容',
                schema_version: 3,
                attachment_ids: ['a1'],
            },
        ]);
    });

    it('没有标题时用「无标题」；已经离开这篇时不建', async () => {
        const t = setup();
        t.deps.title = () => '';
        await createNoteCopy(t.deps, '');
        expect(t.created[0]?.title).toBe('无标题');
        t.show(null);
        expect(await createNoteCopy(t.deps, '')).toBeNull();
        expect(t.created).toHaveLength(1);
    });

    it('覆盖：用冲突时服务端给的版本；没有时先问服务端。拿到版本之后、提交之前通知界面', async () => {
        const t = setup();
        const order: string[] = [];
        vi.mocked(t.deps.session.overwrite).mockImplementation(async () => void order.push('overwrite'));
        await overwriteConflict(t.deps, note({ content_version: 9 }), () => order.push('ready'));
        expect(t.deps.session.overwrite).toHaveBeenLastCalledWith(9);
        expect(order).toEqual(['ready', 'overwrite']);
        expect(t.deps.gateway.get).not.toHaveBeenCalled();

        await overwriteConflict(t.deps, null);
        expect(t.deps.gateway.get).toHaveBeenCalledWith('n1');
        expect(t.deps.session.overwrite).toHaveBeenLastCalledWith(5);
    });

    it('以服务端为准：按服务端现在的版本放弃本地的改动；等的时候离开了这篇就什么都不改', async () => {
        const t = setup();
        const detail = await adoptServerVersion(t.deps);
        expect(detail?.note.content_version).toBe(5);
        expect(t.deps.session.adopt).toHaveBeenCalledWith(5);

        const away = setup();
        vi.mocked(away.deps.gateway.get).mockImplementation(async () => {
            away.show(note({ id: 'other' }));
            return { note: note({ content_version: 6 }) } as NoteDetail;
        });
        expect(await adoptServerVersion(away.deps)).toBeNull();
        expect(away.deps.session.adopt).not.toHaveBeenCalled();
    });

    it('副本标题里的时间：月-日 时:分', () => {
        expect(copyStamp(new Date(2026, 11, 5, 9, 7).getTime())).toBe('12-05 09:07');
    });
});
