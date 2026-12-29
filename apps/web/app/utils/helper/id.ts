// 条目的主键和变更 id 都由客户端生成（docs/08-data-model.md 第 1 节）。

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

/**
 * UUIDv7：前 48 位是毫秒时间戳，其余是随机数。
 * 相比完全随机的 v4，它按生成时间大致有序，同一时期创建的条目在数据库的索引里挨在一起。
 */
export function uuidv7(now: number = Date.now()): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    // 时间戳超出 32 位，不能用位运算，按字节逐个取
    let rest = now;
    for (let i = 5; i >= 0; i--) {
        bytes[i] = rest % 256;
        rest = Math.floor(rest / 256);
    }
    bytes[6] = (bytes[6]! & 0x0f) | 0x70; // 版本 7
    bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 变体
    const hex = Array.from(bytes, (byte) => HEX[byte]!);
    return [
        hex.slice(0, 4).join(''),
        hex.slice(4, 6).join(''),
        hex.slice(6, 8).join(''),
        hex.slice(8, 10).join(''),
        hex.slice(10, 16).join(''),
    ].join('-');
}

/**
 * 一次写操作的变更 id。同一次操作重试时要用同一个，服务端靠它识别重复的请求
 * （docs/09-sync-protocol.md 第 5.3 节）。
 */
export const newMutationId = (): string => crypto.randomUUID();
