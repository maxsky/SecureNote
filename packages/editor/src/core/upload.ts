// 附件上传里两种编辑器共用的部分（docs/13-editor-spec.md 第 6、7 节，10.2 节）：
// 能不能上传、上传期间的占位、占位的位置怎么跟着文档变、上传的流程。
//
// 占位不进入文档：富文本编辑器里是 ProseMirror 的装饰，源码编辑器里是 CodeMirror 的装饰，
// 这里只管它们共同的那一半。真正往文档里插入什么，由两种编辑器各自决定（rich/upload.ts、source/upload.ts）。
import { isAttachmentId } from './attachments';
import { TEXT } from './strings';
import type { EditorHost, NoticeCode, UploadedAttachment } from './types';

export type UploadFn = NonNullable<EditorHost['uploadAttachment']>;

/** 命令、粘贴、拖入判断「能不能上传」时需要的东西 */
export interface UploadContext {
    notify(code: NoticeCode): void;
    attachmentsEnabled(): boolean;
    /** 宿主此刻的上传接口。没有这一项、或者它返回 undefined，都表示宿主没有提供上传能力 */
    uploader?(): UploadFn | undefined;
}

/** 实例启用了附件，并且宿主提供了上传接口。「可编辑」由调用的地方自己判断 */
export const canUpload = (context: UploadContext): boolean => context.attachmentsEnabled() && !!context.uploader?.();

/** 能上传时返回宿主的上传接口；不能时请宿主提示用户原因，返回 null */
export function requestUploader(context: UploadContext): UploadFn | null {
    if (!context.attachmentsEnabled()) {
        context.notify('attachments-disabled');
        return null;
    }
    const upload = context.uploader?.();
    if (!upload) context.notify('upload-unavailable');
    return upload ?? null;
}

/** 文件名去掉扩展名：图片的说明、视频和音频的标题用它。`.gitignore` 这样的名字原样返回 */
export function fileStem(name: string): string {
    return name.replace(/\.[^./\\]*$/, '') || name;
}

// ---------------------------------------------------------------------------
// 占位
// ---------------------------------------------------------------------------

/** 一个正在上传的文件：它的占位元素，和占位此刻在文档里的位置 */
export interface PendingUpload {
    /** 每开始一次上传加 1。同一个位置上有多个占位时按它排先后，也就是文件被选中的顺序 */
    id: number;
    pos: number;
    el: HTMLElement;
}

/** 一次上传有了结果。range 是插入的内容在新文档里占的范围；上传失败、或内容没有插进去时没有 range */
export interface SettledUpload {
    id: number;
    range?: { from: number; to: number };
}

let lastUploadId = 0;

/**
 * 占位元素：文件名和进度（「正在上传 42%」）。两种编辑器用同一个，样式在 styles/editor.css 里。
 * 进度同时写在 `--sn-upload-progress` 上，样式表用它画进度条。
 */
export function createUploadPlaceholder(name: string): { el: HTMLElement; setProgress(ratio: number): void } {
    const el = document.createElement('span');
    el.className = 'sn-upload';
    el.contentEditable = 'false';
    const label = document.createElement('span');
    label.className = 'sn-upload-name';
    label.textContent = name;
    const progress = document.createElement('span');
    progress.className = 'sn-upload-progress';
    el.append(label, progress);
    const setProgress = (ratio: number) => {
        if (!Number.isFinite(ratio)) return;
        const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
        progress.textContent = `${TEXT.uploading} ${percent}%`;
        el.style.setProperty('--sn-upload-progress', `${percent}%`);
    };
    setProgress(0);
    return { el, setProgress };
}

/**
 * 文档变化之后各个占位的新位置。
 *
 * mapPos 把旧位置换算成新位置；占位所在的内容被整段删掉时返回 null，这个占位随之消失
 * （上传的结果回来时找不到占位，就不插入）。
 *
 * settled 是这一次变化里有了结果的那个上传：它的占位去掉。和它挤在同一个位置上的其它占位
 * 不能只靠换算：内容插进去之后它们会全部落在内容的同一侧，最后的顺序就成了「谁先传完谁在前」。
 * 这里按文件的先后把它们分到内容的两边，所以不管谁先传完，最后的顺序都是选中文件时的顺序。
 */
export function mapPendingUploads<T extends { id: number; pos: number }>(
    pending: readonly T[],
    mapPos: (pos: number) => number | null,
    settled?: SettledUpload,
): T[] {
    const done = settled ? pending.find((upload) => upload.id === settled.id) : undefined;
    const range = settled?.range;
    const next: T[] = [];
    for (const upload of pending) {
        if (upload === done) continue;
        const pos =
            done && range && upload.pos === done.pos
                ? upload.id < done.id
                    ? range.from
                    : range.to
                : mapPos(upload.pos);
        if (pos !== null) next.push(pos === upload.pos ? upload : { ...upload, pos });
    }
    return next;
}

// ---------------------------------------------------------------------------
// 流程
// ---------------------------------------------------------------------------

export interface UploadTarget {
    /** 在插入位置放上占位 */
    add(id: number, el: HTMLElement): void;
    /** 上传成功：去掉占位，在它此刻的位置插入内容。占位已经不在了（文档换了、所在的内容被删了）就什么都不做 */
    finish(id: number, attachment: UploadedAttachment): void;
    /** 上传失败：只去掉占位 */
    remove(id: number): void;
}

/** 宿主返回的结果不能直接信：id 不像附件 id 的按失败处理，其余字段缺了就用文件自己的 */
function checkUploaded(result: UploadedAttachment | null | undefined, file: File): UploadedAttachment | null {
    if (!result || !isAttachmentId(result.id)) return null;
    const kind = result.kind;
    return {
        id: result.id,
        name: typeof result.name === 'string' && result.name ? result.name : file.name,
        size:
            typeof result.size === 'number' && Number.isFinite(result.size) && result.size >= 0
                ? result.size
                : file.size,
        kind: kind === 'image' || kind === 'video' || kind === 'audio' ? kind : 'file',
    };
}

/**
 * 开始上传一批文件。每个文件各有一个占位、各自上传，互不等待；同时传几个由宿主在 uploadAttachment 里控制。
 * 失败时只去掉占位，不通知宿主：失败的原因由宿主在它自己的 uploadAttachment 里告诉用户。
 */
export function startUploads(files: readonly File[], upload: UploadFn, target: UploadTarget): void {
    for (const file of files) {
        const id = (lastUploadId += 1);
        const placeholder = createUploadPlaceholder(file.name);
        target.add(id, placeholder.el);
        // 包一层：宿主的函数同步抛错时也按失败处理
        new Promise<UploadedAttachment>((resolve) => resolve(upload(file, placeholder.setProgress))).then(
            (result) => {
                const attachment = checkUploaded(result, file);
                if (attachment) target.finish(id, attachment);
                else target.remove(id);
            },
            () => target.remove(id),
        );
    }
}
