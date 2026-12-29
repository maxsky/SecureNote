// Markdown 源码编辑器里的附件上传（docs/13-editor-spec.md 10.2、10.5 节）。
//
// 与富文本编辑器同一套做法（rich/upload.ts）：`upload` 命令、粘贴文件、拖入文件都走 uploadFiles，
// 上传期间插入位置上显示一个占位。占位是 CodeMirror 的装饰（widget），不在源码里，
// 位置跟着源码的变化换算；上传成功后在它此刻的位置插入附件的写法。
import { EditorSelection, MapMode, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';

import { attachmentUrl, escapeLabel } from '../core/attachments';
import { TEXT } from '../core/strings';
import type { UploadedAttachment } from '../core/types';
import {
    type PendingUpload,
    type SettledUpload,
    type UploadContext,
    fileStem,
    mapPendingUploads,
    requestUploader,
    startUploads,
} from '../core/upload';

const addUpload = StateEffect.define<PendingUpload>();
const settleUpload = StateEffect.define<SettledUpload>();

class UploadWidget extends WidgetType {
    constructor(private readonly upload: PendingUpload) {
        super();
    }

    override eq(other: UploadWidget) {
        return other.upload.id === this.upload.id;
    }

    override toDOM() {
        return this.upload.el;
    }
}

const pendingUploads = StateField.define<readonly PendingUpload[]>({
    create: () => [],
    update(pending, tr) {
        let settled: SettledUpload | undefined;
        const added: PendingUpload[] = [];
        for (const effect of tr.effects) {
            if (effect.is(addUpload)) added.push(effect.value);
            else if (effect.is(settleUpload)) settled = effect.value;
        }
        if (!added.length && !settled && (!pending.length || !tr.docChanged)) return pending;
        // TrackDel：占位所在的那段源码被整段删掉时，占位随之消失
        const next = mapPendingUploads(pending, (pos) => tr.changes.mapPos(pos, -1, MapMode.TrackDel), settled);
        return added.length ? [...next, ...added] : next;
    },
    provide: (field) =>
        EditorView.decorations.from(field, (pending) =>
            Decoration.set(
                pending.map((upload) =>
                    // side 为负：占位排在这个位置上的光标前面，用户接着打的字在占位后面
                    Decoration.widget({ widget: new UploadWidget(upload), side: -1 }).range(upload.pos),
                ),
                true,
            ),
        ),
});

/** 已经销毁的视图。CodeMirror 没有公开「是否已销毁」，这里自己记 */
const destroyed = new WeakSet<EditorView>();
const lifecycle = ViewPlugin.define((view) => ({ destroy: () => void destroyed.add(view) }));

/** 上传占位的显示与位置跟踪 */
export const uploadPlaceholders = [pendingUploads, lifecycle];

const findPending = (view: EditorView, id: number) =>
    destroyed.has(view) ? undefined : view.state.field(pendingUploads, false)?.find((upload) => upload.id === id);

/**
 * 附件在源码里的写法（规范 10.5）：图片、视频、音频用图片语法，说明是文件名去掉扩展名的部分；
 * 其它文件是一个链接，文字是文件名。
 */
export function attachmentMarkdown({ id, name, kind }: UploadedAttachment): string {
    return kind === 'file'
        ? `[${escapeLabel(name || TEXT.fileFallbackName)}](${attachmentUrl(id, kind)})`
        : `![${escapeLabel(fileStem(name))}](${attachmentUrl(id, kind)})`;
}

/**
 * 上传这些文件，写法插入到 pos（不给就是当前选区的末尾）。返回是否开始了上传。
 * 条件不满足时请宿主提示原因（未启用附件、宿主没有提供上传能力），只读时什么都不做。
 */
export function uploadFiles(view: EditorView, context: UploadContext, files: readonly File[], pos?: number): boolean {
    if (!files.length || view.state.readOnly) return false;
    const upload = requestUploader(context);
    if (!upload) return false;
    startUploads(files, upload, {
        add(id, el) {
            // 选中了内容时不替换它：上传可能失败，不能先把用户的内容删了
            const at = Math.min(pos ?? view.state.selection.main.to, view.state.doc.length);
            view.dispatch({ effects: addUpload.of({ id, pos: at, el }) });
        },
        finish(id, attachment) {
            const pending = findPending(view, id);
            // 找不到占位：换了文档、编辑器销毁了，或者占位所在的那段源码被用户删掉了。结果丢弃
            if (!pending) return;
            const { main } = view.state.selection;
            const insert = attachmentMarkdown(attachment);
            const end = pending.pos + insert.length;
            view.dispatch({
                changes: { from: pending.pos, insert },
                effects: settleUpload.of({ id, range: { from: pending.pos, to: end } }),
                // 光标还停在占位那里：放到插入的内容后面接着打字。否则光标留在原处
                selection: main.empty && main.head === pending.pos ? EditorSelection.cursor(end) : undefined,
                userEvent: 'input',
            });
        },
        remove(id) {
            if (findPending(view, id)) view.dispatch({ effects: settleUpload.of({ id }) });
        },
    });
    return true;
}

/**
 * 拖入文件：写法插入到放下的位置。开始上传之后把光标也移到那里并拿到焦点，
 * 放下之后接着打字，就是接在拖进来的内容后面。
 */
export function dropFiles(view: EditorView, context: UploadContext, files: readonly File[], event: DragEvent): boolean {
    // precise 为 false：放在行尾右边的空白处时取最近的位置
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    if (!uploadFiles(view, context, files, pos)) return false;
    view.dispatch({ selection: EditorSelection.cursor(pos) });
    view.focus();
    return true;
}
