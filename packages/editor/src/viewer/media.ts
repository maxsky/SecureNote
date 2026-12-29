// 图片、视频、音频、文件的显示（docs/13-editor-spec.md 4.4、4.4.1 节）。
// 只读渲染器和富文本编辑器的节点视图共用这一份，所以两边的表现一定相同。
//
// 一个媒体节点可能处于这些状态之一：
//   附件：实例没启用附件 → 「附件不可用」；启用了 → 找宿主要地址后显示
//   外部地址 https://：按加载策略显示成媒体，或一个写着来源域名的占位框；「安全加载」的图片用宿主的代取地址，
//     取不到时给一个「直接加载」，点了才向图床请求
//   外部地址 http://：显示为指向原地址的链接，不交给浏览器加载
//     （不能指望浏览器拦截：Chromium 在 HTTPS 页面上会把 http:// 的图片自动改成 https:// 去请求）
//   其它地址：占位文字
import { isAttachmentId } from '../core/attachments';
import { hostnameOf, isInsecureHttpUrl, isLoadableExternalUrl } from '../core/media-kind';
import { TEXT } from '../core/strings';
import type {
    BlockedAttachments,
    EditorHost,
    ExternalMediaInfo,
    ExternalMediaPolicy,
    MediaKind,
    ResolvedAttachment,
} from '../core/types';

export interface MediaAttrs {
    attachmentId?: string | null;
    src?: string | null;
    alt?: string | null;
    title?: string | null;
    width?: number | null;
    /** 文件节点的文件名和大小 */
    name?: string | null;
    size?: number | null;
}

interface MediaItem {
    el: HTMLElement;
    kind: MediaKind | 'file';
    attrs: MediaAttrs;
    /** 释放宿主给的地址（例如 Blob URL）：附件本身的，视频还有封面的 */
    release: (() => void) | null;
    /** 每次重画加 1，异步的附件解析据此判断自己是否已经过期 */
    version: number;
}

const LINK_ATTRS = { rel: 'noopener noreferrer nofollow', target: '_blank' };

function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | null | undefined> = {},
    children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) if (value != null) el.setAttribute(name, value);
    el.append(...children);
    return el;
}

const span = (className: string, text: string) => element('span', { class: className }, [text]);

function formatSize(bytes: unknown): string {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** 一篇文档里全部媒体节点的显示状态。每个编辑器或只读渲染器实例各有一个 */
export class MediaContext {
    private policy: ExternalMediaPolicy = 'click';
    private attachments = false;
    /** 不提供的附件种类（分享页上主人关闭了视频和文件） */
    private blocked: BlockedAttachments | null = null;
    /** 「全部加载」之后为 true，直到换一篇文档 */
    private allLoaded = false;
    /** 本篇里已经点过「加载」的地址。节点视图会被重建，状态不能只放在 DOM 上 */
    private readonly loaded = new Set<string>();
    /** 本篇里代取失败的图片：重画时直接显示「无法加载」，不再请求 */
    private readonly proxyFailed = new Set<string>();
    private readonly items = new Map<HTMLElement, MediaItem>();
    private lastInfo = '';

    constructor(private readonly host: () => EditorHost) {}

    // ---------------------------------------------------------------- 设置

    setPolicy(policy: ExternalMediaPolicy) {
        if (policy === this.policy) return;
        this.policy = policy;
        // 点过的只对当时的策略算数：安全加载时点「全部加载」只同意了视频和音频，换成点击后加载不能连图片一起直连
        this.forget();
        this.refresh();
    }

    setAttachments(enabled: boolean) {
        if (enabled === this.attachments) return;
        this.attachments = enabled;
        this.refresh();
    }

    setBlocked(blocked: BlockedAttachments | null) {
        const same =
            blocked?.note === this.blocked?.note &&
            (blocked?.kinds ?? []).join() === (this.blocked?.kinds ?? []).join() &&
            (blocked === null) === (this.blocked === null);
        if (same) return;
        this.blocked = blocked;
        this.refresh();
    }

    /** 这种附件不提供时，代替它显示的说明；提供时为 null */
    private blockedNote(kind: MediaKind | 'file'): string | null {
        return this.blocked?.kinds.includes(kind) ? this.blocked.note : null;
    }

    /** 一次加载本篇里还要点的外部媒体（「安全加载」时是视频和音频）。「始终加载」「不加载」时没有效果 */
    loadAll() {
        if ((this.policy !== 'click' && this.policy !== 'proxy') || this.allLoaded) return;
        this.allLoaded = true;
        this.refresh();
    }

    /** 换了一篇文档：加载是一次性的，离开这篇笔记再回来恢复为占位框 */
    reset() {
        this.forget();
        this.clear();
    }

    private forget() {
        this.allLoaded = false;
        this.loaded.clear();
        this.proxyFailed.clear();
    }

    // ---------------------------------------------------------------- 节点

    /** 创建一个媒体或文件节点的 DOM，并登记在册（设置变化时要重画） */
    create(kind: MediaKind | 'file', attrs: MediaAttrs): HTMLElement {
        const el =
            kind === 'file'
                ? element('div', { class: 'sn-file', 'data-type': 'file' })
                : element('div', { class: `sn-media sn-media-${kind}`, 'data-type': kind });
        el.contentEditable = 'false';
        const item: MediaItem = { el, kind, attrs, release: null, version: 0 };
        this.items.set(el, item);
        if (kind === 'file') {
            // 文件卡片：点击后交给宿主打开或下载。富文本编辑器里这次点击同时会选中这个节点
            //（节点视图不拦文件卡片上的事件），两件事互不妨碍
            el.addEventListener('click', () => {
                const id = item.attrs.attachmentId;
                if (this.attachments && isAttachmentId(id) && this.blockedNote('file') === null) {
                    this.host().openAttachment?.(id);
                }
            });
        }
        this.paint(item);
        return el;
    }

    /** 节点视图销毁时调用 */
    remove(el: HTMLElement) {
        const item = this.items.get(el);
        if (!item) return;
        item.release?.();
        this.items.delete(el);
    }

    /** 丢掉已经不在页面上的节点（预览只替换变化的块，被换掉的块里的媒体要在这里清理） */
    prune() {
        for (const el of [...this.items.keys()]) if (!el.isConnected) this.remove(el);
    }

    clear() {
        for (const el of [...this.items.keys()]) this.remove(el);
    }

    private refresh() {
        for (const item of this.items.values()) this.paint(item);
        this.notify();
    }

    // ---------------------------------------------------------------- 统计

    /** 这张图的代取地址。不是「安全加载」、不是图片、用户点过「直接加载」、宿主没提供时是 null */
    private proxied(kind: MediaKind, src: string): string | null {
        if (this.policy !== 'proxy' || kind !== 'image' || this.loaded.has(src)) return null;
        return this.host().proxiedImageUrl?.(src) ?? null;
    }

    private isShown(kind: MediaKind, src: string): boolean {
        if (this.policy === 'always') return true;
        if (this.policy === 'never') return false;
        return this.allLoaded || this.loaded.has(src) || this.proxied(kind, src) !== null;
    }

    info(): ExternalMediaInfo {
        let total = 0;
        let pending = 0;
        for (const { kind, attrs } of this.items.values()) {
            if (kind === 'file' || attrs.attachmentId || !isLoadableExternalUrl(attrs.src)) continue;
            total += 1;
            if (!this.isShown(kind, attrs.src)) pending += 1;
        }
        return { total, pending };
    }

    /** 个数有变化时告诉宿主，供它显示「本篇有 N 个外部媒体」 */
    notify() {
        const info = this.info();
        const key = `${info.total}/${info.pending}`;
        if (key === this.lastInfo) return;
        this.lastInfo = key;
        this.host().onExternalMediaChange?.(info);
    }

    // ---------------------------------------------------------------- 画

    private paint(item: MediaItem) {
        item.version += 1;
        item.release?.();
        item.release = null;
        const { el, attrs } = item;
        if (item.kind === 'file') return this.paintFile(item);
        const kind = item.kind;
        el.classList.remove('sn-media-loaded');

        if (attrs.attachmentId) return this.paintAttachment(item);

        const src = typeof attrs.src === 'string' ? attrs.src.trim() : '';
        if (isLoadableExternalUrl(src)) {
            if (this.isShown(kind, src)) {
                const proxied = this.proxied(kind, src);
                if (proxied !== null && this.proxyFailed.has(src)) this.paintFailed(item, src, true);
                else this.show(item, proxied ?? src, src);
                return;
            }
            const origin = hostnameOf(src);
            if (this.policy === 'never') {
                el.replaceChildren(
                    element('div', { class: 'sn-media-placeholder' }, [
                        span('sn-media-kind', TEXT.externalKind[kind]),
                        span('sn-media-origin', origin),
                        span('sn-media-hint', TEXT.externalDisabled),
                    ]),
                );
                return;
            }
            // 点击后加载：占位框上写着来源域名，点了才发起请求
            const button = element('button', { type: 'button', class: 'sn-media-placeholder sn-media-load' }, [
                span('sn-media-kind', TEXT.externalKind[kind]),
                span('sn-media-origin', origin),
                span('sn-media-hint', TEXT.externalClickToLoad),
            ]);
            button.addEventListener('click', (event) => {
                event.preventDefault();
                this.loaded.add(src);
                this.paint(item);
                this.notify();
            });
            el.replaceChildren(button);
            return;
        }
        if (isInsecureHttpUrl(src)) {
            el.replaceChildren(
                element('a', { class: 'sn-media-link', href: src, ...LINK_ATTRS }, [
                    String(attrs.alt || attrs.title || src),
                ]),
            );
            return;
        }
        // 其它地址（data:、相对地址……）：只显示一段文字。类型守卫把 src 收窄没了，这里重新取一次
        const other = String(attrs.src ?? '').trim();
        el.replaceChildren(
            element('div', { class: 'sn-media-placeholder' }, [
                span('sn-media-hint', TEXT.externalInvalid),
                ...(other ? [span('sn-media-origin', other.length > 80 ? `${other.slice(0, 80)}…` : other)] : []),
            ]),
        );
    }

    private paintFile({ el, attrs }: MediaItem) {
        const enabled = this.attachments && isAttachmentId(attrs.attachmentId);
        const blocked = enabled ? this.blockedNote('file') : null;
        const available = enabled && blocked === null;
        const size = formatSize(attrs.size);
        el.classList.toggle('sn-file-unavailable', !available);
        el.replaceChildren(
            span('sn-file-name', String(attrs.name || TEXT.fileFallbackName)),
            ...(size ? [span('sn-file-size', size)] : []),
            ...(available ? [] : [span('sn-file-note', blocked ?? TEXT.attachmentUnavailable)]),
        );
    }

    private paintAttachment(item: MediaItem) {
        const { el, attrs } = item;
        const id = attrs.attachmentId;
        const note = (text: string) =>
            el.replaceChildren(
                element('div', { class: 'sn-media-placeholder', 'data-attachment-id': String(id) }, [
                    span('sn-media-hint', text),
                ]),
            );
        const resolve = this.host().resolveAttachment;
        if (!this.attachments || !resolve || !isAttachmentId(id)) return note(TEXT.attachmentUnavailable);
        const blocked = this.blockedNote(item.kind);
        if (blocked !== null) return note(blocked);

        note(TEXT.attachmentLoading);
        const version = item.version;
        const stale = () => item.version !== version || this.items.get(el) !== item;
        resolve
            .call(this.host(), id)
            .then((resolved) => {
                if (stale()) return resolved.release();
                this.hold(item, resolved);
                const media = this.show(item, resolved.url, null);
                if (item.kind === 'video') this.loadPoster(item, media as HTMLVideoElement, id, stale);
            })
            .catch(() => {
                if (!stale()) note(TEXT.attachmentFailed);
            });
    }

    /** 记下宿主给的地址，这个节点重画或移除时一并释放 */
    private hold(item: MediaItem, resolved: ResolvedAttachment) {
        const previous = item.release;
        item.release = () => {
            previous?.();
            resolved.release();
        };
    }

    /**
     * 视频附件的封面：宿主提供了 resolveThumbnail 就用它。
     * 取不到（没有缩略图、宿主出错）不影响播放，只是没有封面，所以这里的失败一律不理会。
     */
    private loadPoster(item: MediaItem, video: HTMLVideoElement, id: string, stale: () => boolean) {
        const host = this.host();
        const resolve = host.resolveThumbnail;
        if (!resolve) return;
        Promise.resolve()
            .then(() => resolve.call(host, id))
            .then((thumbnail) => {
                // 等的时候节点重画了，或者视频没加载成功、已经换成了提示：缩略图用不上了
                if (stale() || video.parentNode !== item.el) return thumbnail.release();
                this.hold(item, thumbnail);
                video.poster = thumbnail.url;
            })
            .catch(() => {});
    }

    /** 真正交给浏览器加载，返回媒体元素。original 是外部媒体的原地址，加载失败时显示出来；附件传 null */
    private show(item: MediaItem, url: string, original: string | null): HTMLElement {
        const { el, attrs } = item;
        const kind = item.kind as MediaKind;
        // 不泄露来路：图床看不到是哪个页面在引用。<video>、<audio> 没有这个属性的标准定义，
        // 它们靠全站的 Referrer-Policy 响应头；这里照样写上，不依赖页面怎么配置
        // 代取的把原地址写在 data-src 上：复制到别的笔记里粘贴时认它（externalSrcAttr），不会存下代取地址
        const common = {
            src: url,
            'data-src': original !== null && url !== original ? original : null,
            referrerpolicy: 'no-referrer',
        };
        const media =
            kind === 'image'
                ? element('img', {
                      ...common,
                      alt: String(attrs.alt ?? ''),
                      loading: 'lazy',
                      width: attrs.width ? String(attrs.width) : null,
                  })
                : element(kind, { ...common, controls: '', preload: 'metadata', title: attrs.title || null });
        media.addEventListener(
            'error',
            () => {
                if (media.parentNode !== el) return;
                const proxied = original !== null && url !== original;
                if (proxied) this.proxyFailed.add(original);
                this.paintFailed(item, original, proxied);
            },
            { once: true },
        );
        el.classList.add('sn-media-loaded');
        el.replaceChildren(media);
        return media;
    }

    /** 加载失败。代取的图片多一个「直接加载」：有的图床拦 Cloudflare 的地址，直连要用户自己点 */
    private paintFailed(item: MediaItem, original: string | null, proxied: boolean) {
        const { el } = item;
        el.classList.remove('sn-media-loaded');
        const parts: Node[] = [
            span('sn-media-hint', original ? TEXT.externalFailed[item.kind as MediaKind] : TEXT.attachmentFailed),
        ];
        if (original) parts.push(element('a', { class: 'sn-media-origin', href: original, ...LINK_ATTRS }, [original]));
        if (original && proxied) {
            const button = element('button', { type: 'button', class: 'sn-media-direct' }, [TEXT.externalLoadDirectly]);
            button.addEventListener('click', (event) => {
                event.preventDefault();
                this.loaded.add(original);
                this.paint(item);
                this.notify();
            });
            parts.push(button);
        }
        el.replaceChildren(element('div', { class: 'sn-media-placeholder sn-media-failed' }, parts));
    }
}
