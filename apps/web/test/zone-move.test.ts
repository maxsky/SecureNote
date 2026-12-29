// 普通区与私密笔记本之间的移动（app/features/notes/core/zone-move.ts）。
// 这里测的是顺序、失败时的结果和中断后接着做：任何时候都不能出现「原来的删了、新的没建成」，
// 也不能把中断期间在别处改过的原件删掉。
import { describe, expect, it } from 'vitest';
import {
    type FolderMoveDeps,
    type JobFolder,
    type JobNote,
    type MovableNote,
    type MoveJob,
    MoveInterruptedError,
    MoveSourceGoneError,
    type MoveStage,
    noteJob,
    notesLeft,
    runFolderJob,
    runNoteJob,
} from '../app/features/notes/core/zone-move';

const A1 = '00000000-0000-7000-8000-0000000000a1';
const A2 = '00000000-0000-7000-8000-0000000000a2';
const B1 = '00000000-0000-7000-8000-0000000000b1';
const B2 = '00000000-0000-7000-8000-0000000000b2';

const note = (fields: Partial<MovableNote> = {}): MovableNote => ({
    title: '体检报告',
    excerpt: '摘要',
    format: 'rich',
    schema_version: 1,
    pinned: true,
    created_at: 100,
    updated_at: 200,
    doc: JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { attachmentId: A1 } }] }),
    markdown: `![](sn-attachment:${A1})\n\n[化验单](sn-attachment:${A2})`,
    attachment_ids: [A1, A2],
    change_seq: 7,
    ...fields,
});

/** 断网：算中断 */
class Offline extends Error {}

/** 一个把每一步都记下来的假环境，带一个放记录的假存储。 */
function world(overrides: Partial<FolderMoveDeps> = {}) {
    const log: string[] = [];
    const sources = new Map<string, MovableNote>([['n1', note()]]);
    const created = new Map<string, { note: MovableNote; folderId: string | null }>();
    const sourceFolders = new Map<string, string>([
        ['f1', '体检'],
        ['f2', '2026'],
    ]);
    const uploads = new Map([
        [A1, B1],
        [A2, B2],
    ]);
    const deps: FolderMoveDeps = {
        read: (id) => (log.push(`read ${id}`), Promise.resolve(sources.get(id) ?? null)),
        version: (id) => Promise.resolve(sources.get(id)?.change_seq ?? null),
        fetchAttachment: (id) => (
            log.push(`fetch ${id}`),
            Promise.resolve(new File([id], `${id}.png`, { type: 'image/png' }))
        ),
        upload: async (file) => {
            const original = await file.text();
            log.push(`upload ${original}`);
            return { id: uploads.get(original)! };
        },
        create: (moved, folderId, id) => {
            log.push(`create ${id}`);
            created.set(id, { note: moved, folderId });
            return Promise.resolve();
        },
        exists: (id) => Promise.resolve(created.has(id)),
        trash: (id) => (log.push(`trash ${id}`), Promise.resolve()),
        purge: (id) => (log.push(`purge ${id}`), sources.delete(id), Promise.resolve()),
        interrupted: (error) => error instanceof Offline,
        folderName: (id) => Promise.resolve(sourceFolders.get(id) ?? null),
        createFolder: (folder, name, parentId) => (
            log.push(`folder ${name} as ${folder.newId} in ${parentId}`),
            Promise.resolve()
        ),
        trashFolder: (id) => (log.push(`trash-folder ${id}`), Promise.resolve()),
        tree: () => Promise.resolve({ folders: [...sourceFolders.keys()], notes: [...sources.keys()] }),
        purgeFolder: (id) => (log.push(`purge-folder ${id}`), Promise.resolve()),
        ...overrides,
    };
    /** 存进去的每一份记录（JSON），和此刻存着的那份 */
    const saved: string[] = [];
    let current: MoveJob | null = null;
    const store = {
        save: (job: MoveJob) => {
            saved.push(JSON.stringify(job));
            current = structuredClone(job);
            return Promise.resolve();
        },
        clear: () => ((current = null), Promise.resolve()),
        /** 中断之后「重新打开页面」读出来的那份 */
        load: (): MoveJob | null => (current === null ? null : structuredClone(current)),
    };
    return { deps, log, created, sources, sourceFolders, store, saved };
}

const jobNote = (id: string, folderId: string | null, fields: Partial<JobNote> = {}): JobNote => ({
    id,
    folderId,
    trashed: false,
    newId: `new-${id}`,
    stage: 'pending',
    sourceSeq: null,
    attachments: {},
    lost: 0,
    ...fields,
});

const jobFolder = (id: string, parentId: string | null, fields: Partial<JobFolder> = {}): JobFolder => ({
    id,
    parentId,
    newId: `t-${id}`,
    trashed: false,
    sortKey: 'a0',
    createdAt: 1,
    updatedAt: 2,
    created: false,
    ...fields,
});

/** f1（体检）下面有 f2（2026）；n1 在 f1 里，n2 在 f2 里 */
const folderJobOf = (notes: JobNote[] = [jobNote('n1', 'f1'), jobNote('n2', 'f2')]): MoveJob => ({
    v: 1,
    direction: 'in',
    kind: 'folder',
    rootId: 'f1',
    folders: [jobFolder('f1', null), jobFolder('f2', 'f1')],
    notes,
    startedAt: 0,
});

const start = async (store: ReturnType<typeof world>['store'], job: MoveJob): Promise<MoveJob> => {
    await store.save(job);
    return job;
};

describe('移动一篇笔记', () => {
    it('顺序：读出、附件逐个转存、在另一侧用记录里的 id 新建，最后才删除原来的；内容原样，附件 id 换成新的', async () => {
        const { deps, log, created, store } = world();
        const stages: MoveStage[] = [];
        const job = await start(store, noteJob('in', 'n1', 'new-1', 0));
        const result = await runNoteJob(deps, job, store, (p) => stages.push(p.stage));

        expect(result).toEqual({ id: 'new-1', lostAttachments: 0, sourceRemains: false, changedElsewhere: false });
        expect(log).toEqual([
            'read n1',
            `fetch ${A1}`,
            `upload ${A1}`,
            `fetch ${A2}`,
            `upload ${A2}`,
            'create new-1',
            'purge n1',
        ]);
        expect([...new Set(stages)]).toEqual(['reading', 'attachments', 'creating', 'purging']);
        expect(created.get('new-1')).toEqual({
            folderId: null,
            note: {
                ...note(),
                doc: JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { attachmentId: B1 } }] }),
                markdown: `![](sn-attachment:${B1})\n\n[化验单](sn-attachment:${B2})`,
                attachment_ids: [B1, B2],
            },
        });
        // 做完了，记录删掉
        expect(store.load()).toBeNull();
    });

    it('记录里只有 id 和做到了哪一步：标题、正文、附件的文件名都不进去', async () => {
        const { deps, store, saved } = world();
        await runNoteJob(deps, await start(store, noteJob('in', 'n1', 'new-1', 0)), store);
        expect(saved.length).toBeGreaterThan(3);
        for (const line of saved) {
            for (const secret of ['体检报告', '摘要', '化验单', '.png']) expect(line).not.toContain(secret);
        }
    });

    it('读不到、附件传不上去、新建失败（不是中断）：原来的那篇原封未动，错误原样抛出，记录删掉', async () => {
        const failing = new Error('太大了');
        const cases: Partial<FolderMoveDeps>[] = [
            { fetchAttachment: () => Promise.reject(failing) },
            { upload: () => Promise.reject(failing) },
            { create: () => Promise.reject(failing) },
        ];
        for (const overrides of cases) {
            const { deps, log, sources, store } = world(overrides);
            await expect(runNoteJob(deps, await start(store, noteJob('in', 'n1', 'new-1', 0)), store)).rejects.toBe(
                failing,
            );
            expect(log.some((line) => line.startsWith('purge'))).toBe(false);
            expect(sources.has('n1')).toBe(true);
            expect(store.load()).toBeNull();
        }
    });

    it('新的建好了但原来的没删掉（删除被拒绝）：如实报告，两边各有一份', async () => {
        const { deps, created, store } = world({ purge: () => Promise.reject(new Error('写保护')) });
        const result = await runNoteJob(deps, await start(store, noteJob('in', 'n1', 'new-1', 0)), store);
        expect(result).toMatchObject({ id: 'new-1', sourceRemains: true, changedElsewhere: false });
        expect(created.size).toBe(1);
    });

    it('附件的文件已经不在了：笔记照样移动，那个附件在正文里留着原来的 id（显示为占位），不声明引用', async () => {
        const { deps, created, store } = world({
            fetchAttachment: (id) => Promise.resolve(id === A2 ? null : new File([id], 'a.png')),
        });
        const result = await runNoteJob(deps, await start(store, noteJob('in', 'n1', 'new-1', 0)), store);
        expect(result.lostAttachments).toBe(1);
        expect(created.get('new-1')!.note.attachment_ids).toEqual([B1]);
        expect(created.get('new-1')!.note.markdown).toBe(`![](sn-attachment:${B1})\n\n[化验单](sn-attachment:${A2})`);
    });

    it('目标一侧不能放附件：不去取文件，全部算没带过去', async () => {
        const { deps, log, created, store } = world({ upload: null });
        const result = await runNoteJob(deps, await start(store, noteJob('in', 'n1', 'new-1', 0)), store);
        expect(result.lostAttachments).toBe(2);
        expect(log.some((line) => line.startsWith('fetch'))).toBe(false);
        expect(created.get('new-1')!.note.attachment_ids).toEqual([]);
    });

    it('要移动的笔记已经不存在', async () => {
        const { deps, log, store } = world();
        await expect(
            runNoteJob(deps, await start(store, noteJob('in', 'nope', 'new-1', 0)), store),
        ).rejects.toBeInstanceOf(MoveSourceGoneError);
        expect(log).toEqual(['read nope']);
        expect(store.load()).toBeNull();
    });
});

describe('中断之后接着做', () => {
    it('转存附件时断网：停下来，记录留着；接着做时传过的附件不再传', async () => {
        let offline = true;
        const env = world();
        const upload = env.deps.upload!;
        env.deps.upload = async (file) => {
            if (offline && (await file.text()) === A2) throw new Offline();
            return upload(file);
        };
        await expect(
            runNoteJob(env.deps, await start(env.store, noteJob('in', 'n1', 'new-1', 0)), env.store),
        ).rejects.toBeInstanceOf(MoveInterruptedError);
        const left = env.store.load()!;
        expect(left.notes[0]).toMatchObject({ stage: 'pending', attachments: { [A1]: B1 } });
        expect(notesLeft(left)).toBe(1);
        expect(env.sources.has('n1')).toBe(true);

        offline = false;
        env.log.length = 0;
        const result = await runNoteJob(env.deps, left, env.store);
        expect(result).toMatchObject({ id: 'new-1', lostAttachments: 0, sourceRemains: false });
        expect(env.log).toEqual(['read n1', `fetch ${A2}`, `upload ${A2}`, 'create new-1', 'purge n1']);
        expect(env.created.get('new-1')!.note.attachment_ids).toEqual([B1, B2]);
        expect(env.store.load()).toBeNull();
    });

    it('新建发出去了、响应丢了（断网）：接着做时按 id 查到已经建好，不再建一篇，直接删原来的', async () => {
        const env = world();
        const create = env.deps.create;
        env.deps.create = async (moved, folderId, id) => {
            await create(moved, folderId, id);
            throw new Offline();
        };
        await expect(
            runNoteJob(env.deps, await start(env.store, noteJob('in', 'n1', 'new-1', 0)), env.store),
        ).rejects.toBeInstanceOf(MoveInterruptedError);
        const left = env.store.load()!;
        expect(left.notes[0]!.stage).toBe('creating');

        env.deps.create = create;
        env.log.length = 0;
        await runNoteJob(env.deps, left, env.store);
        expect(env.log).toEqual(['purge n1']);
        expect(env.created.size).toBe(1);
    });

    it('新建没到服务端就断网：接着做时查不到，从头读出再建（附件不重传）', async () => {
        const env = world();
        const create = env.deps.create;
        env.deps.create = () => Promise.reject(new Offline());
        await expect(
            runNoteJob(env.deps, await start(env.store, noteJob('in', 'n1', 'new-1', 0)), env.store),
        ).rejects.toBeInstanceOf(MoveInterruptedError);
        env.deps.create = create;
        env.log.length = 0;
        await runNoteJob(env.deps, env.store.load()!, env.store);
        expect(env.log).toEqual(['read n1', 'create new-1', 'purge n1']);
    });

    it('删除原来的时断网：接着做时删掉', async () => {
        const env = world();
        const purge = env.deps.purge;
        env.deps.purge = () => Promise.reject(new Offline());
        await expect(
            runNoteJob(env.deps, await start(env.store, noteJob('in', 'n1', 'new-1', 0)), env.store),
        ).rejects.toBeInstanceOf(MoveInterruptedError);
        expect(env.store.load()!.notes[0]!.stage).toBe('created');
        env.deps.purge = purge;
        const result = await runNoteJob(env.deps, env.store.load()!, env.store);
        expect(result.sourceRemains).toBe(false);
        expect(env.sources.has('n1')).toBe(false);
    });

    it('中断期间原来的那篇在别处改过：不删，两边各留一份，结果里说明', async () => {
        const env = world();
        env.deps.purge = () => Promise.reject(new Offline());
        await expect(
            runNoteJob(env.deps, await start(env.store, noteJob('in', 'n1', 'new-1', 0)), env.store),
        ).rejects.toBeInstanceOf(MoveInterruptedError);
        env.sources.set('n1', note({ change_seq: 9, markdown: '别处改的' }));
        env.log.length = 0;
        const result = await runNoteJob(env.deps, env.store.load()!, env.store);
        expect(result).toMatchObject({ sourceRemains: true, changedElsewhere: true });
        expect(env.log).not.toContain('purge n1');
        expect(env.sources.get('n1')!.markdown).toBe('别处改的');
    });

    it('原来在回收站里的：建好之后放进这一侧的回收站；放的时候断网也算中断', async () => {
        const env = world();
        const job = noteJob('in', 'n1', 'new-1', 0);
        job.notes[0]!.trashed = true;
        env.deps.trash = () => Promise.reject(new Offline());
        await expect(runNoteJob(env.deps, await start(env.store, job), env.store)).rejects.toBeInstanceOf(
            MoveInterruptedError,
        );
        expect(env.sources.has('n1')).toBe(true);
        env.deps.trash = (id) => (env.log.push(`trash ${id}`), Promise.resolve());
        env.log.length = 0;
        await runNoteJob(env.deps, env.store.load()!, env.store);
        expect(env.log).toEqual(['trash new-1', 'purge n1']);
    });
});

describe('移动整个文件夹', () => {
    it('先建文件夹结构，再逐篇移动，最后删除原来的文件夹', async () => {
        const { deps, log, created, sources, store } = world();
        sources.set(
            'n2',
            note({ title: '第二篇', attachment_ids: [], doc: null, markdown: '正文', format: 'markdown' }),
        );
        const progress: [number, number][] = [];
        const result = await runFolderJob(deps, await start(store, folderJobOf()), store, (done, total) =>
            progress.push([done, total]),
        );

        expect(result).toEqual({ moved: 2, lostAttachments: 0, failed: [], changedElsewhere: 0, sourceRemains: false });
        // 最外面那个放在目标一侧的最外层，不管它原来在哪个文件夹里
        expect(log.slice(0, 2)).toEqual(['folder 体检 as t-f1 in null', 'folder 2026 as t-f2 in t-f1']);
        expect(created.get('new-n1')!.folderId).toBe('t-f1');
        expect(created.get('new-n2')!.folderId).toBe('t-f2');
        expect(log.at(-1)).toBe('purge-folder f1');
        expect(log.indexOf('purge n2')).toBeLessThan(log.indexOf('purge-folder f1'));
        expect(progress.at(-1)).toEqual([2, 2]);
        expect(store.load()).toBeNull();
    });

    it('有一篇没移过去：别的照常移动，原来的文件夹不删', async () => {
        const { deps, log, sources, store } = world({
            create: (moved) => (moved.title === '第二篇' ? Promise.reject(new Error('太大')) : Promise.resolve()),
        });
        sources.set('n2', note({ title: '第二篇' }));
        const result = await runFolderJob(deps, await start(store, folderJobOf()), store);
        expect(result).toMatchObject({ moved: 1, failed: ['n2'], sourceRemains: true });
        expect(log.some((line) => line.startsWith('purge-folder'))).toBe(false);
        expect(sources.has('n2')).toBe(true);
    });

    it('列表里的笔记已经在别处被删掉：不算失败', async () => {
        const { deps, store } = world();
        const job = folderJobOf([jobNote('n1', 'f1'), jobNote('n2', 'f2'), jobNote('gone', 'f1')]);
        const result = await runFolderJob(deps, await start(store, job), store);
        // n2 不在假环境里，同样按已经不存在处理
        expect(result).toMatchObject({ moved: 1, failed: [], sourceRemains: false });
    });

    it('原来在回收站里的：笔记建好就放进回收站，文件夹等里面的笔记都到了再放', async () => {
        const { deps, log, sources, store } = world();
        sources.set('n2', note({ title: '第二篇' }));
        const job = folderJobOf([jobNote('n1', 'f1'), jobNote('n2', 'f2', { trashed: true })]);
        job.folders[1]!.trashed = true;
        await runFolderJob(deps, await start(store, job), store);
        expect(log.indexOf('trash new-n2')).toBeGreaterThan(log.indexOf('create new-n2'));
        expect(log.indexOf('trash-folder t-f2')).toBeGreaterThan(log.indexOf('purge n2'));
        expect(log.indexOf('trash-folder t-f2')).toBeLessThan(log.indexOf('purge-folder f1'));
    });

    it('移到一半断网：停下来；接着做时已经建好的文件夹不再建，移过的笔记不再动，从中断的那篇接着', async () => {
        const env = world();
        env.sources.set('n2', note({ title: '第二篇', attachment_ids: [] }));
        const read = env.deps.read;
        env.deps.read = (id) => (id === 'n2' ? Promise.reject(new Offline()) : read(id));
        await expect(runFolderJob(env.deps, await start(env.store, folderJobOf()), env.store)).rejects.toBeInstanceOf(
            MoveInterruptedError,
        );
        const left = env.store.load()!;
        expect(left.folders.every((folder) => folder.created)).toBe(true);
        expect(left.notes.map((item) => item.stage)).toEqual(['done', 'pending']);
        expect(notesLeft(left)).toBe(1);

        env.deps.read = read;
        env.log.length = 0;
        const progress: [number, number][] = [];
        const result = await runFolderJob(env.deps, left, env.store, (done, total) => progress.push([done, total]));
        expect(result).toMatchObject({ moved: 2, failed: [], sourceRemains: false });
        expect(env.log).toEqual(['read n2', 'create new-n2', 'purge n2', 'purge-folder f1']);
        expect(progress).toEqual([
            [1, 2],
            [2, 2],
        ]);
    });

    it('中断期间别处往原来的文件夹里放了一篇：笔记照样移完，原来的文件夹不删（不然那篇会被一起彻底删除）', async () => {
        const env = world();
        env.sources.set('n2', note({ title: '第二篇', attachment_ids: [] }));
        env.deps.purgeFolder = () => Promise.reject(new Offline());
        await expect(runFolderJob(env.deps, await start(env.store, folderJobOf()), env.store)).rejects.toBeInstanceOf(
            MoveInterruptedError,
        );
        expect(notesLeft(env.store.load()!)).toBe(0);
        env.sources.set('n3', note({ title: '别处新加的' }));
        env.deps.purgeFolder = (id) => (env.log.push(`purge-folder ${id}`), Promise.resolve());
        const result = await runFolderJob(env.deps, env.store.load()!, env.store);
        expect(result).toMatchObject({ moved: 2, sourceRemains: true });
        expect(env.log).not.toContain('purge-folder f1');
        expect(env.sources.has('n3')).toBe(true);
        expect(env.store.load()).toBeNull();
    });

    it('中断期间下面的一个文件夹在别处被删了：不建它，它里面剩下的笔记放进最上面那个', async () => {
        const env = world();
        env.sources.set('n2', note({ title: '第二篇', attachment_ids: [] }));
        env.sourceFolders.delete('f2');
        await runFolderJob(env.deps, await start(env.store, folderJobOf()), env.store);
        expect(env.log).not.toContain('folder 2026 as t-f2 in t-f1');
        expect(env.created.get('new-n2')!.folderId).toBe('t-f1');
    });
});
