// 一个空间与另一个空间之间的移动入口（docs/09-sync-protocol.md 第 9 节）。
//
// 每个空间说明自己这一侧是哪个方向（见 space.ts 的 crossing）：普通区是「移入私密笔记本」，
// 私密笔记本是「移出到普通区」。界面和视图模型只认这个接口，不关心另一侧是谁。
//
// 普通区不能直接引用私密笔记本的代码（它的首屏不该为私密笔记本多下载东西），所以移入用到的那一半
// 由私密笔记本在第一次被用到时登记到这里；没登记过，就是这个标签页还没进过私密笔记本，自然也没有解锁。
import { shallowRef } from 'vue';
import type { FolderMoveResult, MoveProgress, MoveResult } from './zone-move';

/** 上次没做完的移动（中途关掉了页面、断了网，或者私密笔记本被上锁）。 */
export interface PendingMove {
    direction: 'in' | 'out';
    kind: 'note' | 'folder';
    /** 笔记的标题或文件夹的名称，读不到时为空 */
    name: string;
    /** 还没做完的笔记篇数。0 表示只差删除原来的文件夹 */
    left: number;
}

export interface ZoneCrossing {
    /** in：移入私密笔记本。out：移出到普通区 */
    readonly direction: 'in' | 'out';
    /** 有没有另一侧：实例没有私密笔记本这项能力时入口不出现 */
    available(): boolean;
    /** 另一侧此刻能不能接收。移入要求私密笔记本已经创建，并且在这个标签页里解锁了 */
    ready(): boolean;
    moveNote(id: string, onProgress?: (progress: MoveProgress) => void): Promise<MoveResult>;
    /** 移动整个文件夹，连同它下面的文件夹和笔记。进度是已经处理了几篇笔记 */
    moveFolder(id: string, onProgress?: (done: number, total: number) => void): Promise<FolderMoveResult>;
}

/**
 * 私密笔记本提供给普通区的那一半：移入；还有接着做上次没做完的移动（两个方向都要用到私密笔记本的钥匙，
 * 所以都由它来做，解锁之后问用户要不要接着做）。
 */
export interface ZonePort extends Pick<ZoneCrossing, 'ready' | 'moveNote' | 'moveFolder'> {
    pending(): Promise<PendingMove | null>;
    /** 接着做。记录已经没有了（别的标签页做完了）时返回 null */
    resume(onProgress: {
        note?: (progress: MoveProgress) => void;
        folder?: (done: number, total: number) => void;
    }): Promise<({ direction: 'in' | 'out' } & ({ note: MoveResult } | { folder: FolderMoveResult })) | null>;
    /** 放弃：删掉记录，不再提示 */
    discard(): Promise<void>;
}

/** 放在 ref 里：私密笔记本晚一点才登记时，界面里依赖它的（解锁后问「接着做吗」）照样跟着变 */
const registered = shallowRef<ZonePort | null>(null);

/** 由私密笔记本的状态（vault.store.ts）在创建时登记。 */
export function registerZonePort(next: ZonePort | null): void {
    registered.value = next;
}

export const zonePort = (): ZonePort | null => registered.value;

/** 另一侧还没有准备好（私密笔记本没有解锁）。 */
export class ZoneNotReadyError extends Error {
    constructor() {
        super('The other side is not ready yet');
        this.name = 'ZoneNotReadyError';
    }
}

/** 普通区这一侧：移入私密笔记本。有没有这个入口由调用方给（实例的能力）。 */
export function inwardCrossing(available: () => boolean): ZoneCrossing {
    const ready = (): ZonePort => {
        const port = registered.value;
        if (!port?.ready()) throw new ZoneNotReadyError();
        return port;
    };
    return {
        direction: 'in',
        available,
        ready: () => registered.value?.ready() ?? false,
        moveNote: async (id, onProgress) => ready().moveNote(id, onProgress),
        moveFolder: async (id, onProgress) => ready().moveFolder(id, onProgress),
    };
}
