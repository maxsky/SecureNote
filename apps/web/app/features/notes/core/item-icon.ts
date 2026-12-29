// 列表里一条东西的图标（packages/shared/brand/items）：文件夹黄色，富文本蓝色，Markdown 青色带 M。
import type { Note } from '@securenote/api-contract';

export const FOLDER_ICON = 'item:folder';

export const noteIcon = (note: Pick<Note, 'format'>): string =>
    note.format === 'markdown' ? 'item:markdown' : 'item:rich';
