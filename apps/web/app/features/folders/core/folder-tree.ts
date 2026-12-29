// 文件夹树的纯逻辑：把平铺的列表组织成树、计算拖放之后的位置。不依赖 Vue，方便单独测试。
import type { Folder } from '@securenote/api-contract';
import { compareBySortKey, keyBetween } from '../../../utils/helper/sort-key';

/** 文件夹层级的深度上限，与服务端一致（docs/08-data-model.md 第 12 节）。 */
export const MAX_FOLDER_DEPTH = 16;

/**
 * 树上的一个节点。字段名是两套界面库的树形组件都认的那几个。
 * 最后的索引签名是为了能直接交给界面库：它们的节点类型允许带任意的附加字段。
 */
export type FolderNode = {
    key: string;
    label: string;
    children?: FolderNode[];
    [extra: string]: unknown;
};

/** 某个文件夹下面的直接子文件夹，按排序键排好。parentId 为 null 表示根下。 */
export function childrenOf(folders: readonly Folder[], parentId: string | null): Folder[] {
    return folders.filter((folder) => folder.parent_id === parentId).sort(compareBySortKey);
}

/**
 * 把平铺的文件夹列表组织成树。上级不在列表里的（数据不一致时）当作在根下，不让它们消失。
 * compare 是同级之间怎么排，不传时按手动拖出来的顺序。
 */
export function buildTree(
    folders: readonly Folder[],
    compare: (a: Folder, b: Folder) => number = compareBySortKey,
): FolderNode[] {
    const ids = new Set(folders.map((folder) => folder.id));
    const byParent = new Map<string | null, Folder[]>();
    for (const folder of folders) {
        const parent = folder.parent_id !== null && ids.has(folder.parent_id) ? folder.parent_id : null;
        const siblings = byParent.get(parent);
        if (siblings) siblings.push(folder);
        else byParent.set(parent, [folder]);
    }
    const build = (parentId: string | null, depth: number): FolderNode[] =>
        (byParent.get(parentId) ?? []).sort(compare).map((folder) => {
            // 层数异常时（成环的坏数据）不再往下展开
            const children = depth < MAX_FOLDER_DEPTH * 2 ? build(folder.id, depth + 1) : [];
            return { key: folder.id, label: folder.name, ...(children.length > 0 ? { children } : {}) };
        });
    return build(null, 0);
}

/** 从根到这个文件夹的路径（含它自己）。文件夹不存在时是空数组。 */
export function pathOf(folders: readonly Folder[], id: string): Folder[] {
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const path: Folder[] = [];
    let current = byId.get(id);
    while (current && path.length <= MAX_FOLDER_DEPTH * 2) {
        path.unshift(current);
        current = current.parent_id === null ? undefined : byId.get(current.parent_id);
    }
    return path;
}

/** 以这个文件夹为根的子树有几层（只有它自己时是 1）。 */
export function subtreeHeight(folders: readonly Folder[], id: string, depth = 0): number {
    if (depth > MAX_FOLDER_DEPTH * 2) return 1;
    const below = folders.filter((folder) => folder.parent_id === id);
    return 1 + Math.max(0, ...below.map((folder) => subtreeHeight(folders, folder.id, depth + 1)));
}

/** 排在某个上级的最后一个位置用的排序键。 */
export function sortKeyAtEnd(folders: readonly Folder[], parentId: string | null): string {
    const siblings = childrenOf(folders, parentId);
    return keyBetween(siblings.at(-1)?.sort_key ?? null, null);
}

/** 拖放的落点：放到某个节点的前面、后面，或者里面。 */
export type DropPosition = 'before' | 'after' | 'inside';

export type DropPlan =
    { ok: true; parentId: string | null; sortKey: string } | { ok: false; reason: 'cycle' | 'too_deep' | 'unknown' };

/**
 * 算出把 dragId 拖到 targetId 的前面、后面或里面之后，它的上级和排序键。
 * 会成环（拖到自己的后代下面）或层级太深时不允许。服务端还会再检查一遍，这里是为了不发出注定被拒绝的请求。
 */
export function planDrop(
    folders: readonly Folder[],
    dragId: string,
    targetId: string,
    position: DropPosition,
): DropPlan {
    const target = folders.find((folder) => folder.id === targetId);
    if (!target || dragId === targetId || !folders.some((folder) => folder.id === dragId)) {
        return { ok: false, reason: 'unknown' };
    }
    const parentId = position === 'inside' ? target.id : target.parent_id;

    if (parentId !== null) {
        const path = pathOf(folders, parentId);
        if (path.some((folder) => folder.id === dragId)) return { ok: false, reason: 'cycle' };
        if (path.length + subtreeHeight(folders, dragId) > MAX_FOLDER_DEPTH) return { ok: false, reason: 'too_deep' };
    }

    // 落点处的兄弟节点里不算被拖的那个：它马上就不在原来的位置了
    const siblings = childrenOf(folders, parentId).filter((folder) => folder.id !== dragId);
    if (position === 'inside') {
        return { ok: true, parentId, sortKey: keyBetween(siblings.at(-1)?.sort_key ?? null, null) };
    }
    const index = siblings.findIndex((folder) => folder.id === targetId);
    const before = position === 'before' ? (siblings[index - 1]?.sort_key ?? null) : target.sort_key;
    const after = position === 'before' ? target.sort_key : (siblings[index + 1]?.sort_key ?? null);
    // 两台设备同时插入时可能出现相同的键：两个键相等就没法再插到中间，退而放在它们之后
    if (before !== null && after !== null && before >= after) {
        return { ok: true, parentId, sortKey: keyBetween(siblings.at(-1)?.sort_key ?? null, null) };
    }
    return { ok: true, parentId, sortKey: keyBetween(before, after) };
}

export interface ReorderStep {
    id: string;
    parentId: string | null;
    sortKey: string;
}

/**
 * 排序方式不是「自定义」时，把一个文件夹拖到另一个的前面或后面：
 * 先把同一层此刻看到的顺序记成自定义的顺序（重新给每个文件夹一个排序键），再把拖动的那个放进去。
 * 这样改成「自定义」之后，界面上的顺序就是拖完时看到的样子，不会跳回很久以前拖出来的顺序。
 *
 * @param siblingsInView 落点那一层的文件夹，按此刻界面上的顺序（可以包含被拖的那个）
 * @returns 要写的变更：排序键变了的、换了上级的才写
 */
export function planReorder(
    siblingsInView: readonly Folder[],
    dragged: Folder,
    targetId: string,
    position: 'before' | 'after',
    parentId: string | null,
): ReorderStep[] {
    const order = siblingsInView.filter((folder) => folder.id !== dragged.id);
    const index = order.findIndex((folder) => folder.id === targetId);
    if (index < 0) return [];
    order.splice(position === 'before' ? index : index + 1, 0, dragged);
    const steps: ReorderStep[] = [];
    let previous: string | null = null;
    for (const folder of order) {
        const sortKey: string = keyBetween(previous, null);
        previous = sortKey;
        if (folder.sort_key !== sortKey || folder.parent_id !== parentId) {
            steps.push({ id: folder.id, parentId, sortKey });
        }
    }
    return steps;
}

/**
 * 「移到…」：把文件夹放进 parentId 下面（null 表示最外层），排在那一层的最后。
 * 不能拖拽的地方（移动端）用它；规则和拖进某个文件夹里面一样。
 */
export function planMoveInto(folders: readonly Folder[], id: string, parentId: string | null): DropPlan {
    if (parentId !== null) return planDrop(folders, id, parentId, 'inside');
    if (!folders.some((folder) => folder.id === id)) return { ok: false, reason: 'unknown' };
    const siblings = childrenOf(folders, null).filter((folder) => folder.id !== id);
    return { ok: true, parentId: null, sortKey: keyBetween(siblings.at(-1)?.sort_key ?? null, null) };
}

export interface MoveTarget {
    /** null 表示最外层 */
    id: string | null;
    label: string;
    /** 第几层：最外层是 0，它下面的文件夹是 1 */
    depth: number;
    /** 不能选：它自己、它下面的文件夹、它现在就在的那一层、放进去会超过层数上限的 */
    disabled: boolean;
}

/**
 * 一棵树按界面上的顺序平铺开，最前面是最外层：给移动笔记的选择用，每一项都能选。
 */
export function flattenTree(tree: readonly FolderNode[], rootLabel: string): MoveTarget[] {
    const targets: MoveTarget[] = [{ id: null, label: rootLabel, depth: 0, disabled: false }];
    const walk = (nodes: readonly FolderNode[], depth: number) => {
        for (const node of nodes) {
            targets.push({ id: node.key, label: node.label, depth, disabled: false });
            if (node.children) walk(node.children, depth + 1);
        }
    };
    walk(tree, 1);
    return targets;
}

/**
 * 「移到…」可以选的位置：最外层，然后按树的顺序列出所有文件夹（tree 是界面上看到的那棵树）。
 */
export function moveTargets(
    folders: readonly Folder[],
    tree: readonly FolderNode[],
    id: string,
    rootLabel: string,
): MoveTarget[] {
    const current = folders.find((folder) => folder.id === id);
    const targets: MoveTarget[] = [{ id: null, label: rootLabel, depth: 0, disabled: current?.parent_id === null }];
    const walk = (nodes: readonly FolderNode[], depth: number) => {
        for (const node of nodes) {
            const disabled = node.key === current?.parent_id || !planMoveInto(folders, id, node.key).ok;
            targets.push({ id: node.key, label: node.label, depth, disabled });
            // 它自己下面的不列：都不能选
            if (node.key !== id && node.children) walk(node.children, depth + 1);
        }
    };
    walk(tree, 1);
    return targets;
}
