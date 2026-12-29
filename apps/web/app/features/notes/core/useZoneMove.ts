// 「移入私密笔记本」「移出到普通区」的视图模型（docs/09-sync-protocol.md 第 9 节，docs/05-threat-model.md 第 6 节）。
//
// 一个对话框走完三步：确认（写明明文还会留在哪里）→ 进行中（进度）→ 结果。
// 结果要如实说：没带过去的附件、没移过去的笔记、原来的那份还在。全都顺利时不用再点一次，直接提示一句。
//
// 上次没做完的移动（中途关掉了页面、断了网、私密笔记本被上锁）：私密笔记本一解锁就问一句（D44），
// 写明上次移的是什么、还剩几篇。「继续」接着做，「放弃」删掉记录、不再提示；关掉对话框的话下次还会问。
//
// 主界面创建一份（provideZoneMove），文件夹栏和列表栏的右键菜单各自拿到入口（useZoneMoveEntry）。
// 往哪边移、能不能移、怎么移，都问当前空间的 crossing，这里不区分普通区和私密笔记本。
import { computed, inject, type InjectionKey, provide, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { backupsGateway } from '../../backups/core/backups.gateway';
import { ReauthCancelledError, type ReauthGuard } from '../../settings/core/reauth';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { ROUTE } from '../../shell/core/navigation';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { currentLocale } from '../../../utils/helper/locale';
import { useLibrarySpace } from './space';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';
import { type PendingMove, ZoneNotReadyError, zonePort } from './zone-crossing';
import type { FolderMoveResult, MoveResult } from './zone-move';
import { backupsPurgeMark, moveLockHeld } from './zone-move-job';

export interface ZoneMoveLine {
    type: 'success' | 'warning' | 'error';
    text: string;
}

/** 顺带删除全部备份的结果。none：没有要求删。kept：没删成，带着原因 */
export type BackupsOutcome = 'none' | 'purged' | { kept: string };

/**
 * 问「接着做吗」时的那句：上次移的是什么（方向、笔记还是文件夹、有没有名称，各写整句），再说还剩多少。
 * 两句都是整句，中文直接接上，英文隔一个空格
 */
export function describePendingMove(pending: PendingMove): string {
    const text = LIBRARY_TEXT.zone;
    const side = text[pending.direction];
    const opening = pending.kind === 'folder' ? side.resumeFolder(pending.name) : side.resumeNote(pending.name);
    const rest = pending.left > 0 ? text.resumeLeft(pending.left) : text.resumeOnlyFolder;
    return [opening, rest].join(currentLocale === 'zh-CN' ? '' : ' ');
}

/**
 * 把移动的结果写成几行给人看的话。全是 success 的话不用单独确认。
 */
export function summarizeMove(
    direction: 'in' | 'out',
    outcome: { note: MoveResult } | { folder: FolderMoveResult },
    backups: BackupsOutcome = 'none',
): ZoneMoveLine[] {
    const text = LIBRARY_TEXT.zone;
    const side = text[direction];
    const lines: ZoneMoveLine[] = [];
    let lost: number;
    if ('note' in outcome) {
        lines.push({ type: 'success', text: side.movedNote });
        lost = outcome.note.lostAttachments;
        // 中断期间在别处改过：原来的那份故意没删，删了会丢掉那些修改
        if (outcome.note.changedElsewhere) lines.push({ type: 'warning', text: side.changedElsewhere(1) });
        // 移入时这意味着明文还在：一定要让用户看到
        else if (outcome.note.sourceRemains) lines.push({ type: 'error', text: side.sourceRemains });
    } else {
        const { moved, failed, sourceRemains, changedElsewhere } = outcome.folder;
        lines.push({ type: 'success', text: side.movedFolder(moved) });
        lost = outcome.folder.lostAttachments;
        if (changedElsewhere > 0) lines.push({ type: 'warning', text: side.changedElsewhere(changedElsewhere) });
        if (failed.length > 0) lines.push({ type: 'error', text: text.failedNotes(failed.length) });
        else if (changedElsewhere > 0 && sourceRemains) lines.push({ type: 'warning', text: text.folderRemains });
        else if (sourceRemains) lines.push({ type: 'error', text: `${side.sourceRemains}${text.folderRemains}` });
    }
    if (lost > 0) lines.push({ type: 'warning', text: text.lostAttachments(lost) });
    if (backups === 'purged') lines.push({ type: 'success', text: side.backupsPurged });
    else if (backups !== 'none') lines.push({ type: 'warning', text: side.backupsKept(backups.kept) });
    return lines;
}

interface ZoneMoveState {
    show: boolean;
    /** resume：问要不要接着做上次没做完的移动 */
    phase: 'confirm' | 'resume' | 'running' | 'done';
    kind: 'note' | 'folder';
    id: string;
    /** 笔记的标题或者文件夹的名称 */
    name: string;
    /** 有备份可删（实例启用了附件，并且现在有备份） */
    canPurgeBackups: boolean;
    purgeBackups: boolean;
    progress: string;
    /** 0–100。还不知道总数时为 null */
    percentage: number | null;
    lines: ZoneMoveLine[];
    /** 上次没做完的那次移动（phase 是 resume 时） */
    pending: PendingMove | null;
    /** 上次移入时选了删除全部备份、还没删（phase 是 resume 时） */
    pendingPurge: boolean;
}

const isInterrupted = (error: unknown): boolean => error instanceof Error && error.name === 'MoveInterruptedError';

/** 把移动时出的错写成一句话。按名字认错误，不引用 zone-move.ts 里的类：它带着导入导出的代码，移动时才加载 */
function describeMoveError(error: unknown, direction: 'in' | 'out'): string {
    const text = LIBRARY_TEXT.zone;
    if (error instanceof Error && error.name === 'MoveSourceGoneError') return text.gone;
    if (isInterrupted(error)) return text[direction].interrupted;
    if (error instanceof Error && error.name === 'ZoneMoveBusyError') return text.busy;
    if (error instanceof ZoneNotReadyError) return text.needUnlock;
    return text.failed(describeCommonError(error));
}

function createZoneMove() {
    const text = LIBRARY_TEXT.zone;
    const space = useLibrarySpace();
    const { crossing } = space;
    const side = text[crossing.direction];
    const notes = space.useNotes();
    const folders = space.useFolders();
    const instance = useInstanceStore();
    const nav = useLibraryNav();
    const router = useRouter();
    const notify = useNotify();
    const confirm = useConfirm();
    /**
     * 删除全部备份要求最近再次验证过身份。再次验证的那一套（对话框、口令派生、Passkey）
     * 由对话框挂载时接上来（useZoneMoveDialog.ts），主界面的首屏不用为它多下载东西
     */
    let guard: ReauthGuard = (action) => action();
    /** 用过一次之后对话框就一直挂着 */
    const opened = ref(false);

    const state = reactive<ZoneMoveState>({
        show: false,
        phase: 'confirm',
        kind: 'note',
        id: '',
        name: '',
        canPurgeBackups: false,
        purgeBackups: false,
        progress: '',
        percentage: null,
        lines: [],
        pending: null,
        pendingPurge: false,
    });

    /**
     * 上次没做完的移动：私密笔记本解锁着、有记录、别的标签页没在移动时，问一句。
     * 有对话框开着时不打扰（下次解锁、或者再进这个页面时还会问）
     */
    async function offerResume(): Promise<boolean> {
        const port = zonePort();
        if (state.show || !port?.ready()) return false;
        const pending = await port.pending().catch(() => null);
        if (!pending || state.show || (await moveLockHeld())) return false;
        const pendingPurge = await backupsPurgeMark.get().catch(() => false);
        opened.value = true;
        Object.assign(state, {
            show: true,
            phase: 'resume',
            kind: pending.kind,
            id: '',
            name: pending.name,
            canPurgeBackups: false,
            purgeBackups: false,
            progress: '',
            percentage: null,
            lines: [],
            pending,
            pendingPurge,
        });
        return true;
    }

    // 私密笔记本登记好、解锁之后（包括进这个页面时已经解锁着）问一句
    watch(
        () => zonePort()?.ready() ?? false,
        (unlocked) => {
            if (unlocked) void offerResume();
        },
        { immediate: true },
    );

    /** 从右键菜单进来：另一侧没准备好时带用户过去，否则打开确认框。 */
    async function request(kind: 'note' | 'folder', id: string, name: string): Promise<void> {
        if (state.show) return;
        if (!crossing.ready()) {
            const go = await confirm({
                title: text.needUnlockTitle,
                message: text.needUnlock,
                confirmText: text.goUnlock,
            });
            if (go) await router.push({ name: ROUTE.vault });
            return;
        }
        // 上次的还没做完：先问那一次，不同时开始新的
        if (await offerResume()) return;
        opened.value = true;
        Object.assign(state, {
            show: true,
            phase: 'confirm',
            kind,
            id,
            name,
            canPurgeBackups: false,
            purgeBackups: false,
            progress: '',
            percentage: null,
            lines: [],
            pending: null,
            pendingPurge: false,
        });
        // 「同时删除现有的全部备份」只在移入、实例启用了附件、并且真的有备份时才提供
        if (crossing.direction === 'in' && instance.hasCapability('attachments')) {
            backupsGateway.list().then(
                (list) => {
                    if (state.show && state.id === id && state.phase === 'confirm') {
                        state.canPurgeBackups = list.backups.length > 0;
                    }
                },
                () => undefined,
            );
        }
    }

    /**
     * 开始之前让编辑栏停手：打开着的那篇如果在要移动的范围里，先尽量存上、不再编辑。
     * 不这样做的话，原件删除之后编辑栏会以为它「在别处被删了」，把手上的内容另存成一篇新的。
     * 返回 false 表示它还有存不上的改动，这次先不移。
     */
    async function settleEditor(): Promise<boolean> {
        const openId = nav.noteId.value;
        if (openId === null || (state.kind === 'note' && openId !== state.id)) return true;
        await space.openNotes.closeAll(true);
        const unsaved = await space.drafts.get(openId).catch(() => null);
        await nav.closeNote();
        return unsaved === null;
    }

    /** 删除全部备份。不管删没删成，都清掉「还没删」的标记：结果会写给用户看 */
    async function purgeBackups(): Promise<BackupsOutcome> {
        try {
            await guard(() => backupsGateway.removeAll());
            return 'purged';
        } catch (error) {
            return {
                kept: error instanceof ReauthCancelledError ? side.backupsKeptCancelled : describeCommonError(error),
            };
        } finally {
            await backupsPurgeMark.clear().catch(() => undefined);
        }
    }

    /** 移完之后：正在看的文件夹或笔记被移走了就离开它；全都顺利时只提示一句，否则显示结果 */
    async function finish(lines: ZoneMoveLine[]): Promise<void> {
        const folderId = nav.folderId.value;
        if (folderId !== null && !folders.byId.has(folderId)) await nav.openFolder(null);
        else if (nav.noteId.value !== null && !notes.find(nav.noteId.value)) await nav.closeNote();

        if (lines.every((line) => line.type === 'success')) {
            state.show = false;
            notify.success(lines.map((line) => line.text).join('；'));
        } else {
            Object.assign(state, { phase: 'done', lines });
        }
    }

    /** 接着做上次没做完的那次移动 */
    async function resume(): Promise<void> {
        const port = zonePort();
        if (state.phase !== 'resume' || !port) return;
        Object.assign(state, { phase: 'running', progress: text.preparing, percentage: null });
        let lines: ZoneMoveLine[];
        try {
            // 打开着的笔记可能就在要移的范围里：先存上、关掉，免得原件删除后编辑栏把它另存成一篇新的
            await space.openNotes.closeAll(true);
            if (nav.noteId.value !== null) await nav.closeNote();
            const outcome = await port.resume({
                note: (progress) => {
                    state.progress = text.stage[progress.stage](progress.done, progress.total);
                    state.percentage = null;
                },
                folder: (done, total) => {
                    state.progress = text.folderProgress(done, total);
                    state.percentage = total > 0 ? Math.round((done / total) * 100) : 100;
                },
            });
            // 上次移入时选了删除全部备份：做完了才删（照样要再次验证）
            const backups =
                outcome && (await backupsPurgeMark.get().catch(() => false)) ? await purgeBackups() : 'none';
            // 记录已经没有了：别的标签页刚做完
            lines = outcome
                ? summarizeMove(outcome.direction, outcome, backups)
                : [{ type: 'success', text: text.resumed }];
        } catch (error) {
            const direction = state.pending?.direction ?? crossing.direction;
            lines = [{ type: 'error', text: describeMoveError(error, direction) }];
            if (isInterrupted(error) && state.pendingPurge)
                lines.push({ type: 'warning', text: text.in.backupsPending });
        }
        await finish(lines);
    }

    /** 放弃上次没做完的移动：删掉记录，不再问 */
    async function discard(): Promise<void> {
        if (state.phase !== 'resume') return;
        state.show = false;
        const purge = state.pendingPurge;
        await zonePort()
            ?.discard()
            .catch(() => undefined);
        // 上次移入时选了删除全部备份：放弃了就不会再删，说一声
        if (purge) {
            await backupsPurgeMark.clear().catch(() => undefined);
            notify.error(text.in.discardBackups);
        }
    }

    async function run(): Promise<void> {
        if (state.phase === 'resume') return resume();
        if (state.phase !== 'confirm') return;
        Object.assign(state, { phase: 'running', progress: text.preparing, percentage: null });
        // 选了删除全部备份：先记下，中途断了的话接着做完时再删（2026-12-08 安全自查）
        if (state.purgeBackups) await backupsPurgeMark.set().catch(() => undefined);
        let lines: ZoneMoveLine[];
        try {
            if (!(await settleEditor())) {
                lines = [{ type: 'error', text: text.unsaved }];
            } else if (state.kind === 'note') {
                const result = await crossing.moveNote(state.id, (progress) => {
                    state.progress = text.stage[progress.stage](progress.done, progress.total);
                    state.percentage = null;
                });
                lines = summarizeMove(
                    crossing.direction,
                    { note: result },
                    state.purgeBackups ? await purgeBackups() : 'none',
                );
            } else {
                const result = await crossing.moveFolder(state.id, (done, total) => {
                    state.progress = text.folderProgress(done, total);
                    state.percentage = total > 0 ? Math.round((done / total) * 100) : 100;
                });
                lines = summarizeMove(
                    crossing.direction,
                    { folder: result },
                    state.purgeBackups ? await purgeBackups() : 'none',
                );
            }
        } catch (error) {
            lines = [{ type: 'error', text: describeMoveError(error, crossing.direction) }];
            if (isInterrupted(error) && state.purgeBackups) {
                // 中断了：标记留着，接着做完时再删
                lines.push({ type: 'warning', text: side.backupsPending });
            } else if (state.purgeBackups) {
                await backupsPurgeMark.clear().catch(() => undefined);
            }
        }
        // 没开始就停了（编辑栏有没存上的改动）：不会接着做，也就不会删
        if (state.purgeBackups && lines.some((line) => line.text === text.unsaved)) {
            await backupsPurgeMark.clear().catch(() => undefined);
        }
        await finish(lines);
    }

    /** 关掉对话框。正在移动时关不掉：中途停下只会留下两边各一份。问「接着做吗」时关掉，下次还会问 */
    function close(): void {
        if (state.phase !== 'running') state.show = false;
    }

    /** 左边那个按钮：确认时是「取消」，问「接着做吗」时是「放弃」 */
    function cancel(): void {
        if (state.phase === 'resume') void discard();
        else close();
    }

    const isFolder = computed(() => state.kind === 'folder');
    /** 问「接着做吗」时用那次移动的方向说话 */
    const pendingSide = computed(() => text[state.pending?.direction ?? crossing.direction]);
    return {
        text,
        side,
        state,
        direction: crossing.direction,
        available: computed(() => crossing.available()),
        title: computed(() =>
            state.phase === 'resume' ? text.resumeTitle : isFolder.value ? side.folderTitle : side.noteTitle,
        ),
        confirmText: computed(() => (state.phase === 'resume' ? text.resumeConfirm : side.confirm)),
        cancelText: computed(() => (state.phase === 'resume' ? text.resumeDiscard : text.cancel)),
        /** 确认框里的几段话 */
        messages: computed(() =>
            state.phase === 'resume' && state.pending
                ? [
                      describePendingMove(state.pending),
                      state.pendingPurge ? pendingSide.value.resumeBackups : '',
                      pendingSide.value.discardHint,
                  ].filter((line) => line !== '')
                : [
                      isFolder.value ? side.folder(state.name) : side.note(state.name),
                      side.residue,
                      isFolder.value ? side.folderShares : side.noteShares,
                      isFolder.value ? text.trashedGoAlong : '',
                  ].filter((line) => line !== ''),
        ),
        request,
        run,
        close,
        cancel,
        opened,
        /** 由对话框调用：之后需要再次验证的操作都经过它 */
        attachGuard(next: ReauthGuard): void {
            guard = next;
        },
    };
}

export type ZoneMove = ReturnType<typeof createZoneMove>;

const ZONE_MOVE_KEY: InjectionKey<ZoneMove> = Symbol('securenote:zone-move');

/** 由主界面调用一次：它下面的文件夹栏、列表栏和对话框共用这一份。 */
export function provideZoneMove(): ZoneMove {
    const move = createZoneMove();
    provide(ZONE_MOVE_KEY, move);
    return move;
}

/** 对话框用。 */
export function useZoneMove(): ZoneMove {
    const move = inject(ZONE_MOVE_KEY, null);
    if (!move) throw new Error('useZoneMove() must be called inside the library layout');
    return move;
}

/** 右键菜单里的入口。主界面没有提供（例如还没有这个功能的那套界面）时不显示。 */
export function useZoneMoveEntry() {
    const move = inject(ZONE_MOVE_KEY, null);
    return {
        available: computed(() => move !== null && move.available.value),
        direction: move?.direction ?? 'in',
        label: move?.side.menu ?? '',
        requestNote: (id: string, title: string) => void move?.request('note', id, title),
        requestFolder: (id: string, name: string) => void move?.request('folder', id, name),
    };
}
