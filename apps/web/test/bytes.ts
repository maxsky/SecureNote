// 比较两段字节。几 MiB 的数据不要用 toEqual：它逐个元素做深比较，17 MiB 要一秒多（CI 上因此超时）。
// 这里先比长度，再整体比较；不一样时报出第一个不同的位置，方便看出错在哪一块。
import { expect } from 'vitest';

export function expectSameBytes(actual: Uint8Array, expected: Uint8Array): void {
    expect(actual.length, '长度').toBe(expected.length);
    if (
        Buffer.from(actual.buffer, actual.byteOffset, actual.length).equals(
            Buffer.from(expected.buffer, expected.byteOffset, expected.length),
        )
    ) {
        return;
    }
    const at = actual.findIndex((value, i) => value !== expected[i]);
    expect.fail(`第 ${at} 个字节不同：${actual[at]} ≠ ${expected[at]}`);
}
