// 会话自己失效之后，这台设备上没存到服务器的东西（kept-unsaved.ts，2026-12-12 定的）：留着最多 7 天，
// 重新登录后存上；别处改过的不覆盖。
import { describe, expect, it, vi } from 'vitest';
import type { Draft } from '../app/features/notes/core/note-session';
import { KEEP_DAYS, type KeptDraftsDeps, KeptUnsaved, saveKeptDrafts } from '../app/features/notes/core/kept-unsaved';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';

const DAY = 86_400_000;

function memoryStorage() {
    const rows = new Map<string, string>();
    return {
        rows,
        getItem: (key: string) => rows.get(key) ?? null,
        setItem: (key: string, value: string) => void rows.set(key, value),
        removeItem: (key: string) => void rows.delete(key),
    };
}

function setup(count: number) {
    const state = { count, now: 1_000_000 };
    const storage = memoryStorage();
    const clear = vi.fn(async () => {
        state.count = 0;
    });
    const kept = new KeptUnsaved({
        count: async () => state.count,
        clear,
        now: () => state.now,
        storage: () => storage,
    });
    return { kept, state, storage, clear };
}

describe('会话失效之后留着', () => {
    it('有没存上的：记下从什么时候开始留，不清；登录页能说出几篇、到什么时候清', async () => {
        const { kept, state, clear } = setup(2);
        await kept.lapsed();
        expect(kept.since()).toBe(state.now);
        expect(clear).not.toHaveBeenCalled();
        // 第二次失效（又打开了一次登录页）：不重新起算
        state.now += DAY;
        await kept.lapsed();
        expect(kept.since()).toBe(state.now - DAY);
        expect(await kept.info()).toEqual({ count: 2, until: state.now - DAY + KEEP_DAYS * DAY });
    });

    it('留满 7 天还没有在这个浏览器登录：清掉', async () => {
        const { kept, state, clear } = setup(1);
        await kept.lapsed();
        state.now += KEEP_DAYS * DAY;
        await kept.lapsed();
        expect(clear).toHaveBeenCalledOnce();
        expect(kept.since()).toBeNull();
        expect(await kept.info()).toBeNull();
    });

    it('什么都没留：不记', async () => {
        const { kept } = setup(0);
        await kept.lapsed();
        expect(kept.since()).toBeNull();
        expect(await kept.info()).toBeNull();
    });

    it('主动登出（清掉之后）：忘掉记录', async () => {
        const { kept } = setup(1);
        await kept.lapsed();
        kept.forget();
        expect(kept.since()).toBeNull();
    });
});

describe('重新登录后处理过一轮', () => {
    it('都做完了：不再记着', async () => {
        const { kept } = setup(1);
        await kept.lapsed();
        kept.afterRound(true);
        expect(kept.since()).toBeNull();
    });

    it('有一篇新建服务端一直拒绝（库满）：从这一轮重新算，下次会话失效时这次登录期间写的草稿不会被当成到期清掉', async () => {
        const { kept, state, clear } = setup(1);
        await kept.lapsed();
        // 过了 8 天才重新登录，那一篇补传不上（记录留着），这次登录期间又写了一篇草稿
        state.now += 8 * DAY;
        kept.afterRound(false);
        expect(kept.since()).toBe(state.now);
        state.count = 2;
        // 一小时后会话又失效了：还在 7 天之内，不清
        state.now += 3_600_000;
        await kept.lapsed();
        expect(clear).not.toHaveBeenCalled();
        expect(await kept.info()).toEqual({ count: 2, until: state.now - 3_600_000 + KEEP_DAYS * DAY });
    });

    it('没有记着的（会话失效时已经清掉了）：不凭空记一个', () => {
        const { kept } = setup(1);
        kept.afterRound(false);
        expect(kept.since()).toBeNull();
    });
});

describe('重新登录后存上留着的草稿', () => {
    const draft = (markdown: string, baseVersion = 3): Draft => ({
        baseVersion,
        savedAt: 5000,
        document: { format: 'markdown', doc: null, markdown, excerpt: markdown, schemaVersion: 0 },
    });

    function deps(rows: Record<string, Draft>, saveContent: (id: string) => Promise<unknown>, skip: string[] = []) {
        const drafts = new Map(Object.entries(rows));
        let ids = 0;
        const gateway = { saveContent: vi.fn(async (id: string) => saveContent(id)) };
        return {
            drafts,
            gateway,
            deps: {
                gateway: gateway as unknown as KeptDraftsDeps['gateway'],
                drafts: {
                    keys: async () => [...drafts.keys()],
                    get: async (id: string) => drafts.get(id) ?? null,
                    remove: async (id: string) => void drafts.delete(id),
                },
                skip: (id: string) => skip.includes(id),
                newMutationId: () => `m${++ids}`,
            },
        };
    }

    it('按草稿当时的版本存；存上的删掉草稿，别处改过的（冲突）留着，笔记没了的删掉', async () => {
        const {
            drafts,
            gateway,
            deps: d,
        } = deps(
            { ok: draft('存得上'), clash: draft('别处改过'), gone: draft('笔记没了'), open: draft('编辑页开着') },
            async (id) => {
                if (id === 'clash') throw new ApiError('conflict', 409, 'stale');
                if (id === 'gone') throw new ApiError('not_found', 404, 'gone');
                return { content_version: 4, change_seq: 9 };
            },
            ['open'],
        );
        expect(await saveKeptDrafts(d)).toEqual({ saved: 1, conflicted: 1, interrupted: false });
        expect(gateway.saveContent).toHaveBeenCalledWith(
            'ok',
            expect.objectContaining({ base_content_version: 3, markdown: '存得上', updated_at: 5000 }),
        );
        expect([...drafts.keys()].sort()).toEqual(['clash', 'open']);
    });

    it('又断网了：停下，没存的留着，下次再来', async () => {
        const { drafts, deps: d } = deps({ a: draft('甲'), b: draft('乙') }, async () => {
            throw new ApiError(CLIENT_ERROR.network, 0, 'offline');
        });
        expect(await saveKeptDrafts(d)).toEqual({ saved: 0, conflicted: 0, interrupted: true });
        expect(drafts.size).toBe(2);
    });
});
