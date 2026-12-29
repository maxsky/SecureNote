// 文件夹和笔记的排序方式（设置里可以分别指定，所有设备共用）。纯逻辑，不依赖 Vue。
//
// 排序在客户端做：私密笔记本里的名称和标题服务端看不到；普通区的元数据也都在本地。
// 在同一个列表里，文件夹始终排在笔记前面；笔记里置顶的始终在前面。
import type { Folder, Note, Preferences } from '@securenote/api-contract';
import { compareBySortKey } from '../../../utils/helper/sort-key';

export type FolderSort = Preferences['folder_sort'];
export type NoteSort = Preferences['note_sort'];

// 同一种文字之间怎么比：中文按拼音，数字按数值（「第 2 章」排在「第 10 章」前面），不区分大小写
// 排序规则固定用中文的：中文标题按拼音、英文按字母，英文界面下也合适；换成英文的规则，中文标题会按编码乱排
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

/** 把名称切成「一段汉字」和「一段别的」交替的若干段 */
const RUNS = /\p{Script=Han}+|[^\p{Script=Han}]+/gu;
const isHan = (run: string): boolean => /^\p{Script=Han}/u.test(run);

/**
 * 按名称比较。数字和英文排在中文前面（和文件管理器的习惯一致），中文之间按拼音。
 * 中文的排序规则本身把汉字排在字母前面，所以这里先按「是不是汉字」分段，逐段比较。
 */
export function compareNames(a: string, b: string): number {
    const x = a.match(RUNS) ?? [];
    const y = b.match(RUNS) ?? [];
    for (let i = 0; i < x.length && i < y.length; i++) {
        const hanX = isHan(x[i]!);
        if (hanX !== isHan(y[i]!)) return hanX ? 1 : -1;
        const order = collator.compare(x[i]!, y[i]!);
        if (order !== 0) return order;
    }
    return x.length - y.length;
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 文件夹的比较函数。manual 是手动拖出来的顺序。 */
export function folderComparator(sort: FolderSort): (a: Folder, b: Folder) => number {
    if (sort === 'manual') return compareBySortKey;
    const descending = sort.endsWith('_desc');
    const key = sort.slice(0, sort.lastIndexOf('_'));
    return (a, b) => {
        const order =
            key === 'name'
                ? compareNames(a.name, b.name)
                : key === 'created'
                  ? a.created_at - b.created_at
                  : a.updated_at - b.updated_at;
        // 一样的时候退回手动的顺序，结果是确定的
        return (descending ? -order : order) || compareBySortKey(a, b);
    };
}

/** 笔记的比较函数。置顶的始终在前面。 */
export function noteComparator(sort: NoteSort): (a: Note, b: Note) => number {
    const descending = sort.endsWith('_desc');
    const key = sort.slice(0, sort.lastIndexOf('_'));
    return (a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const order =
            key === 'title'
                ? compareNames(a.title, b.title)
                : key === 'created'
                  ? a.created_at - b.created_at
                  : a.updated_at - b.updated_at;
        return (descending ? -order : order) || byId(a, b);
    };
}
