// 一篇打开着的笔记的保存流程：自动保存的节奏、串行、冲突、断网重试、写保护、本地草稿。
import type { Note, NoteContentPutRequest, NoteContentSaved } from '@securenote/api-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    type Draft,
    DRAFT_DELAY_MS,
    IDLE_SAVE_MS,
    type NoteDocument,
    NoteSession,
    type SaveState,
    type WritePause,
} from '../app/features/notes/core/note-session';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';

const MAX_INTERVAL = 30_000;

function setup(baseVersion = 1) {
    let content = '初始内容';
    let counter = 0;
    let paused: WritePause | null = null;
    const drafts = new Map<string, Draft>();
    const states: SaveState[] = [];
    const requests: NoteContentPutRequest[] = [];
    /** 每次保存由它决定结果。默认成功，版本号加 1 */
    let respond: (body: NoteContentPutRequest) => Promise<NoteContentSaved> = async (body) => ({
        content_version: body.base_content_version + 1,
        change_seq: 100 + requests.length,
    });

    const callbacks = {
        onSaved: vi.fn(),
        onConflict: vi.fn(),
        onGone: vi.fn(),
        onRejected: vi.fn(),
    };
    const session = new NoteSession('note-1', baseVersion, {
        gateway: {
            saveContent: (_id, body) => {
                requests.push(body);
                return respond(body);
            },
        },
        drafts: {
            get: async (id) => drafts.get(id) ?? null,
            set: async (id, draft) => void drafts.set(id, draft),
            remove: async (id) => void drafts.delete(id),
        },
        read: (): NoteDocument => ({
            format: 'markdown',
            doc: null,
            markdown: content,
            excerpt: content,
            schemaVersion: 0,
        }),
        now: () => Date.now(),
        newMutationId: () => `mutation-${++counter}`,
        maxIntervalMs: () => MAX_INTERVAL,
        writesPaused: () => paused,
        onState: (state) => states.push(state),
        ...callbacks,
    });

    return {
        session,
        drafts,
        states,
        requests,
        ...callbacks,
        /** 模拟用户输入 */
        type(text: string) {
            content = text;
            session.markDirty();
        },
        respondWith(next: typeof respond) {
            respond = next;
        },
        setWriteProtected(value: boolean) {
            paused = value ? 'write_protected' : null;
        },
        setPaused(value: WritePause | null) {
            paused = value;
        },
    };
}

const fail =
    (code: string, status: number, details: Record<string, unknown> = {}) =>
    async (): Promise<never> => {
        throw new ApiError(code, status, '', details);
    };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('自动保存的节奏', () => {
    it('停止输入几秒后保存一次', async () => {
        const t = setup();
        t.type('第一句');
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS - 1);
        expect(t.requests).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(t.requests).toHaveLength(1);
        expect(t.requests[0]).toMatchObject({
            base_content_version: 1,
            markdown: '第一句',
            format: 'markdown',
            doc: null,
        });
        expect(t.session.currentState).toBe('clean');
        expect(t.session.version).toBe(2);
    });

    it('每次输入都重新计时：一直在输入就不触发「停止输入」的保存', async () => {
        const t = setup();
        for (let i = 0; i < 5; i++) {
            t.type(`第 ${i} 次输入`);
            await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS - 500);
        }
        expect(t.requests).toHaveLength(0);
    });

    it('持续输入时，最长每隔一段时间保存一次', async () => {
        const t = setup();
        // 每 2 秒输入一次，持续 65 秒
        for (let elapsed = 0; elapsed < 65_000; elapsed += 2000) {
            t.type(`输入到第 ${elapsed / 1000} 秒`);
            await vi.advanceTimersByTimeAsync(2000);
        }
        expect(t.requests).toHaveLength(2);
        expect(t.requests[0]!.base_content_version).toBe(1);
        expect(t.requests[1]!.base_content_version).toBe(2);
    });

    it('没有改动时不保存', async () => {
        const t = setup();
        await t.session.flush();
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        expect(t.requests).toHaveLength(0);
    });

    it('离开笔记时立刻保存，不等计时', async () => {
        const t = setup();
        t.type('还没到自动保存的时间');
        await t.session.flush();
        expect(t.requests).toHaveLength(1);
        expect(t.session.currentState).toBe('clean');
    });

    it('每次保存用新的变更 id，并带上保存时的编辑时间', async () => {
        const t = setup();
        t.type('一');
        await t.session.flush();
        t.type('二');
        await t.session.flush();
        expect(t.requests.map((r) => r.mutation_id)).toEqual(['mutation-1', 'mutation-2']);
        expect(t.requests[0]!.updated_at).toBe(Date.now());
    });
});

describe('串行', () => {
    it('前一个保存有结果之后才发下一个；期间的改动按正常的节奏再保存', async () => {
        const t = setup();
        let finish: (value: NoteContentSaved) => void = () => undefined;
        t.respondWith(() => new Promise((resolve) => (finish = resolve)));

        t.type('第一版');
        const first = t.session.flush();
        await vi.advanceTimersByTimeAsync(0);
        expect(t.requests).toHaveLength(1);

        // 保存还在路上，用户继续输入，并且又触发了一次保存
        t.type('第二版');
        void t.session.flush();
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests, '第一个没结束时不发第二个').toHaveLength(1);

        t.respondWith(async (body) => ({ content_version: body.base_content_version + 1, change_seq: 2 }));
        finish({ content_version: 2, change_seq: 1 });
        await first;
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests).toHaveLength(2);
        // 第二个以第一个保存后的版本为基准
        expect(t.requests[1]).toMatchObject({ base_content_version: 2, markdown: '第二版' });
        expect(t.session.currentState).toBe('clean');
    });

    it('保存期间又有改动：保存完成后状态仍是「有改动」，草稿不删', async () => {
        const t = setup();
        let finish: (value: NoteContentSaved) => void = () => undefined;
        t.respondWith(() => new Promise((resolve) => (finish = resolve)));
        t.type('第一版');
        const saving = t.session.flush();
        await vi.advanceTimersByTimeAsync(0);
        t.type('第二版');
        await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS);
        finish({ content_version: 2, change_seq: 1 });
        await saving;
        expect(t.session.currentState).toBe('dirty');
        expect(t.drafts.get('note-1')?.document.markdown).toBe('第二版');
    });
});

describe('冲突', () => {
    const current = { id: 'note-1', content_version: 5 } as Note;

    it('基准版本过期：不覆盖，交给界面，之后不再自动保存', async () => {
        const t = setup();
        t.respondWith(fail('conflict', 409, { note: current }));
        t.type('我的修改');
        await t.session.flush();
        expect(t.session.currentState).toBe('conflict');
        expect(t.onConflict).toHaveBeenCalledWith(current);

        // 用户还在继续输入：内容进草稿，但不再发请求
        t.type('我的修改，又加了一句');
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        expect(t.requests).toHaveLength(1);
        expect(t.drafts.get('note-1')?.document.markdown).toBe('我的修改，又加了一句');
    });

    it('选择「用我的版本覆盖」：以服务端的最新版本为基准重新提交', async () => {
        const t = setup();
        t.respondWith(fail('conflict', 409, { note: current }));
        t.type('我的修改');
        await t.session.flush();

        t.respondWith(async (body) => ({ content_version: body.base_content_version + 1, change_seq: 9 }));
        await t.session.overwrite(5);
        expect(t.requests[1]).toMatchObject({ base_content_version: 5, markdown: '我的修改' });
        expect(t.session.version).toBe(6);
        expect(t.session.currentState).toBe('clean');
        expect(t.drafts.has('note-1')).toBe(false);
    });

    it('选择「放弃我的修改」：采用服务端的版本，草稿删除', async () => {
        const t = setup();
        t.respondWith(fail('conflict', 409, { note: current }));
        t.type('我的修改');
        await t.session.flush();
        expect(t.drafts.has('note-1')).toBe(true);

        await t.session.adopt(5);
        expect(t.session.version).toBe(5);
        expect(t.session.currentState).toBe('clean');
        expect(t.drafts.has('note-1')).toBe(false);
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        expect(t.requests).toHaveLength(1);
    });

    it('笔记已被物理删除：通知界面，改动留在草稿里', async () => {
        const t = setup();
        t.respondWith(fail('gone', 410));
        t.type('晚到的修改');
        await t.session.flush();
        expect(t.onGone).toHaveBeenCalledOnce();
        expect(t.drafts.get('note-1')?.document.markdown).toBe('晚到的修改');
    });
});

describe('断网', () => {
    it('连不上服务器：改动进草稿，过一会儿自动重试', async () => {
        const t = setup();
        t.respondWith(fail(CLIENT_ERROR.network, 0));
        t.type('断网时写的内容');
        await t.session.flush();
        expect(t.session.currentState).toBe('offline');
        expect(t.drafts.get('note-1')?.document.markdown).toBe('断网时写的内容');

        // 网络恢复
        t.respondWith(async (body) => ({ content_version: body.base_content_version + 1, change_seq: 1 }));
        await vi.advanceTimersByTimeAsync(5_000);
        expect(t.requests).toHaveLength(2);
        expect(t.session.currentState).toBe('clean');
        expect(t.drafts.has('note-1')).toBe(false);
    });

    it('重试时原样重发那一次（同一个变更 id、同一份内容），之后再保存新的改动', async () => {
        const t = setup();
        t.respondWith(fail(CLIENT_ERROR.network, 0));
        t.type('第一版');
        await t.session.flush();

        // 重试之前用户又改了内容
        t.type('第二版');
        t.respondWith(async (body) => ({ content_version: body.base_content_version + 1, change_seq: 1 }));
        await vi.advanceTimersByTimeAsync(5_000);
        // 重发的是第一版：那次请求可能已经到了服务端，换了内容却沿用同一个变更 id 的话，新内容不会被保存
        expect(t.requests[1]).toMatchObject({ mutation_id: 'mutation-1', markdown: '第一版', base_content_version: 1 });
        expect(t.session.currentState).toBe('dirty');

        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests[2]).toMatchObject({ mutation_id: 'mutation-2', markdown: '第二版', base_content_version: 2 });
        expect(t.session.currentState).toBe('clean');
    });

    it('一直连不上时重试的间隔逐次拉长', async () => {
        const t = setup();
        t.respondWith(fail(CLIENT_ERROR.network, 0));
        t.type('内容');
        await t.session.flush();
        const at: number[] = [];
        const start = Date.now();
        for (let i = 0; i < 4; i++) {
            const before = t.requests.length;
            while (t.requests.length === before) await vi.advanceTimersByTimeAsync(1000);
            at.push(Math.round((Date.now() - start) / 1000));
        }
        expect(at).toEqual([5, 20, 50, 110]);
    });
});

describe('写保护与被拒绝', () => {
    it('写保护期间不发保存请求，改动只写本地草稿', async () => {
        const t = setup();
        t.setWriteProtected(true);
        t.type('写保护时写的内容');
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests).toHaveLength(0);
        expect(t.session.currentState).toBe('write_protected');
        expect(t.drafts.get('note-1')?.document.markdown).toBe('写保护时写的内容');
    });

    it('额度恢复后重试，内容保存成功', async () => {
        const t = setup();
        t.setWriteProtected(true);
        t.type('内容');
        await t.session.flush();
        t.setWriteProtected(false);
        await t.session.retry();
        expect(t.requests).toHaveLength(1);
        expect(t.session.currentState).toBe('clean');
    });

    it('保存时才被告知写保护：同样转入写保护状态', async () => {
        const t = setup();
        t.respondWith(fail('write_protected', 503, { retry_after: 3600 }));
        t.type('内容');
        await t.session.flush();
        expect(t.session.currentState).toBe('write_protected');
        expect(t.drafts.has('note-1')).toBe(true);
    });

    it('D1 的额度用完：不发请求，改动只写本地草稿；恢复后重试保存成功', async () => {
        const t = setup();
        t.setPaused('quota_exhausted');
        t.type('额度用完时写的');
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests).toHaveLength(0);
        expect(t.session.currentState).toBe('quota_exhausted');
        expect(t.drafts.get('note-1')?.document.markdown).toBe('额度用完时写的');
        t.setPaused(null);
        await t.session.retry();
        expect(t.requests).toHaveLength(1);
        expect(t.session.currentState).toBe('clean');
    });

    it('保存时才被告知 D1 的额度用完：转入同名的状态，草稿留着，不当成保存失败', async () => {
        const t = setup();
        t.respondWith(fail('quota_exhausted', 503, { retry_after: 3600, limit: 'rows_written' }));
        t.type('内容');
        await t.session.flush();
        expect(t.session.currentState).toBe('quota_exhausted');
        expect(t.drafts.has('note-1')).toBe(true);
        expect(t.onRejected).not.toHaveBeenCalled();
    });

    it('内容太长被拒绝：通知界面，不反复重试，改了之后可以再试', async () => {
        const t = setup();
        const tooLarge = new ApiError('too_large', 413, '');
        t.respondWith(async () => {
            throw tooLarge;
        });
        t.type('很长很长的内容');
        await t.session.flush();
        expect(t.session.currentState).toBe('error');
        expect(t.onRejected).toHaveBeenCalledWith(tooLarge);
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        expect(t.requests).toHaveLength(1);

        t.respondWith(async (body) => ({ content_version: body.base_content_version + 1, change_seq: 1 }));
        t.type('删短了');
        await t.session.retry();
        expect(t.requests[1]).toMatchObject({ markdown: '删短了' });
        expect(t.session.currentState).toBe('clean');
    });
});

describe('本地草稿', () => {
    it('内容变化后很快写一份草稿，带着当时的基准版本', async () => {
        const t = setup(3);
        t.type('刚写的');
        await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS);
        expect(t.drafts.get('note-1')).toMatchObject({ baseVersion: 3, document: { markdown: '刚写的' } });
        expect(t.requests).toHaveLength(0);
    });

    it('保存成功后删除草稿', async () => {
        const t = setup();
        t.type('内容');
        await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS);
        expect(t.drafts.has('note-1')).toBe(true);
        await t.session.flush();
        expect(t.drafts.has('note-1')).toBe(false);
    });

    it('关闭笔记时还没保存的内容留在草稿里，之后不再发请求', async () => {
        const t = setup();
        t.type('没来得及保存');
        await t.session.dispose();
        expect(t.drafts.get('note-1')?.document.markdown).toBe('没来得及保存');
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        expect(t.requests).toHaveLength(0);
    });

    it('立刻保存成功后，等着写的那份草稿不再写', async () => {
        const t = setup();
        t.type('内容');
        await t.session.flush();
        await vi.advanceTimersByTimeAsync(DRAFT_DELAY_MS * 2);
        expect(t.drafts.size).toBe(0);
    });

    it('登出后放弃这篇笔记：不再保存，也不再写草稿', async () => {
        const t = setup();
        t.type('登出时还没存上');
        t.session.abandon();
        await vi.advanceTimersByTimeAsync(MAX_INTERVAL * 2);
        await t.session.dispose();
        expect(t.requests).toHaveLength(0);
        expect(t.drafts.size).toBe(0);
    });

    it('放弃时正好有一次保存失败：失败之后也不写草稿', async () => {
        const t = setup();
        let reject: (error: unknown) => void = () => undefined;
        t.respondWith(() => new Promise((_, no) => (reject = no)));
        t.type('内容');
        const saving = t.session.flush();
        await vi.advanceTimersByTimeAsync(0);
        t.session.abandon();
        t.drafts.clear();
        reject(new ApiError('unauthenticated', 401, '', {}));
        await saving;
        expect(t.drafts.size).toBe(0);
    });

    it('草稿写不进去不影响保存', async () => {
        const t = setup();
        t.drafts.set = () => {
            throw new Error('本地存储不可用');
        };
        t.type('内容');
        await vi.advanceTimersByTimeAsync(IDLE_SAVE_MS + 10);
        expect(t.requests).toHaveLength(1);
        expect(t.session.currentState).toBe('clean');
    });
});

describe('状态的变化', () => {
    it('一次正常的保存：有改动 → 正在保存 → 已保存', async () => {
        const t = setup();
        t.type('内容');
        await t.session.flush();
        expect(t.states).toEqual(['dirty', 'saving', 'clean']);
        expect(t.onSaved).toHaveBeenCalledWith(
            expect.objectContaining({ contentVersion: 2, document: expect.objectContaining({ markdown: '内容' }) }),
        );
    });
});
