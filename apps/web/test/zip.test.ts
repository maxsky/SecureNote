// ZIP 的写入和读取（app/utils/helper/zip.ts）：导出导入靠它。
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
    crc32,
    crc32Finish,
    crc32Update,
    CRC_INIT,
    ZipFormatError,
    ZipReader,
    ZipWriter,
} from '../app/utils/helper/zip';

const text = (value: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(value);

/** 一段内容可预测的字节。 */
function bytes(length: number, seed = 0): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) % 251;
    return out;
}

describe('CRC-32', () => {
    it('与公认的测试值一致', () => {
        expect(crc32(text('123456789'))).toBe(0xcbf43926);
        expect(crc32(new Uint8Array(0))).toBe(0);
    });

    it('分段计算与一次算完结果相同', () => {
        const data = bytes(10_000, 3);
        let state = CRC_INIT;
        for (let at = 0; at < data.length; at += 777) state = crc32Update(state, data.subarray(at, at + 777));
        expect(crc32Finish(state)).toBe(crc32(data));
    });
});

describe('写入再读回', () => {
    it('文字、二进制、Blob 三种内容都原样读回；文件名可以是中文', async () => {
        const zip = new ZipWriter(new Date(2026, 10, 27, 9, 30, 0));
        zip.add('manifest.json', '{"kind":"securenote-export"}');
        zip.add('markdown/工作/周报（2）.md', '# 周报\n\n正文');
        zip.add('notes/a.bin', bytes(5000, 1));
        await zip.addBlob('attachments/x/图片.png', new Blob([bytes(70_000, 2), bytes(30_000, 5)]));
        zip.add('empty.txt', '');
        const blob = zip.finish();
        expect(blob.type).toBe('application/zip');

        const reader = await ZipReader.open(blob);
        expect(reader.entries.map((entry) => entry.path)).toEqual([
            'manifest.json',
            'markdown/工作/周报（2）.md',
            'notes/a.bin',
            'attachments/x/图片.png',
            'empty.txt',
        ]);
        expect(await reader.text(reader.find('manifest.json')!)).toBe('{"kind":"securenote-export"}');
        expect(await reader.text(reader.find('markdown/工作/周报（2）.md')!)).toBe('# 周报\n\n正文');
        expect(await reader.bytes(reader.find('notes/a.bin')!)).toEqual(bytes(5000, 1));
        const image = reader.find('attachments/x/图片.png')!;
        expect(image.size).toBe(100_000);
        const expected = new Uint8Array(100_000);
        expected.set(bytes(70_000, 2));
        expected.set(bytes(30_000, 5), 70_000);
        expect(await reader.bytes(image)).toEqual(expected);
        expect(image.crc).toBe(crc32(expected));
        expect((await reader.blob(reader.find('empty.txt')!)).size).toBe(0);
        expect(reader.find('nope')).toBeUndefined();
    });

    it('空的包也是合法的', async () => {
        const reader = await ZipReader.open(new ZipWriter().finish());
        expect(reader.entries).toEqual([]);
    });

    it('ZIP64 的字段：写得出来，也读得回去', async () => {
        const zip = new ZipWriter({ forceZip64: true });
        zip.add('a.txt', 'alpha');
        await zip.addBlob('dir/b.bin', new Blob([bytes(3000, 9)]));
        const blob = zip.finish();
        const reader = await ZipReader.open(blob);
        expect(reader.entries.map((entry) => [entry.path, entry.size])).toEqual([
            ['a.txt', 5],
            ['dir/b.bin', 3000],
        ]);
        expect(await reader.text(reader.entries[0]!)).toBe('alpha');
        expect(await reader.bytes(reader.entries[1]!)).toEqual(bytes(3000, 9));
        // 普通的包比它小：没有那些扩展字段
        const plain = new ZipWriter();
        plain.add('a.txt', 'alpha');
        await plain.addBlob('dir/b.bin', new Blob([bytes(3000, 9)]));
        expect(plain.finish().size).toBeLessThan(blob.size);
    });
});

describe('读别的工具打的包', () => {
    /** 手工拼一个只有一个条目的 ZIP，条目是 deflate 压缩的。 */
    function deflatedZip(path: string, content: Uint8Array<ArrayBuffer>, flags = 0): Blob {
        const name = text(path);
        const compressed = new Uint8Array(deflateRawSync(content));
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, flags, true);
        local.setUint16(8, 8, true);
        local.setUint32(14, crc32(content), true);
        local.setUint32(18, compressed.length, true);
        local.setUint32(22, content.length, true);
        local.setUint16(26, name.length, true);
        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(8, flags, true);
        central.setUint16(10, 8, true);
        central.setUint32(16, crc32(content), true);
        central.setUint32(20, compressed.length, true);
        central.setUint32(24, content.length, true);
        central.setUint16(28, name.length, true);
        central.setUint32(42, 0, true);
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, 1, true);
        end.setUint16(10, 1, true);
        end.setUint32(12, 46 + name.length, true);
        end.setUint32(16, 30 + name.length + compressed.length, true);
        return new Blob([local.buffer, name, compressed, central.buffer, name, end.buffer]);
    }

    it('deflate 压缩的条目能解开', async () => {
        const content = text('# 标题\n\n'.repeat(500));
        const reader = await ZipReader.open(deflatedZip('笔记.md', content));
        const entry = reader.find('笔记.md')!;
        expect(entry.compressedSize).toBeLessThan(entry.size);
        expect(await reader.bytes(entry)).toEqual(content);
    });

    it('加密的包、不是 ZIP 的文件、被截断的包：明确地拒绝', async () => {
        await expect(ZipReader.open(deflatedZip('a', text('x'), 1))).rejects.toBeInstanceOf(ZipFormatError);
        await expect(ZipReader.open(new Blob([text('这不是一个压缩包')]))).rejects.toBeInstanceOf(ZipFormatError);
        await expect(ZipReader.open(new Blob([]))).rejects.toBeInstanceOf(ZipFormatError);

        const zip = new ZipWriter();
        zip.add('a.txt', bytes(2000));
        const whole = zip.finish();
        // 砍掉开头：目录还在，但它记的位置已经超出了文件
        await expect(ZipReader.open(whole.slice(100))).rejects.toBeInstanceOf(ZipFormatError);
        // 砍掉结尾：找不到目录
        await expect(ZipReader.open(whole.slice(0, whole.size - 30))).rejects.toBeInstanceOf(ZipFormatError);
    });
});
