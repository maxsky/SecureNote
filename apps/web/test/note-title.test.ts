// 标题框和服务端之间（note-title.ts）：编辑页和双端联合测试共用。2026-12-06 查出私密笔记本改标题前拉到的回声
// 把标题框写回了旧标题（D44），这里一条条核对两道防线。
import type { Note } from '@securenote/api-contract';
import { describe, expect, it } from 'vitest';
import { NoteTitle } from '../app/features/notes/core/note-title';

const note = (overrides: Partial<Note> = {}): Note =>
    ({ id: 'n1', title: '旧标题', change_seq: 10, content_version: 2, pinned: false, ...overrides }) as Note;

/**
 * 编辑页的替身：current 是编辑页手里的元数据，box 是标题框。save 由测试控制什么时候完成，
 * 保存途中可以先「拉到」几行，和私密笔记本保存前的那次拉取一样
 */
function setup(initial: Note = note()) {
    const state = { current: initial as Note | null, box: initial.title, errors: [] as unknown[] };
    let finish: ((result: Note | Error) => void) | null = null;
    const sent: string[] = [];
    const title = new NoteTitle({
        note: () => state.current,
        read: () => state.box,
        write: (value) => {
            state.box = value;
        },
        save: (_id, value) =>
            new Promise<Note>((resolve, reject) => {
                sent.push(value);
                finish = (result) => (result instanceof Error ? reject(result) : resolve(result));
            }),
        saved: (result) => {
            state.current = { ...state.current!, ...result };
        },
        failed: (error) => state.errors.push(error),
    });
    /** 编辑页的监听：拉到一行时做的事 */
    const pull = (remote: Note): void => {
        if (!title.isNewer(remote)) return;
        state.current = { ...state.current!, ...remote };
        title.takeRemote(remote);
    };
    const complete = async (result: Note | Error): Promise<void> => {
        finish!(result);
        await Promise.resolve();
        await Promise.resolve();
    };
    return { title, state, sent, pull, complete };
}

describe('标题框', () => {
    it('保存途中拉到自己上一次写入的回声（序号不比手里的新）：整行不要，标题框不动', async () => {
        const t = setup();
        t.title.input('Hello');
        const saving = t.title.flush();
        // 私密笔记本保存前的那次拉取：拉到的是保存前的样子
        t.pull(note({ title: '旧标题', change_seq: 10 }));
        expect(t.state.box).toBe('Hello');
        await t.complete(note({ title: 'Hello', change_seq: 11 }));
        await saving;
        expect(t.sent).toEqual(['Hello']);
        expect(t.state.current?.title).toBe('Hello');
        expect(t.state.box).toBe('Hello');
        // 之后再拉到这次保存的回声，也不动
        t.pull(note({ title: 'Hello', change_seq: 11 }));
        expect(t.state.box).toBe('Hello');
    });

    it('保存途中拉到更新的一行（别处置顶了，行里还是保存前的标题）：元数据用上，标题框不动', async () => {
        const t = setup();
        t.title.input('Hello');
        const saving = t.title.flush();
        t.pull(note({ title: '旧标题', change_seq: 12, pinned: true }));
        expect(t.state.current?.pinned).toBe(true);
        expect(t.state.box).toBe('Hello');
        await t.complete(note({ title: 'Hello', change_seq: 13, pinned: true }));
        await saving;
        expect(t.state.box).toBe('Hello');
    });

    it('保存途中接着输入：拉到的标题不写进标题框，接着的输入下一次存', async () => {
        const t = setup();
        t.title.input('Hello');
        const saving = t.title.flush();
        t.title.input('Hello World');
        t.pull(note({ title: '旧标题', change_seq: 12 }));
        expect(t.state.box).toBe('Hello World');
        await t.complete(note({ title: 'Hello', change_seq: 13 }));
        await saving;
        expect(t.title.pending).toBe(true);
        const next = t.title.flush();
        await t.complete(note({ title: 'Hello World', change_seq: 14 }));
        await next;
        expect(t.sent).toEqual(['Hello', 'Hello World']);
        expect(t.state.box).toBe('Hello World');
    });

    it('没在输入、也没在保存时，别处改的标题写进标题框；不新的行不要', () => {
        const t = setup();
        t.pull(note({ title: '别处改的', change_seq: 11 }));
        expect(t.state.box).toBe('别处改的');
        t.pull(note({ title: '慢的旧响应', change_seq: 9 }));
        expect(t.state.box).toBe('别处改的');
        expect(t.state.current?.title).toBe('别处改的');
    });

    it('有没存上的输入时，别处改的标题不写进标题框', () => {
        const t = setup();
        t.title.input('我在改');
        t.pull(note({ title: '别处改的', change_seq: 11 }));
        expect(t.state.box).toBe('我在改');
        expect(t.state.current?.title).toBe('别处改的');
    });

    it('和现在的标题一样、没有输入时不发请求', async () => {
        const t = setup();
        await t.title.flush();
        t.title.input('旧标题');
        await t.title.flush();
        expect(t.sent).toEqual([]);
    });

    it('没存上：还算没存，下次再存；出错交给编辑页提示', async () => {
        const t = setup();
        t.title.input('Hello');
        const saving = t.title.flush();
        await t.complete(new Error('offline'));
        await saving;
        expect(t.state.errors).toHaveLength(1);
        expect(t.title.pending).toBe(true);
        const retry = t.title.flush();
        await t.complete(note({ title: 'Hello', change_seq: 11 }));
        await retry;
        expect(t.sent).toEqual(['Hello', 'Hello']);
        expect(t.title.pending).toBe(false);
    });

    it('保存途中换了一篇：上一篇的保存结果不写到这一篇，也不挡这一篇的标题', async () => {
        const t = setup();
        t.title.input('Hello');
        const saving = t.title.flush();
        // 换到另一篇（编辑页载入新的一篇时 reset，标题框换成它的标题）
        t.title.reset();
        t.state.current = note({ id: 'n2', title: '第二篇', change_seq: 20 });
        t.state.box = '第二篇';
        t.pull(note({ id: 'n2', title: '第二篇（别处改的）', change_seq: 21 }));
        expect(t.state.box).toBe('第二篇（别处改的）');
        await t.complete(note({ title: 'Hello', change_seq: 11 }));
        await saving;
        expect(t.state.current?.id).toBe('n2');
        expect(t.state.current?.title).toBe('第二篇（别处改的）');
    });
});
