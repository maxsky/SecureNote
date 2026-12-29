// 文件夹栏的视图模型：树、选中项、新建、改名、移动、删除。
//
// 移动有两种做法：桌面拖拽（drop），移动端在菜单里选「移到…」（moveDialog）和上移下移。
import { storeToRefs } from 'pinia';
import { computed, reactive } from 'vue';
import { describeChangeError } from '../../notes/core/change-error';
import { useLibrarySpace } from '../../notes/core/space';
import { LIBRARY_TEXT } from '../../notes/core/texts';
import { useLibraryNav } from '../../notes/core/useLibraryNav';
import { useZoneMoveEntry } from '../../notes/core/useZoneMove';
import { useConfirm } from '../../shell/core/confirm';
import type { MenuAction } from '../../shell/core/menu';
import { useNotify } from '../../shell/core/notify';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { type DropPosition, moveTargets, pathOf, planDrop, planMoveInto, planReorder } from './folder-tree';

const MAX_NAME_CHARS = 200;

/** 左栏里不是文件夹的两行：「最新」，和树的根「我的文件夹」。真的文件夹的键是 UUID，不会重名 */
export const RECENT_KEY = 'recent';
export const ROOT_KEY = 'root';

/** 新建和改名共用的输入框。 */
interface NameDialog {
    show: boolean;
    mode: 'create' | 'rename';
    /** 新建时是上级文件夹（null 表示最外层）；改名时是被改的文件夹 */
    targetId: string | null;
    value: string;
    error: string | null;
    submitting: boolean;
}

/** 「移到…」的选择。 */
interface MoveDialog {
    show: boolean;
    /** 被移动的文件夹 */
    folderId: string | null;
    submitting: boolean;
}

export function validateFolderName(name: string): string | null {
    if (name.trim() === '') return LIBRARY_TEXT.folders.nameRequired;
    if ([...name].length > MAX_NAME_CHARS) return LIBRARY_TEXT.folders.nameTooLong;
    return null;
}

export function useFolderPane() {
    const space = useLibrarySpace();
    const store = space.useFolders();
    const { tree, folders } = storeToRefs(store);
    const nav = useLibraryNav();
    const notify = useNotify();
    const confirm = useConfirm();
    const text = LIBRARY_TEXT;
    const zoneMove = useZoneMoveEntry();

    /** 展开了哪些文件夹。根单独记：它默认是展开的 */
    const expandedFolders = space.remember<string[]>('sn-expanded-folders', []);
    const rootExpanded = space.remember<boolean>('sn-root-expanded', true);
    const expandedKeys = computed({
        get: () => (rootExpanded.value ? [ROOT_KEY, ...expandedFolders.value] : expandedFolders.value),
        set: (keys: string[]) => {
            rootExpanded.value = keys.includes(ROOT_KEY);
            expandedFolders.value = keys.filter((key) => key !== ROOT_KEY);
        },
    });
    /** 左栏的树：「最新」（私密笔记本没有）；「我的文件夹」，下面是最外层的文件夹 */
    const paneTree = computed(() => [
        ...(nav.openRecent ? [{ key: RECENT_KEY, label: text.recent }] : []),
        { key: ROOT_KEY, label: text.root, children: tree.value.length > 0 ? tree.value : undefined },
    ]);
    const searching = computed(() => nav.searchKeyword.value !== null);
    const selectedKeys = computed(() => {
        if (searching.value) return [];
        return [nav.recent.value ? RECENT_KEY : (nav.folderId.value ?? ROOT_KEY)];
    });

    const dialog = reactive<NameDialog>({
        show: false,
        mode: 'create',
        targetId: null,
        value: '',
        error: null,
        submitting: false,
    });
    const dialogTitle = computed(() =>
        dialog.mode === 'rename'
            ? text.folders.rename
            : dialog.targetId === null
              ? text.folders.create
              : text.folders.createChild,
    );

    function startCreate(parentId: string | null): void {
        Object.assign(dialog, { show: true, mode: 'create', targetId: parentId, value: '', error: null });
    }

    function startRename(id: string): void {
        const folder = store.byId.get(id);
        if (!folder) return;
        Object.assign(dialog, { show: true, mode: 'rename', targetId: id, value: folder.name, error: null });
    }

    async function submitName(): Promise<void> {
        if (dialog.submitting) return;
        dialog.error = validateFolderName(dialog.value);
        if (dialog.error) return;
        dialog.submitting = true;
        try {
            if (dialog.mode === 'rename' && dialog.targetId !== null) {
                await store.rename(dialog.targetId, dialog.value);
            } else {
                const created = await store.create(dialog.value, dialog.targetId);
                // 把它所在的那一层展开，否则看不到新建的那个
                expand(created.parent_id);
                if (created.parent_id !== dialog.targetId) notify.info(text.folders.adjusted);
            }
            dialog.show = false;
        } catch (error) {
            dialog.error = describeChangeError(space, error);
        } finally {
            dialog.submitting = false;
        }
    }

    async function remove(id: string): Promise<void> {
        const folder = store.byId.get(id);
        if (!folder) return;
        const agreed = await confirm({
            title: text.folders.removeTitle,
            message: text.folders.removeMessage(folder.name),
            confirmText: text.folders.remove,
            danger: true,
        });
        if (!agreed) return;
        // 当前选中的文件夹如果在被删的那一支里，删完之后回到最外层
        const selected = nav.folderId.value;
        const affectsSelection = selected !== null && pathOf(folders.value, selected).some((item) => item.id === id);
        try {
            await store.trash(id);
            notify.success(text.folders.removed);
            if (affectsSelection) await nav.openFolder(null);
        } catch (error) {
            notify.error(describeChangeError(space, error));
        }
    }

    function expand(parentId: string | null): void {
        const key = parentId ?? ROOT_KEY;
        if (!expandedKeys.value.includes(key)) expandedKeys.value = [...expandedKeys.value, key];
    }

    function rejectPlan(reason: 'cycle' | 'too_deep' | 'unknown'): void {
        if (reason === 'cycle') notify.error(text.folders.dropCycle);
        else if (reason === 'too_deep') notify.error(text.folders.dropTooDeep);
    }

    /** 把一个文件夹拖到另一个的前面、后面或里面。 */
    async function drop(dragId: string, targetId: string, position: DropPosition): Promise<void> {
        // 「最新」和根自己不能拖；拖到根上就是放到最外层
        if (dragId === ROOT_KEY || dragId === RECENT_KEY || targetId === RECENT_KEY) return;
        if (targetId === ROOT_KEY) {
            await moveTo(dragId, null);
            return;
        }
        const plan = planDrop(folders.value, dragId, targetId, position);
        if (!plan.ok) {
            rejectPlan(plan.reason);
            return;
        }
        try {
            // 排序方式不是「自定义」时调整同级的顺序：先把看到的顺序记下来，再改成「自定义」
            const preferences = usePreferencesStore();
            if (preferences.preferences.folder_sort !== 'manual' && position !== 'inside') {
                const dragged = store.byId.get(dragId);
                if (!dragged) return;
                const steps = planReorder(store.childrenOf(plan.parentId), dragged, targetId, position, plan.parentId);
                // 一个一个写：同一层通常没几个文件夹。界面此刻还按原来的方式排，写的过程中顺序不会跳
                for (const step of steps) await store.move(step.id, step.parentId, step.sortKey);
                await preferences.update({ folder_sort: 'manual' });
                notify.info(text.folders.switchedToCustom);
                return;
            }
            const result = await store.move(dragId, plan.parentId, plan.sortKey);
            if (result.adjusted) notify.info(text.folders.adjusted);
            expand(plan.parentId);
        } catch (error) {
            notify.error(describeChangeError(space, error));
            // 界面上可能已经显示了拖放后的位置，以服务端为准重新加载
            await store.load().catch(() => undefined);
        }
    }

    // ---------------------------------------------------------------- 不能拖拽时的移动

    /** 同一层里的位置：上移下移用 */
    function siblingsOf(id: string) {
        const folder = store.byId.get(id);
        const siblings = folder ? store.childrenOf(folder.parent_id) : [];
        return { siblings, index: siblings.findIndex((item) => item.id === id) };
    }

    /** 和同一层里的上一个或下一个换位置。排序方式不是「自定义」时，和拖拽一样先改成「自定义」 */
    async function shift(id: string, by: -1 | 1): Promise<void> {
        const { siblings, index } = siblingsOf(id);
        const neighbor = siblings[index + by];
        if (index < 0 || !neighbor) return;
        await drop(id, neighbor.id, by < 0 ? 'before' : 'after');
    }

    const moveDialog = reactive<MoveDialog>({ show: false, folderId: null, submitting: false });

    function startMove(id: string): void {
        if (!store.byId.has(id)) return;
        Object.assign(moveDialog, { show: true, folderId: id, submitting: false });
    }

    /** 把文件夹放进 parentId 下面（null 是最外层），排在最后。成功（或者本来就在那里）返回 true */
    async function moveTo(id: string, parentId: string | null): Promise<boolean> {
        const folder = store.byId.get(id);
        if (!folder) return false;
        if (folder.parent_id === parentId) return true;
        const plan = planMoveInto(folders.value, id, parentId);
        if (!plan.ok) {
            rejectPlan(plan.reason);
            return false;
        }
        try {
            const result = await store.move(id, plan.parentId, plan.sortKey);
            notify.success(result.adjusted ? text.folders.adjusted : text.folders.moved);
            expand(plan.parentId);
            return true;
        } catch (error) {
            notify.error(describeChangeError(space, error));
            await store.load().catch(() => undefined);
            return false;
        }
    }

    async function submitMove(parentId: string | null): Promise<void> {
        if (moveDialog.submitting || moveDialog.folderId === null) return;
        moveDialog.submitting = true;
        try {
            if (await moveTo(moveDialog.folderId, parentId)) moveDialog.show = false;
        } finally {
            moveDialog.submitting = false;
        }
    }

    // ---------------------------------------------------------------- 菜单

    /**
     * 一个文件夹的菜单项。reorder：加上「移到…」和上移下移（不能拖拽的地方用）；
     * 已经在最上面、最下面时没有对应的那一项。
     */
    function folderActions(id: string, options: { reorder?: boolean } = {}): MenuAction[] {
        const actions: MenuAction[] = [
            { key: 'child', label: text.folders.createChild, icon: 'lucide:folder-plus', run: () => startCreate(id) },
            { key: 'rename', label: text.folders.rename, icon: 'lucide:pencil', run: () => startRename(id) },
        ];
        if (options.reorder) {
            const { siblings, index } = siblingsOf(id);
            actions.push({
                key: 'move',
                label: text.folders.moveTo,
                icon: 'lucide:folder-input',
                run: () => startMove(id),
            });
            if (index > 0) {
                actions.push({
                    key: 'up',
                    label: text.folders.moveUp,
                    icon: 'lucide:arrow-up',
                    run: () => shift(id, -1),
                });
            }
            if (index >= 0 && index < siblings.length - 1) {
                actions.push({
                    key: 'down',
                    label: text.folders.moveDown,
                    icon: 'lucide:arrow-down',
                    run: () => shift(id, 1),
                });
            }
        }
        // 移入私密笔记本，或者（在私密笔记本里）移出到普通区。实例没有私密笔记本时没有这一项
        if (zoneMove.available.value) {
            actions.push({
                key: 'zone',
                label: zoneMove.label,
                icon: zoneMove.direction === 'in' ? 'lucide:lock-keyhole' : 'lucide:lock-keyhole-open',
                run: () => zoneMove.requestFolder(id, store.byId.get(id)?.name ?? ''),
            });
        }
        actions.push({
            key: 'remove',
            label: text.folders.remove,
            icon: 'lucide:trash-2',
            danger: true,
            run: () => remove(id),
        });
        return actions;
    }

    return {
        text,
        tree: paneTree,
        selectedKeys,
        expandedKeys,
        select: (key: string) =>
            key === RECENT_KEY && nav.openRecent ? nav.openRecent() : nav.openFolder(key === ROOT_KEY ? null : key),
        dialog,
        dialogTitle,
        startCreate,
        startRename,
        submitName,
        remove,
        drop,
        folderActions,
        moveDialog,
        startMove,
        submitMove,
        moveTo,
        moveUp: (id: string) => shift(id, -1),
        moveDown: (id: string) => shift(id, 1),
        /** 「移到…」可以选的位置 */
        moveTargets: computed(() =>
            moveDialog.folderId === null
                ? []
                : moveTargets(folders.value, tree.value, moveDialog.folderId, text.folders.moveRoot),
        ),
    };
}
