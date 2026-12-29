/** 认图片类型要看的字节数。SVG 的声明、注释可能排在 <svg 前面，所以比别的格式要得多 */
export const SNIFF_BYTES = 1024;

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
    String.fromCharCode(...bytes.subarray(start, end));

/**
 * 按文件头认图片的类型，认不出是 null。不信图床说的类型；只有 SVG 是文字、没有文件头，两样都要对上。
 * @param declared 图床给的 Content-Type
 */
export function imageTypeOf(head: Uint8Array, declared: string | null): string | null {
    if (ascii(head, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
    if (ascii(head, 0, 3) === '\xff\xd8\xff') return 'image/jpeg';
    if (/^GIF8[79]a/.test(ascii(head, 0, 6))) return 'image/gif';
    if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
    // 主品牌可能是 mif1，avif 写在兼容的品牌里
    if (ascii(head, 4, 8) === 'ftyp' && /avi[fs]/.test(ascii(head, 8, 40))) return 'image/avif';
    if (ascii(head, 0, 2) === 'BM') return 'image/bmp';
    if (ascii(head, 0, 4) === '\0\0\x01\0') return 'image/x-icon';
    const svg = declared?.split(';')[0]!.trim().toLowerCase() === 'image/svg+xml';
    return svg && /<svg[\s>]/i.test(ascii(head, 0, SNIFF_BYTES)) ? 'image/svg+xml' : null;
}
