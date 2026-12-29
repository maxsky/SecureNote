// 「一个空间一份」的那几块公共零件：打开着的笔记、登出守卫、同步引擎看的是哪条流，以及排序和子文件夹。
import type { Folder, Note, SyncChanges, SyncHead } from '@securenote/api-contract';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeChangeError } from '../app/features/notes/core/change-error';
import type { MetaCache } from '../app/features/notes/core/meta-cache';
import { normalSpace } from '../app/features/notes/core/normal-space';
import type { SpaceExternalMedia } from '../app/features/notes/core/space';
import { NoteSync } from '../app/features/notes/core/note-sync';
import { createNotesLogoutGuard, normalOpenNotes, OpenNotes, trackOpenNote } from '../app/features/notes/core/unsaved';
import { usePreferencesStore } from '../app/features/settings/core/preferences.store';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';
import {
    createVaultLogoutGuard,
    onVaultSessionEnd,
    vaultOpenNotes,
} from '../app/features/vault/core/vault-session-end';
import { vaultSpace } from '../app/features/vault/core/vault-space';

describe('排序和子文件夹：两个空间用的是同一套', () => {
    const folder = (id: string, name: string, fields: Partial<Folder> = {}): Folder => ({
        id,
        parent_id: null,
        name,
        sort_key: 'a1',
        created_at: 0,
        updated_at: 0,
        deleted_at: null,
        change_seq: 1,
        ...fields,
    });
    const note = (id: string, title: string, fields: Partial<Note> = {}): Note => ({
        id,
        folder_id: 'parent',
        title,
        excerpt: '',
        format: 'markdown',
        pinned: false,
        schema_version: 0,
        content_version: 1,
        content_size: 0,
        created_at: 0,
        updated_at: 0,
        deleted_at: null,
        change_seq: 1,
        ...fields,
    });

    beforeEach(() => setActivePinia(createPinia()));

    it.each([
        ['普通区', normalSpace],
        ['私密笔记本', vaultSpace],
    ])('%s：文件夹和笔记各按偏好里选的方式排；选中文件夹时它的子文件夹按同样的方式列出来', async (_name, space) => {
        const preferences = usePreferencesStore();
        const folders = space.useFolders();
        const notes = space.useNotes();
        for (const item of [
            folder('parent', '上级'),
            // 手动的顺序是 beta、Alpha
            folder('f1', 'beta 子', { parent_id: 'parent', sort_key: 'a1', created_at: 20 }),
            folder('f2', 'Alpha 子', { parent_id: 'parent', sort_key: 'a2', created_at: 10 }),
            folder('other', '别处的', { sort_key: 'a9' }),
        ]) {
            folders.upsert(item);
        }
        notes.applyChanges(
            [
                note('n1', '周报', { updated_at: 10 }),
                note('n2', 'apple', { updated_at: 20 }),
                note('n3', '安排', { updated_at: 30 }),
                note('n4', '不在这个文件夹里', { folder_id: 'other', updated_at: 40 }),
            ],
            [],
        );
        notes.setReady(true);
        await notes.open({ kind: 'folder', folderId: 'parent' });
        // 中间一栏先列子文件夹（useNoteListPane 的 subfolders 取的就是它），再列笔记
        const subfolders = () => folders.childrenOf('parent').map((item) => item.name);
        const titles = () => notes.items.map((item) => item.title);

        // 默认：文件夹按名称 A → Z（中文按拼音：别 在 上 前面），笔记最近编辑的在前
        expect(subfolders()).toEqual(['Alpha 子', 'beta 子']);
        expect(titles()).toEqual(['安排', 'apple', '周报']);
        expect(folders.tree.map((node) => node.label)).toEqual(['别处的', '上级']);

        // 手动：拖出来的顺序
        preferences.preferences = { ...preferences.preferences, folder_sort: 'manual' };
        expect(subfolders()).toEqual(['beta 子', 'Alpha 子']);
        expect(folders.tree.map((node) => node.label)).toEqual(['上级', '别处的']);

        preferences.preferences = { ...preferences.preferences, folder_sort: 'name_asc', note_sort: 'title_desc' };
        expect(subfolders()).toEqual(['Alpha 子', 'beta 子']);
        // 中文在英文后面，中文之间按拼音；倒过来就是 周报、安排、apple
        expect(titles()).toEqual(['周报', '安排', 'apple']);

        preferences.preferences = { ...preferences.preferences, folder_sort: 'created_desc', note_sort: 'updated_asc' };
        expect(subfolders()).toEqual(['beta 子', 'Alpha 子']);
        expect(titles()).toEqual(['周报', 'apple', '安排']);
    });
});

describe('外部图片和媒体：能不能由实例代取随空间不同（D50）', () => {
    it('普通区有同源的代取地址，原地址整个编码在参数里', () => {
        const { preference, proxiedImageUrl } = normalSpace.externalMedia;
        expect(preference).toBe('external_media_normal');
        const src = 'https://img.example.com/a b/图.png?size=1&sign=x%2By#top';
        const url = new URL(proxiedImageUrl!(src), 'https://notes.example');
        expect(url.origin + url.pathname).toBe('https://notes.example/api/v1/external-images');
        expect([...url.searchParams]).toEqual([['url', src]]);
        expect(url.hash).toBe('');
    });

    it('私密笔记本没有这个能力：设置是什么都不会向实例要', () => {
        expect(vaultSpace.externalMedia).toEqual({ preference: 'external_media_vault' });
        // 类型上也写不出来
        // @ts-expect-error 私密笔记引用的地址不能让服务端知道
        const leaking: SpaceExternalMedia = {
            preference: 'external_media_vault',
            proxiedImageUrl: (src: string) => src,
        };
        expect(leaking.preference).toBe(vaultSpace.externalMedia.preference);
    });
});

describe('打开着的笔记：一个空间记一份', () => {
    it('两个空间互不相干：私密笔记本上锁时只收拾它自己的那些', async () => {
        const normal = { flush: vi.fn(async () => undefined), abandon: vi.fn(), close: vi.fn(async () => undefined) };
        const vault = { flush: vi.fn(async () => undefined), abandon: vi.fn(), close: vi.fn(async () => undefined) };
        const stopNormal = trackOpenNote(normal);
        const stopVault = vaultOpenNotes.track(vault);
        try {
            await vaultOpenNotes.closeAll(true);
            expect(vault.close).toHaveBeenCalledExactlyOnceWith(true);
            expect(normal.close).not.toHaveBeenCalled();
            expect(normal.flush).not.toHaveBeenCalled();
            await normalOpenNotes.flushAll();
            expect(normal.flush).toHaveBeenCalledOnce();
            expect(vault.flush).not.toHaveBeenCalled();
        } finally {
            stopNormal();
            stopVault();
        }
    });

    it('收尾：能保存时先保存；存不上了就只留草稿；某一篇出错不影响别的', async () => {
        const notes = new OpenNotes();
        const full = { flush: vi.fn(async () => undefined), abandon: vi.fn(), close: vi.fn(async () => undefined) };
        // 没有提供 close 的：能保存时退而调用 flush，存不上时什么都不做
        const basic = { flush: vi.fn(async () => undefined), abandon: vi.fn() };
        const failing = {
            flush: vi.fn(async () => undefined),
            abandon: vi.fn(),
            close: vi.fn(() => Promise.reject(new Error('断网'))),
        };
        for (const note of [full, basic, failing]) notes.track(note);

        await notes.closeAll(true);
        expect(full.close).toHaveBeenLastCalledWith(true);
        expect(basic.flush).toHaveBeenCalledOnce();
        await notes.closeAll(false);
        expect(full.close).toHaveBeenLastCalledWith(false);
        expect(failing.close).toHaveBeenLastCalledWith(false);
        expect(basic.flush).toHaveBeenCalledOnce();
    });

    it('不再登记的笔记不会被收拾', async () => {
        const notes = new OpenNotes();
        const note = { flush: vi.fn(async () => undefined), abandon: vi.fn() };
        const stop = notes.track(note);
        stop();
        await notes.flushAll();
        notes.abandonAll();
        expect(note.flush).not.toHaveBeenCalled();
        expect(note.abandon).not.toHaveBeenCalled();
    });
});

describe('登出守卫', () => {
    const drafts = (count: number) => ({ count: vi.fn(async () => count), clear: vi.fn(async () => undefined) });

    it('可以指定是哪个空间：用它自己打开着的笔记、它自己的草稿、它自己的说明', async () => {
        const notes = new OpenNotes();
        const note = { flush: vi.fn(async () => undefined), abandon: vi.fn() };
        notes.track(note);
        const store = drafts(2);
        const guard = createNotesLogoutGuard(store, notes, (count) => `私密的 ${count} 篇`);
        expect(await guard.beforeLogout()).toBe('私密的 2 篇');
        expect(note.flush).toHaveBeenCalledOnce();
        await guard.afterLogout('logout');
        expect(note.abandon).toHaveBeenCalledOnce();
        expect(store.clear).toHaveBeenCalledOnce();
    });

    it('私密笔记本：会话结束之后先让打开的笔记停手、清掉草稿，再上锁', async () => {
        const order: string[] = [];
        const stop = vaultOpenNotes.track({
            flush: async () => void order.push('flush'),
            abandon: () => void order.push('abandon'),
        });
        onVaultSessionEnd(async () => void order.push('lock'));
        try {
            const guard = createVaultLogoutGuard();
            // 这里没有浏览器的 IndexedDB：数不了草稿按没有处理，清不掉也不妨碍上锁
            expect(await guard.beforeLogout()).toBeNull();
            // 会话自己失效时也一样：私密笔记本的不留（2026-12-12 定的）
            await guard.afterLogout('lapsed');
            expect(order).toEqual(['flush', 'abandon', 'lock']);
        } finally {
            stop();
            onVaultSessionEnd(async () => undefined);
        }
    });
});

describe('同步引擎看的是哪条流', () => {
    const page = (fields: Partial<SyncChanges> = {}): SyncChanges => ({
        epoch: 1,
        seq: 0,
        folders: [],
        notes: [],
        attachments: [],
        vault_folders: [],
        vault_notes: [],
        vault_attachments: [],
        deleted: [],
        next_cursor: 0,
        has_more: false,
        ...fields,
    });

    /** 不落盘的「缓存」：私密笔记本用的就是这种 */
    const memoryOnly: MetaCache = {
        load: async () => ({ state: null, notes: [] }),
        apply: async () => undefined,
        clear: async () => undefined,
    };

    function engine(head: () => SyncHead, seqOf?: (head: SyncHead) => number | null) {
        const syncChanges = vi.fn(async (cursor: number) => page({ seq: 7, next_cursor: Math.max(cursor, 7) }));
        const sync = new NoteSync(
            { syncHead: async () => head(), syncChanges },
            memoryOnly,
            {
                instanceId: () => 'instance',
                replaceNotes: () => undefined,
                apply: () => undefined,
                reloadFolders: async () => undefined,
                setReady: () => undefined,
            },
            seqOf,
        );
        return { sync, syncChanges };
    }

    it('默认看普通流；私密笔记本的那一份看私密流', async () => {
        let head: SyncHead = { epoch: 1, normal: 7, vault: 7 };
        const normal = engine(() => head);
        const vault = engine(
            () => head,
            (value) => value.vault,
        );
        await normal.sync.start();
        await vault.sync.start();
        expect(normal.syncChanges).toHaveBeenCalledTimes(1);
        expect(vault.syncChanges).toHaveBeenCalledTimes(1);

        // 只有普通流变了
        head = { epoch: 1, normal: 9, vault: 7 };
        await normal.sync.poll();
        await vault.sync.poll();
        expect(normal.syncChanges).toHaveBeenCalledTimes(2);
        expect(vault.syncChanges).toHaveBeenCalledTimes(1);

        // 只有私密流变了
        head = { epoch: 1, normal: 9, vault: 8 };
        await vault.sync.poll();
        expect(vault.syncChanges).toHaveBeenCalledTimes(2);
        expect(vault.syncChanges).toHaveBeenLastCalledWith(7);
    });

    it('私密流读不到（服务端已经上锁，序号是 null）：这一次探测什么都不拉', async () => {
        let head: SyncHead = { epoch: 1, normal: 7, vault: 7 };
        const vault = engine(
            () => head,
            (value) => value.vault,
        );
        await vault.sync.start();
        head = { epoch: 1, normal: 7, vault: null };
        await vault.sync.poll();
        expect(vault.syncChanges).toHaveBeenCalledTimes(1);
    });

    it('上锁之后重新开始：从游标 0 再拉一遍', async () => {
        const vault = engine(
            () => ({ epoch: 1, normal: 0, vault: 7 }),
            (value) => value.vault,
        );
        await vault.sync.start();
        expect(vault.sync.started).toBe(true);
        await vault.sync.reset();
        expect(vault.sync.started).toBe(false);
        await vault.sync.start();
        expect(vault.syncChanges.mock.calls.map(([cursor]) => cursor)).toEqual([0, 0]);
    });
});

describe('整理时出错的提示', () => {
    const offline = new ApiError(CLIENT_ERROR.network, 0, 'Could not reach the server');

    it('连不上服务器：普通区是通用的那句，私密笔记本说清楚暂时只读（和 App 同一句）', () => {
        expect(describeChangeError(normalSpace, offline)).toBe('连接服务器失败，请检查网络。');
        expect(describeChangeError(vaultSpace, offline)).toBe('连接服务器失败，私密笔记本暂时只读。');
    });

    it('别的错误两边都照通用的说法', () => {
        const limited = new ApiError('rate_limited', 429, 'Too many requests');
        expect(describeChangeError(vaultSpace, limited)).toBe(describeChangeError(normalSpace, limited));
    });
});
