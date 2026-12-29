// 富文本编辑器里的附件上传（docs/13-editor-spec.md 第 6、7 节）。
//
// `upload` 命令、粘贴文件、拖入文件都走 uploadFiles。上传期间插入位置上显示一个占位：
// 它是 ProseMirror 的装饰（widget），不在文档里，所以不会被保存、不会进撤销记录、也不算改动。
// 占位的位置跟着文档的变化换算，上传成功后在它此刻的位置插入真正的节点。
import { type Editor, Extension } from '@tiptap/core';
import { Fragment, type Node as PMNode, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { canSplit, dropPoint } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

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

interface UploadState {
    pending: readonly PendingUpload[];
    decorations: DecorationSet;
}

/** 事务上带的动作：放一个占位，或者某个上传有了结果 */
type UploadAction = { add: PendingUpload } | { settle: SettledUpload };

const uploadKey = new PluginKey<UploadState>('snUpload');
const NO_UPLOADS: UploadState = { pending: [], decorations: DecorationSet.empty };

function decorate(doc: PMNode, pending: readonly PendingUpload[]): DecorationSet {
    return DecorationSet.create(
        doc,
        pending.map(({ id, pos, el }) =>
            // side 为负：占位排在这个位置上的光标前面，用户接着打的字在占位后面
            Decoration.widget(pos, el, { side: -1, key: `sn-upload-${id}`, ignoreSelection: true }),
        ),
    );
}

/** 上传占位的显示与位置跟踪。只是一个插件，不改 schema */
export const UploadPlaceholders = Extension.create({
    name: 'uploadPlaceholders',
    addProseMirrorPlugins() {
        return [
            new Plugin<UploadState>({
                key: uploadKey,
                state: {
                    init: () => NO_UPLOADS,
                    apply(tr, value) {
                        const action = tr.getMeta(uploadKey) as UploadAction | undefined;
                        if (!action && (!value.pending.length || !tr.docChanged)) return value;
                        let pending = mapPendingUploads(
                            value.pending,
                            (pos) => {
                                // 光标和占位在同一个位置时，删掉前面一个字不应该连占位一起带走：
                                // 只有两侧的内容都被删掉（占位在被删的范围中间）才算占位没了
                                const mapped = tr.mapping.mapResult(pos, -1);
                                return mapped.deletedAcross ? null : mapped.pos;
                            },
                            action && 'settle' in action ? action.settle : undefined,
                        );
                        if (action && 'add' in action) pending = [...pending, action.add];
                        return pending.length ? { pending, decorations: decorate(tr.doc, pending) } : NO_UPLOADS;
                    },
                },
                props: {
                    decorations: (state) => uploadKey.getState(state)?.decorations,
                },
            }),
        ];
    },
});

const findPending = (editor: Editor, id: number) =>
    editor.isDestroyed ? undefined : uploadKey.getState(editor.state)?.pending.find((upload) => upload.id === id);

/** 上传的结果对应的节点（规范 4.1）。图片的说明、视频和音频的标题用文件名去掉扩展名的部分 */
function nodeFor(editor: Editor, attachment: UploadedAttachment): PMNode | null {
    const { id, name, size, kind } = attachment;
    const attrs =
        kind === 'file'
            ? { attachmentId: id, name, size }
            : kind === 'image'
              ? { attachmentId: id, alt: fileStem(name) || null }
              : { attachmentId: id, title: fileStem(name) || null };
    return editor.schema.nodes[kind]?.create(attrs) ?? null;
}

/**
 * 把一个块级节点放到 pos 附近，返回它在新文档里占的范围；放不下时返回 null。
 * 附件节点都是块，而占位多半在一段文字里：在段首就放到这一段前面，在段尾放到后面，
 * 在中间把这一段从那里分开、放在两段之间。只插入、不删除，所以同一处的其它占位不会受影响。
 */
function placeBlock(tr: Transaction, pos: number, node: PMNode): { from: number; to: number } | null {
    const $pos = tr.doc.resolve(pos);
    const fits = (depth: number, index: number) => $pos.node(depth).canReplaceWith(index, index, node.type);
    let at: number | null = null;
    if (!$pos.parent.isTextblock) {
        if (fits($pos.depth, $pos.index())) at = pos;
    } else {
        const outer = $pos.depth - 1;
        const index = $pos.index(outer);
        const atStart = $pos.parentOffset === 0;
        const atEnd = $pos.parentOffset === $pos.parent.content.size;
        if (atStart && fits(outer, index)) {
            at = $pos.before();
        } else if (fits(outer, index + 1)) {
            // 列表项必须以段落开头，所以在列表项第一段的段首时也是放到这一段后面
            if (atStart || atEnd) {
                at = $pos.after();
            } else if (canSplit(tr.doc, pos)) {
                tr.split(pos);
                at = pos + 1;
            }
        }
    }
    // 以上都不行（例如位置落在两个列表项之间）：退到附近能放下这个节点的地方
    at ??= dropPoint(tr.doc, pos, new Slice(Fragment.from(node), 0, 0));
    if (at === null) return null;
    const steps = tr.steps.length;
    tr.insert(at, node);
    return tr.steps.length > steps ? { from: at, to: tr.mapping.slice(steps).map(at, 1) } : null;
}

/** 上传成功：去掉占位，在它此刻的位置插入节点 */
function insertUploaded(editor: Editor, id: number, attachment: UploadedAttachment) {
    const upload = findPending(editor, id);
    // 找不到占位：换了文档、编辑器销毁了，或者占位所在的内容被用户删掉了。结果丢弃
    if (!upload) return;
    const { state } = editor;
    let tr = state.tr;
    const node = nodeFor(editor, attachment);
    const range = node ? placeBlock(tr, upload.pos, node) : null;
    if (!range) {
        // 放不下：placeBlock 可能已经把段落分开了，那一步也不要
        tr = state.tr;
    } else if (state.selection.empty && state.selection.from === upload.pos) {
        // 光标还停在占位那里：和插入命令一样，把光标放到内容后面接着打字，后面没有能打字的地方就补一个空段落
        const $after = tr.doc.resolve(range.to);
        const paragraph = state.schema.nodes.paragraph;
        if (
            paragraph &&
            !$after.nodeAfter?.isTextblock &&
            $after.parent.canReplaceWith($after.index(), $after.index(), paragraph)
        ) {
            tr.insert(range.to, paragraph.create());
        }
        tr.setSelection(Selection.near(tr.doc.resolve(range.to), 1));
    }
    const action: UploadAction = { settle: { id, range: range ?? undefined } };
    editor.view.dispatch(tr.setMeta(uploadKey, action));
}

/**
 * 上传这些文件，内容插入到 pos（不给就是当前选区的末尾）。返回是否开始了上传。
 * 条件不满足时请宿主提示原因（未启用附件、宿主没有提供上传能力），只读时什么都不做。
 */
export function uploadFiles(editor: Editor, context: UploadContext, files: readonly File[], pos?: number): boolean {
    if (!files.length || !editor.isEditable) return false;
    const upload = requestUploader(context);
    if (!upload) return false;
    const { view } = editor;
    startUploads(files, upload, {
        add(id, el) {
            // 选中了内容时不替换它：上传可能失败，不能先把用户的内容删了
            const at = Math.min(pos ?? view.state.selection.to, view.state.doc.content.size);
            const action: UploadAction = { add: { id, pos: at, el } };
            view.dispatch(view.state.tr.setMeta(uploadKey, action));
        },
        finish: (id, attachment) => insertUploaded(editor, id, attachment),
        remove(id) {
            if (!findPending(editor, id)) return;
            const action: UploadAction = { settle: { id } };
            view.dispatch(view.state.tr.setMeta(uploadKey, action));
        },
    });
    return true;
}

/**
 * 拖入文件：内容插入到放下的位置。开始上传之后把光标也移到那里并拿到焦点，
 * 放下之后接着打字，就是接在拖进来的内容后面。
 */
export function dropFiles(editor: Editor, context: UploadContext, files: readonly File[], event: DragEvent): boolean {
    const { view } = editor;
    const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
    if (!uploadFiles(editor, context, files, pos)) return false;
    if (pos !== undefined) {
        if (view.state.doc.resolve(pos).parent.inlineContent) {
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
        }
        view.focus();
    }
    return true;
}
