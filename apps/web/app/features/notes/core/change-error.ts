// 整理笔记和文件夹（置顶、移动、整理文件夹、删除、回收站里的操作）失败时的提示。
// 连不上服务器时说法随空间不同（见 space.ts 的 text.changeOffline）：私密笔记本断网时只读（D46），
// 和 App 是同一句。别的错误照通用的说法。
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import { describeCommonError } from '../../shell/core/texts';
import type { LibrarySpace } from './space';

export function describeChangeError(space: Pick<LibrarySpace, 'text'>, error: unknown): string {
    if (isApiError(error) && error.code === CLIENT_ERROR.network) return space.text.changeOffline;
    return describeCommonError(error);
}
