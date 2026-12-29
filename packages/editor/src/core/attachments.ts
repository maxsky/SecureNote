// 附件引用的写法：文档里是节点的 attachmentId 属性，Markdown 里是 `sn-attachment:<id>` 地址
//（规范第 5 节、10.5 节）。
import type { DocNode, MediaKind } from './types';

export const ATTACHMENT_PREFIX = 'sn-attachment:';

/** 附件 id 是客户端生成的 UUIDv7 文本；这里放宽到「不含分隔符的短标识」，只为挡住路径之类的东西 */
const ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ATTACHMENT_URL = /^sn-attachment:([A-Za-z0-9_-]{1,64})(?:#(.*))?$/;

export const isAttachmentId = (id: unknown): id is string => typeof id === 'string' && ATTACHMENT_ID.test(id);

/**
 * 解析 `sn-attachment:<id>`、`sn-attachment:<id>#video`、`sn-attachment:<id>#audio`。
 * 类型写在地址里，是因为解析源码时不一定查得到附件信息。`#` 后面是别的内容时按图片处理。
 */
export function parseAttachmentUrl(href: unknown): { id: string; kind: MediaKind } | null {
    if (typeof href !== 'string') return null;
    const match = ATTACHMENT_URL.exec(href.trim());
    if (!match) return null;
    const fragment = match[2];
    return { id: match[1]!, kind: fragment === 'video' || fragment === 'audio' ? fragment : 'image' };
}

/** 生成 Markdown 里的附件地址 */
export function attachmentUrl(id: string, kind: MediaKind | 'file' = 'image'): string {
    return `${ATTACHMENT_PREFIX}${id}${kind === 'video' || kind === 'audio' ? `#${kind}` : ''}`;
}

/** Markdown 里图片说明、链接文字中的方括号和反斜杠要转义，否则会提前结束；换行换成空格 */
export function escapeLabel(text: string): string {
    return text.replace(/([\\[\]])/g, '\\$1').replace(/\r?\n/g, ' ');
}

/** 文档引用的附件 id：去重，按出现顺序 */
export function attachmentIdsFromDoc(doc: DocNode): string[] {
    const ids = new Set<string>();
    const walk = (node: DocNode) => {
        const id = node.attrs?.attachmentId;
        if (isAttachmentId(id)) ids.add(id);
        node.content?.forEach(walk);
    };
    walk(doc);
    return [...ids];
}
