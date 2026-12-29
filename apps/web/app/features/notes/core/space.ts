// 「空间」：一套文件夹、笔记、回收站、搜索所依赖的全部东西（docs/14-web-client.md 第 3 节）。
//
// 现在有两个空间：普通区（normal-space.ts），和私密笔记本（features/vault/core/vault-space.ts）。
// 界面和视图模型只写了一套，它们不直接引用某一个空间的状态和数据源，而是从这里拿「当前空间」的：
//
//   const space = useLibrarySpace();
//   const notes = space.useNotes();
//
// 页面的根组件用 provideLibrarySpace() 指定它下面是哪个空间；没有指定的地方是普通区。
// 所以空间之间的差别全部写在各自的那个对象里，视图模型里不出现「如果是私密就……」的分支。
import type { ResolvedAttachment, UploadedAttachment } from '@securenote/editor';
import { inject, type InjectionKey, provide, type Ref } from 'vue';
import type { RouteLocationNormalizedLoaded, RouteLocationRaw } from 'vue-router';
import type { FoldersStore } from '../../folders/core/folders.store';
import type { DraftArchive } from './drafts';
import type { LibrarySync } from './library-sync';
import type { LibraryStore } from './library.store';
import { normalSpace } from './normal-space';
import type { NotesGateway } from './notes.gateway';
import type { NotesStore } from './notes.store';
import type { OpenNotes } from './unsaved';
import type { ZoneCrossing } from './zone-crossing';

/**
 * 这个空间里的附件怎么显示、怎么上传（docs/11-attachments.md 第 7 节）。编辑器的宿主接口直接转给它：
 * 普通区给出接口的地址、上传文件本身；私密笔记本给出解密后的 Blob URL、上传之前先加密。
 */
export interface SpaceAttachments {
    /** 把附件 id 变成可以交给 <img>、<video> 的地址。用完调用 release */
    resolve(id: string): Promise<ResolvedAttachment>;
    /** 缩略图（视频的封面）。没有时让 Promise 拒绝 */
    resolveThumbnail(id: string): Promise<ResolvedAttachment>;
    /** 上传一个文件。失败时已经提示过用户，照样抛出 */
    upload(file: File, onProgress?: (ratio: number) => void): Promise<UploadedAttachment>;
    /** 用户点了文件卡片：把这个文件下载下来 */
    open(id: string): void;
    /** 正在准备附件（下载并解密一个大文件）时给用户看的进度。没有要等的事时是空串 */
    readonly activity: Readonly<Ref<string>>;
}

/** 这个空间的几个页面各自的路由名。两张路由表共用。 */
export interface SpaceRoutes {
    /** 「我的文件夹」：最外层的文件夹，和没放进文件夹的笔记 */
    home: string;
    /** 「最新」。null：这个空间没有（私密笔记本） */
    recent: string | null;
    folder: string;
    note: string;
    search: string;
    trash: string;
}

/**
 * 外部图片和媒体怎么加载（docs/13-editor-spec.md 第 4.4.1 节）。能不能由实例代取写在类型里：
 * 只有普通区给得出代取地址；私密笔记引用了哪些地址不能让服务端知道，私密笔记本的写了就编译不过（D50）
 */
export type SpaceExternalMedia =
    | {
          /** 加载策略取偏好里的哪一项 */
          readonly preference: 'external_media_normal';
          /** 外部图片的代取地址（同源），「安全加载」时用 */
          readonly proxiedImageUrl: (src: string) => string;
      }
    | { readonly preference: 'external_media_vault'; readonly proxiedImageUrl?: never };

export interface LibrarySpace {
    readonly id: 'normal' | 'vault';
    readonly routes: SpaceRoutes;
    /**
     * 这个空间的首页在哪一页下面（移动端首页导航栏上的「返回」回到那里）。普通区的首页是最上一层，没有；
     * 私密笔记本是从笔记首页「文件夹」那一组最后的入口进去的
     */
    readonly homeParent: RouteLocationRaw | null;
    /**
     * 要搜索这个关键词时去哪个地址，空串是还没有搜的搜索页。关键词放在哪里由空间决定：普通区放在地址的查询参数里（?q=），
     * 链接可以收藏、刷新后还在；私密笔记本只记在内存里，地址里没有它
     */
    searchLocation(keyword: string): RouteLocationRaw;
    /** 搜索结果页现在搜的是什么。没有时为 null。视图模型在监听里调用它，所以它读到的状态要是响应式的 */
    searchKeywordOf(route: RouteLocationNormalizedLoaded): string | null;

    /** 笔记从哪里来、写到哪里去 */
    readonly gateway: NotesGateway;
    /** 没保存的改动在本机的存放 */
    readonly drafts: DraftArchive;
    /** 页面上打开着的笔记 */
    readonly openNotes: OpenNotes;
    /** 元数据的同步 */
    readonly sync: LibrarySync;

    useNotes(): NotesStore;
    useFolders(): FoldersStore;
    /** 当前看的是哪个文件夹、哪次搜索 */
    useLibrary(): LibraryStore;
    /** 附件的显示和上传。和上面几个一样，要在组件的 setup 里调用 */
    useAttachments(): SpaceAttachments;

    /** 把笔记、文件夹移到另一个空间（docs/09-sync-protocol.md 第 9 节） */
    readonly crossing: ZoneCrossing;

    /**
     * 记住一项界面状态（展开了哪些文件夹、每篇笔记上次用的视图）。
     * 普通区记在这台设备上；私密笔记本只记到上锁为止，不往本机写。
     */
    remember<T>(key: string, initial: T): Ref<T>;

    /** 这个空间里有没有这些功能。实例本身没有启用时，有也不显示 */
    readonly features: {
        /** 分享 */
        share: boolean;
        /** 附件的上传和显示 */
        attachments: boolean;
        /**
         * 断网时能不能写。普通区能：新建的先留在本机，改动进草稿，连上后存。私密笔记本不能（2026-12-12 定的，D46）：
         * 断网时不能新建，打开着的笔记只读
         */
        offlineWrites: boolean;
    };
    /** 外部图片和媒体怎么加载 */
    readonly externalMedia: SpaceExternalMedia;
    /** 随空间不同的几处文案 */
    readonly text: {
        searchPlaceholder: string;
        /** 正文还在搜时列表上面的说明。普通区由服务端搜，很快，不给 */
        searchingBody?: string;
        /** 回收站页的标题 */
        trashTitle: string;
        /** 移动端首页导航栏上的标题。null 是实例的标题（普通区）；私密笔记本写它自己的名字 */
        homeTitle: string | null;
        /** 想插入附件而这里不能用附件时的提示 */
        attachmentsDisabled: string;
        /**
         * 置顶、移动、整理文件夹、删除、回收站里的操作连不上服务器时的提示。普通区是通用的那句；
         * 私密笔记本断网时只读（D46），说清楚这一点
         */
        changeOffline: string;
    };
}

const SPACE_KEY: InjectionKey<LibrarySpace> = Symbol('securenote:library-space');

/** 由页面的根组件调用：它下面的界面用的都是这个空间。 */
export function provideLibrarySpace(space: LibrarySpace): void {
    provide(SPACE_KEY, space);
}

/** 当前空间。上面没有组件指定过时是普通区。 */
export function useLibrarySpace(): LibrarySpace {
    return inject(SPACE_KEY, null) ?? normalSpace;
}
