// 登出时怎么处理没保存的改动：先尽量存上，还有存不上的就问一句，登出之后清掉本机的草稿。
import { describe, expect, it, vi } from 'vitest';
import { createNotesLogoutGuard, trackOpenNote } from '../app/features/notes/core/unsaved';
import {
    collectLogoutWarnings,
    confirmLogout,
    registerLogoutGuard,
    runLogoutCleanup,
} from '../app/features/shell/core/logout-guard';

function drafts(count: number) {
    const state = { count };
    return {
        state,
        count: vi.fn(async () => state.count),
        clear: vi.fn(async () => {
            state.count = 0;
        }),
    };
}

describe('笔记的登出守卫', () => {
    it('没有草稿：不需要确认', async () => {
        const guard = createNotesLogoutGuard(drafts(0));
        expect(await guard.beforeLogout()).toBeNull();
    });

    it('先把打开的笔记存上，再数草稿：存上了就不用问', async () => {
        const store = drafts(1);
        const flush = vi.fn(async () => {
            store.state.count = 0;
        });
        const stop = trackOpenNote({ flush, abandon: vi.fn() });
        try {
            expect(await createNotesLogoutGuard(store).beforeLogout()).toBeNull();
            expect(flush).toHaveBeenCalledOnce();
        } finally {
            stop();
        }
    });

    it('还有存不上的：说明有几篇', async () => {
        const stop = trackOpenNote({ flush: () => Promise.reject(new Error('断网')), abandon: vi.fn() });
        try {
            const warning = await createNotesLogoutGuard(drafts(2)).beforeLogout();
            expect(warning).toContain('2 篇');
        } finally {
            stop();
        }
    });

    it('登出之后：打开的笔记不再保存，草稿清掉，留着的记录也忘掉', async () => {
        const store = drafts(3);
        const abandon = vi.fn();
        const keep = { lapsed: vi.fn(async () => undefined), forget: vi.fn() };
        const stop = trackOpenNote({ flush: vi.fn(async () => undefined), abandon });
        try {
            await createNotesLogoutGuard(store, undefined, undefined, keep).afterLogout('logout');
            expect(abandon).toHaveBeenCalledOnce();
            expect(store.clear).toHaveBeenCalledOnce();
            expect(keep.forget).toHaveBeenCalledOnce();
            expect(keep.lapsed).not.toHaveBeenCalled();
        } finally {
            stop();
        }
    });

    it('会话自己失效：打开的笔记停手、最后的改动写进草稿，草稿不清，交给留存的规则（你 2026-12-12 定的）', async () => {
        const store = drafts(3);
        const close = vi.fn(async () => undefined);
        const abandon = vi.fn();
        const keep = { lapsed: vi.fn(async () => undefined), forget: vi.fn() };
        const stop = trackOpenNote({ flush: vi.fn(async () => undefined), abandon, close });
        try {
            await createNotesLogoutGuard(store, undefined, undefined, keep).afterLogout('lapsed');
            expect(close).toHaveBeenCalledWith(false);
            expect(abandon).not.toHaveBeenCalled();
            expect(store.clear).not.toHaveBeenCalled();
            expect(keep.lapsed).toHaveBeenCalledOnce();
        } finally {
            stop();
        }
    });

    it('没有留存规则的空间（私密笔记本）：会话自己失效时照样清掉', async () => {
        const store = drafts(2);
        await createNotesLogoutGuard(store).afterLogout('lapsed');
        expect(store.clear).toHaveBeenCalledOnce();
    });

    it('数不了草稿（浏览器禁用了本地存储）：按没有处理', async () => {
        const guard = createNotesLogoutGuard({
            count: () => Promise.reject(new Error('不可用')),
            clear: () => Promise.reject(new Error('不可用')),
        });
        expect(await guard.beforeLogout()).toBeNull();
        await expect(guard.afterLogout('logout')).resolves.toBeUndefined();
    });
});

describe('登出守卫的登记', () => {
    it('汇总各守卫的说明；某个守卫出错不妨碍登出', async () => {
        const stops = [
            registerLogoutGuard({ beforeLogout: async () => '甲', afterLogout: vi.fn(async () => undefined) }),
            registerLogoutGuard({ beforeLogout: async () => null, afterLogout: vi.fn(async () => undefined) }),
            registerLogoutGuard({
                beforeLogout: () => Promise.reject(new Error('坏了')),
                afterLogout: () => Promise.reject(new Error('坏了')),
            }),
        ];
        try {
            expect(await collectLogoutWarnings()).toEqual(['甲']);
            await expect(runLogoutCleanup('logout')).resolves.toBeUndefined();
        } finally {
            for (const stop of stops) stop();
        }
        expect(await collectLogoutWarnings()).toEqual([]);
    });
});

describe('主动登出之前的确认（首页、顶栏、锁屏共用）', () => {
    it('没有没存上的改动：不弹框，直接登出', async () => {
        const confirm = vi.fn(async () => true);
        expect(await confirmLogout(confirm)).toBe(true);
        expect(confirm).not.toHaveBeenCalled();
    });

    it('有没存上的改动：弹框列出说明，取消就不登出', async () => {
        const stop = registerLogoutGuard({
            beforeLogout: async () => '有 1 篇没存上',
            afterLogout: async () => undefined,
        });
        try {
            const confirm = vi.fn(async () => false);
            expect(await confirmLogout(confirm)).toBe(false);
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: '有 1 篇没存上', danger: true }));
            confirm.mockResolvedValue(true);
            expect(await confirmLogout(confirm)).toBe(true);
        } finally {
            stop();
        }
    });
});
