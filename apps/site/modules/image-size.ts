// 截图都是 2 倍图：拍的时候设备像素比是 2，页面上和图片预览里都按一半的尺寸显示，苹果的高清屏上一个像素对一个像素。
// 导入 WebP 时在地址后面加 ?2x，得到 { src, width, height }：src 和直接导入一样（构建后只有 hash 的地址），
// 宽高是显示的尺寸（CSS 像素），在构建时从文件头读出、除以 2。图片预览（app/lightbox/）打开前要知道它，这样不用在代码里手写，
// 换了截图也不会对不上；宽高不是偶数时构建失败。类型声明在 app/types/image-size.d.ts。
import { readFileSync } from 'node:fs';
import { addVitePlugin, defineNuxtModule } from '@nuxt/kit';

const QUERY = '?2x';
/** 2 倍图：图片的像素是显示尺寸的 2 倍 */
const DENSITY = 2;
/** 虚拟模块的前缀：\0 开头的模块别的插件不会处理 */
const PREFIX = '\0securenote-image-size:';

export interface ImageSize {
    width: number;
    height: number;
}

/**
 * WebP 文件头里的宽高。WebP 是 RIFF 容器，第一个块是三种之一：
 * VP8X（扩展格式，画布宽高各 24 位、存的是减 1 的值）、VP8L（无损，签名 0x2f 之后宽高各 14 位、减 1）、
 * VP8（有损，关键帧起始码 9d 01 2a 之后宽高各 16 位，低 14 位是尺寸）。
 */
export function webpSize(bytes: Uint8Array): ImageSize {
    const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
    if (bytes.length < 30 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WEBP') throw new Error('not a WebP file');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const uint24 = (offset: number) => view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16);
    const chunk = ascii(12, 4);
    if (chunk === 'VP8X') return { width: 1 + uint24(24), height: 1 + uint24(27) };
    if (chunk === 'VP8L') {
        if (view.getUint8(20) !== 0x2f) throw new Error('bad VP8L signature');
        const bits = view.getUint32(21, true);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ') {
        if (view.getUint8(23) !== 0x9d || view.getUint8(24) !== 0x01 || view.getUint8(25) !== 0x2a) {
            throw new Error('bad VP8 start code');
        }
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    }
    throw new Error(`unknown WebP chunk "${chunk}"`);
}

/** 2 倍图显示的尺寸：像素的一半。宽高不是 2 的倍数时报错 */
export function displaySize(pixels: ImageSize): ImageSize {
    if (pixels.width % DENSITY !== 0 || pixels.height % DENSITY !== 0) {
        throw new Error(`a ${DENSITY}x image must have even dimensions, got ${pixels.width}x${pixels.height}`);
    }
    return { width: pixels.width / DENSITY, height: pixels.height / DENSITY };
}

export default defineNuxtModule({
    meta: { name: 'securenote-site-image-size' },
    setup() {
        addVitePlugin({
            name: 'securenote-image-size',
            enforce: 'pre',
            async resolveId(source, importer) {
                if (!source.endsWith(QUERY)) return null;
                const image = source.slice(0, -QUERY.length);
                if (!image.endsWith('.webp')) throw new Error(`[image-size] only .webp is supported: ${source}`);
                const resolved = await this.resolve(image, importer, { skipSelf: true });
                if (!resolved) throw new Error(`[image-size] cannot resolve ${source} from ${importer}`);
                return `${PREFIX}${resolved.id}`;
            },
            load(id) {
                if (!id.startsWith(PREFIX)) return null;
                const file = id.slice(PREFIX.length);
                this.addWatchFile(file);
                let size: ImageSize;
                try {
                    size = displaySize(webpSize(readFileSync(file)));
                } catch (error) {
                    throw new Error(`[image-size] ${file}`, { cause: error });
                }
                return `import src from ${JSON.stringify(file)};\nexport default { src, width: ${size.width}, height: ${size.height} };\n`;
            },
        });
    },
});
