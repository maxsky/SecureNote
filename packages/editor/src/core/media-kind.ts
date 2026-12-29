// 按地址的扩展名判断是图片、视频还是音频（规范 4.4.1）。
// 不依赖 URL 构造函数：相对地址、非法地址也要能给出结果，不能抛错。
import type { MediaKind } from './types';

export interface MediaKindResult {
    /** 最终按什么渲染。无法识别时一律回落到 image（规范：其余按图片处理） */
    kind: MediaKind;
    /** 识别到的扩展名（小写，不含点）；没有扩展名时为 null */
    ext: string | null;
    /** kind 的依据：ext = 命中视频、音频扩展名表；mime = data: 地址的 MIME；fallback = 没有依据，按图片兜底 */
    by: 'ext' | 'mime' | 'fallback';
}

const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v']);
const AUDIO_EXT = new Set(['mp3', 'm4a', 'wav', 'ogg']);

export function mediaKindFromUrl(input: unknown): MediaKindResult {
    const fallback: MediaKindResult = { kind: 'image', ext: null, by: 'fallback' };
    if (typeof input !== 'string') return fallback;
    const url = input.trim();
    if (!url) return fallback;

    // data: 地址没有路径，看 MIME
    const data = /^data:([a-z0-9.+-]+)\/[a-z0-9.+-]+/i.exec(url);
    if (data) {
        const top = data[1]!.toLowerCase();
        return top === 'video' || top === 'audio' ? { kind: top, ext: null, by: 'mime' } : fallback;
    }
    // 其余的 data: 和 blob:（不透明的 UUID）没有任何类型信息
    if (/^(data|blob):/i.test(url)) return fallback;

    // 其它没有层级路径的协议（javascript:、mailto:、sn-attachment: ……）：冒号后面不是路径，不猜。
    // 单个字母的「协议」是 Windows 盘符（C:\a.mp4），按路径处理。
    if (/^[a-z][a-z0-9+.-]+:(?!\/\/)/i.test(url)) return fallback;

    // 去掉片段和查询串（先 # 后 ?，顺序不能反：片段里可以含 ?）
    let path = url;
    const hash = path.indexOf('#');
    if (hash >= 0) path = path.slice(0, hash);
    const query = path.indexOf('?');
    if (query >= 0) path = path.slice(0, query);

    // 去掉协议和主机，避免把 "https://example.com" 的 ".com" 当扩展名
    const scheme = /^[a-z][a-z0-9+.-]*:\/\/[^/]*/i.exec(path);
    if (scheme) path = path.slice(scheme[0].length);
    else if (path.startsWith('//')) path = path.replace(/^\/\/[^/]*/, '');

    // 取最后一段路径（Windows 路径的反斜杠也算分隔符）
    const segment = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
    const dot = segment.lastIndexOf('.');
    // 没有点、点在开头（".mp4" 这种隐藏文件按无扩展名）、点在结尾
    if (dot <= 0 || dot === segment.length - 1) return fallback;

    let ext = segment.slice(dot + 1);
    try {
        ext = decodeURIComponent(ext);
    } catch {
        // 非法的百分号编码，按原样比较
    }
    ext = ext.toLowerCase();
    // 扩展名只可能是字母数字；否则视为无扩展名（例如 "v1.2-beta" 这种路径段）
    if (!/^[a-z0-9]{1,8}$/.test(ext)) return fallback;

    if (VIDEO_EXT.has(ext)) return { kind: 'video', ext, by: 'ext' };
    if (AUDIO_EXT.has(ext)) return { kind: 'audio', ext, by: 'ext' };
    return { kind: 'image', ext, by: 'fallback' };
}

/** 外部媒体只允许 `https://`（规范 4.4.1） */
export function isLoadableExternalUrl(url: unknown): url is string {
    return typeof url === 'string' && /^https:\/\/[^\s/]+/i.test(url.trim());
}

/** `http://` 的媒体地址：显示为指向原地址的链接，不交给浏览器加载 */
export function isInsecureHttpUrl(url: unknown): url is string {
    return typeof url === 'string' && /^http:\/\/[^\s/]+/i.test(url.trim());
}

/** 链接只允许 http、https、mailto（规范 4.2） */
export function isAllowedLinkHref(href: unknown): href is string {
    return typeof href === 'string' && /^(https?:\/\/|mailto:)/i.test(href.trim());
}

/** 占位框上显示的来源域名。取不到时返回空字符串 */
export function hostnameOf(url: string): string {
    const match = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/?#:]*)/i.exec(url.trim());
    return match?.[1]?.toLowerCase() ?? '';
}
