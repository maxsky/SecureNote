// ZIP 的写入和读取，导出导入和下载备份用（docs/16-deployment.md 第 8.1 节）。
//
// 写入只「存储」不压缩：不引入压缩库，不压缩的 ZIP 任何解压工具都能打开，而导出里占地方的是附件，
// 图片和视频本来就压不动。文件名按 UTF-8 写（通用标志位第 11 位）。
// 超过 4 GiB 的文件和包用 ZIP64 的扩展字段，一个带着几个 GB 附件的实例也能导出成一个包。
//
// 附件以 Blob 的形式加入：浏览器把大的 Blob 放在磁盘上，写入器只是把它们按顺序串起来，
// 不会把整个包读进内存。
//
// 读取除了「存储」还认「deflate」（别的工具重新打包过的导出文件多半是压缩的），用浏览器自带的解压流。

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

/** 分段计算 CRC-32：state 从 CRC_INIT 开始，每段更新一次，最后 crc32Finish。 */
export const CRC_INIT = 0xffffffff;

export function crc32Update(state: number, bytes: Uint8Array): number {
    let crc = state;
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    return crc;
}

export const crc32Finish = (state: number): number => (state ^ 0xffffffff) >>> 0;

export const crc32 = (bytes: Uint8Array): number => crc32Finish(crc32Update(CRC_INIT, bytes));

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** 32 位字段放不下时写这个值，真正的数在 ZIP64 的扩展字段里 */
const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;
const EXTRA_ZIP64 = 0x0001;

const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

interface WrittenEntry {
    name: Uint8Array<ArrayBuffer>;
    crc: number;
    size: number;
    offset: number;
    time: number;
    date: number;
}

/** MS-DOS 的日期和时间格式，ZIP 用它记修改时间。 */
function dosTime(date: Date): { time: number; date: number } {
    return {
        time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
        date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    };
}

const setUint64 = (view: DataView, offset: number, value: number): void =>
    view.setBigUint64(offset, BigInt(value), true);

export interface ZipWriterOptions {
    /** 写进每个条目的修改时间 */
    now?: Date;
    /** 不管大小一律用 ZIP64 的字段。只为测试：真正超过 4 GiB 的包测试里造不出来 */
    forceZip64?: boolean;
}

export class ZipWriter {
    private readonly parts: BlobPart[] = [];
    private readonly entries: WrittenEntry[] = [];
    private readonly now: Date;
    private readonly forceZip64: boolean;
    private offset = 0;

    constructor(options: ZipWriterOptions | Date = {}) {
        const resolved = options instanceof Date ? { now: options } : options;
        this.now = resolved.now ?? new Date();
        this.forceZip64 = resolved.forceZip64 ?? false;
    }

    /** 已经写了多少字节（不含最后的目录）。 */
    get size(): number {
        return this.offset;
    }

    /** 加一个文件。路径用正斜杠分隔。同一个路径加两次会得到两个同名的条目，调用方自己保证不重复。 */
    add(path: string, content: Uint8Array | string): void {
        const data = typeof content === 'string' ? encoder.encode(content) : content;
        this.appendEntry(path, data as Uint8Array<ArrayBuffer>, data.length, crc32(data));
    }

    /**
     * 加一个文件，内容是一个 Blob（附件）。内容不会留在内存里：
     * 这里只为了算校验值把它流式地读一遍，写进包里的是 Blob 本身。
     */
    async addBlob(path: string, blob: Blob): Promise<void> {
        let state = CRC_INIT;
        const reader = blob.stream().getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            state = crc32Update(state, value);
        }
        this.appendEntry(path, blob, blob.size, crc32Finish(state));
    }

    /**
     * 把另一个写入器里已经写好的条目原样接在后面。
     * 用在「先写的东西要排在后面」的时候：例如清单要在最前面，而它的内容要等别的都写完才知道。
     */
    append(other: ZipWriter): void {
        for (const entry of other.entries) this.entries.push({ ...entry, offset: entry.offset + this.offset });
        this.parts.push(...other.parts);
        this.offset += other.offset;
    }

    private appendEntry(path: string, data: BlobPart, size: number, crc: number): void {
        const name = encoder.encode(path);
        if (name.length > MAX16) throw new Error('A file name in the ZIP is too long');
        const { time, date } = dosTime(this.now);
        const entry: WrittenEntry = { name, crc, size, offset: this.offset, time, date };
        const zip64 = this.forceZip64 || size >= MAX32;
        // 本地文件头里的 ZIP64 字段：原始大小和压缩后的大小，各 8 字节
        const extra = zip64 ? 20 : 0;

        const header = new DataView(new ArrayBuffer(30 + extra));
        header.setUint32(0, SIG_LOCAL, true);
        header.setUint16(4, zip64 ? 45 : 20, true); // 解压所需的版本
        header.setUint16(6, 0x0800, true); // 文件名是 UTF-8
        header.setUint16(8, METHOD_STORE, true);
        header.setUint16(10, time, true);
        header.setUint16(12, date, true);
        header.setUint32(14, crc, true);
        header.setUint32(18, zip64 ? MAX32 : size, true);
        header.setUint32(22, zip64 ? MAX32 : size, true);
        header.setUint16(26, name.length, true);
        header.setUint16(28, extra, true);
        if (zip64) {
            header.setUint16(30, EXTRA_ZIP64, true);
            header.setUint16(32, 16, true);
            setUint64(header, 34, size);
            setUint64(header, 42, size);
        }

        // 文件名排在扩展字段前面
        this.parts.push(header.buffer.slice(0, 30), name);
        if (zip64) this.parts.push(header.buffer.slice(30));
        this.parts.push(data);
        this.offset += 30 + name.length + extra + size;
        this.entries.push(entry);
    }

    /** 写入目录，得到完整的 ZIP。 */
    finish(): Blob {
        const start = this.offset;
        let directorySize = 0;
        for (const entry of this.entries) {
            const bigSize = this.forceZip64 || entry.size >= MAX32;
            const bigOffset = this.forceZip64 || entry.offset >= MAX32;
            // 目录里的 ZIP64 字段只放 32 位放不下的那几项，顺序固定：原始大小、压缩后的大小、偏移
            const extra = bigSize || bigOffset ? 4 + (bigSize ? 16 : 0) + (bigOffset ? 8 : 0) : 0;
            const record = new DataView(new ArrayBuffer(46 + extra));
            record.setUint32(0, SIG_CENTRAL, true);
            record.setUint16(4, 45, true);
            record.setUint16(6, extra > 0 ? 45 : 20, true);
            record.setUint16(8, 0x0800, true);
            record.setUint16(10, METHOD_STORE, true);
            record.setUint16(12, entry.time, true);
            record.setUint16(14, entry.date, true);
            record.setUint32(16, entry.crc, true);
            record.setUint32(20, bigSize ? MAX32 : entry.size, true);
            record.setUint32(24, bigSize ? MAX32 : entry.size, true);
            record.setUint16(28, entry.name.length, true);
            record.setUint16(30, extra, true);
            record.setUint32(42, bigOffset ? MAX32 : entry.offset, true);
            if (extra > 0) {
                let at = 46;
                record.setUint16(at, EXTRA_ZIP64, true);
                record.setUint16(at + 2, extra - 4, true);
                at += 4;
                if (bigSize) {
                    setUint64(record, at, entry.size);
                    setUint64(record, at + 8, entry.size);
                    at += 16;
                }
                if (bigOffset) setUint64(record, at, entry.offset);
            }
            this.parts.push(record.buffer.slice(0, 46), entry.name);
            if (extra > 0) this.parts.push(record.buffer.slice(46));
            directorySize += 46 + entry.name.length + extra;
        }

        const count = this.entries.length;
        const zip64 = this.forceZip64 || count >= MAX16 || directorySize >= MAX32 || start >= MAX32;
        if (zip64) {
            const end64 = new DataView(new ArrayBuffer(56));
            end64.setUint32(0, SIG_END64, true);
            setUint64(end64, 4, 44); // 这条记录余下的长度
            end64.setUint16(12, 45, true);
            end64.setUint16(14, 45, true);
            setUint64(end64, 24, count);
            setUint64(end64, 32, count);
            setUint64(end64, 40, directorySize);
            setUint64(end64, 48, start);
            const locator = new DataView(new ArrayBuffer(20));
            locator.setUint32(0, SIG_LOCATOR64, true);
            setUint64(locator, 8, start + directorySize);
            locator.setUint32(16, 1, true);
            this.parts.push(end64.buffer, locator.buffer);
        }
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, SIG_END, true);
        end.setUint16(8, Math.min(count, MAX16), true);
        end.setUint16(10, Math.min(count, MAX16), true);
        end.setUint32(12, Math.min(directorySize, MAX32), true);
        end.setUint32(16, Math.min(start, MAX32), true);
        this.parts.push(end.buffer);
        return new Blob(this.parts, { type: 'application/zip' });
    }
}

// ---------------------------------------------------------------- 读取

export interface ZipEntry {
    /** 包里的路径，正斜杠分隔 */
    path: string;
    /** 解压后的字节数 */
    size: number;
    compressedSize: number;
    crc: number;
    method: number;
    /** 本地文件头在包里的位置 */
    offset: number;
}

/** 这不是一个能读的 ZIP：不完整、加密的，或者用了不认识的压缩方式。 */
export class ZipFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ZipFormatError';
    }
}

const viewOf = async (blob: Blob): Promise<DataView> => new DataView(await blob.arrayBuffer());

const getUint64 = (view: DataView, offset: number): number => {
    const value = view.getBigUint64(offset, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFormatError('A number in the ZIP is out of range');
    return Number(value);
};

/**
 * 读一个 ZIP 文件。只读目录，内容用到哪个取哪个：包可能有几个 GB，不能整个读进内存。
 */
export class ZipReader {
    private readonly byPath: Map<string, ZipEntry>;

    private constructor(
        private readonly file: Blob,
        readonly entries: ZipEntry[],
    ) {
        this.byPath = new Map(entries.map((entry) => [entry.path, entry]));
    }

    static async open(file: Blob): Promise<ZipReader> {
        // 目录的结束记录在文件末尾，后面最多跟 65535 字节的注释
        const tailSize = Math.min(file.size, 22 + MAX16 + 20);
        const tailStart = file.size - tailSize;
        const tail = await viewOf(file.slice(tailStart));
        let at = -1;
        for (let i = tail.byteLength - 22; i >= 0; i--) {
            if (tail.getUint32(i, true) === SIG_END) {
                at = i;
                break;
            }
        }
        if (at < 0) throw new ZipFormatError('Not a ZIP file');

        let count = tail.getUint16(at + 10, true);
        let directorySize = tail.getUint32(at + 12, true);
        let directoryStart = tail.getUint32(at + 16, true);
        if (count === MAX16 || directorySize === MAX32 || directoryStart === MAX32) {
            // ZIP64：结束记录前面紧挨着一个定位记录，指向真正的结束记录
            const locatorAt = at - 20;
            if (locatorAt < 0 || tail.getUint32(locatorAt, true) !== SIG_LOCATOR64) {
                throw new ZipFormatError('The ZIP directory is incomplete');
            }
            const end64 = await viewOf(file.slice(getUint64(tail, locatorAt + 8), getUint64(tail, locatorAt + 8) + 56));
            if (end64.byteLength < 56 || end64.getUint32(0, true) !== SIG_END64) {
                throw new ZipFormatError('The ZIP directory is incomplete');
            }
            count = getUint64(end64, 32);
            directorySize = getUint64(end64, 40);
            directoryStart = getUint64(end64, 48);
        }
        if (directoryStart + directorySize > file.size) throw new ZipFormatError('The ZIP directory is incomplete');

        const directory = await viewOf(file.slice(directoryStart, directoryStart + directorySize));
        const entries: ZipEntry[] = [];
        let position = 0;
        for (let i = 0; i < count; i++) {
            if (position + 46 > directory.byteLength || directory.getUint32(position, true) !== SIG_CENTRAL) {
                throw new ZipFormatError('The ZIP directory is damaged');
            }
            const flags = directory.getUint16(position + 8, true);
            const method = directory.getUint16(position + 10, true);
            const nameLength = directory.getUint16(position + 28, true);
            const extraLength = directory.getUint16(position + 30, true);
            const commentLength = directory.getUint16(position + 32, true);
            let compressedSize = directory.getUint32(position + 20, true);
            let size = directory.getUint32(position + 24, true);
            let offset = directory.getUint32(position + 42, true);
            const nameStart = position + 46;
            const path = decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + nameStart, nameLength));

            // ZIP64 的扩展字段里按固定的顺序放着 32 位放不下的那几项
            let extraAt = nameStart + nameLength;
            const extraEnd = extraAt + extraLength;
            while (extraAt + 4 <= extraEnd) {
                const id = directory.getUint16(extraAt, true);
                const length = directory.getUint16(extraAt + 2, true);
                if (id === EXTRA_ZIP64) {
                    let field = extraAt + 4;
                    if (size === MAX32) {
                        size = getUint64(directory, field);
                        field += 8;
                    }
                    if (compressedSize === MAX32) {
                        compressedSize = getUint64(directory, field);
                        field += 8;
                    }
                    if (offset === MAX32) offset = getUint64(directory, field);
                }
                extraAt += 4 + length;
            }

            if (flags & 1) throw new ZipFormatError('Encrypted ZIP files are not supported');
            // 目录条目（以斜杠结尾）不是文件
            if (!path.endsWith('/')) {
                entries.push({
                    path,
                    size,
                    compressedSize,
                    crc: directory.getUint32(position + 16, true),
                    method,
                    offset,
                });
            }
            position = extraEnd + commentLength;
        }
        return new ZipReader(file, entries);
    }

    find(path: string): ZipEntry | undefined {
        return this.byPath.get(path);
    }

    /** 一个条目的内容。「存储」的条目直接是包的一段，不复制；压缩过的边读边解压。 */
    async blob(entry: ZipEntry): Promise<Blob> {
        const header = await viewOf(this.file.slice(entry.offset, entry.offset + 30));
        if (header.byteLength < 30 || header.getUint32(0, true) !== SIG_LOCAL) {
            throw new ZipFormatError('A ZIP file header is damaged');
        }
        const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        const raw = this.file.slice(start, start + entry.compressedSize);
        if (raw.size !== entry.compressedSize) throw new ZipFormatError('The ZIP is incomplete');
        if (entry.method === METHOD_STORE) return raw;
        if (entry.method !== METHOD_DEFLATE) throw new ZipFormatError('The ZIP uses an unsupported compression method');
        return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    }

    async bytes(entry: ZipEntry): Promise<Uint8Array> {
        return new Uint8Array(await (await this.blob(entry)).arrayBuffer());
    }

    async text(entry: ZipEntry): Promise<string> {
        return decoder.decode(await this.bytes(entry));
    }
}
