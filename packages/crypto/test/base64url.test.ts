import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from '../src';

describe('Base64URL', () => {
    it('编码不带填充，使用 URL 安全的字符', () => {
        expect(toBase64Url(new Uint8Array([]))).toBe('');
        expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
        expect(toBase64Url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('-__-');
        expect(toBase64Url(new TextEncoder().encode('f'))).toBe('Zg');
        expect(toBase64Url(new TextEncoder().encode('fo'))).toBe('Zm8');
        expect(toBase64Url(new TextEncoder().encode('foobar'))).toBe('Zm9vYmFy');
    });

    it('解码是编码的逆运算', () => {
        for (let length = 0; length < 70; length++) {
            const bytes = crypto.getRandomValues(new Uint8Array(length));
            expect(Array.from(fromBase64Url(toBase64Url(bytes)))).toEqual(Array.from(bytes));
        }
    });

    it('与 Node 的 base64url 实现一致', () => {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    });

    it('拒绝不属于 Base64URL 的输入', () => {
        for (const bad of ['Zg==', 'Zm8=', 'a+b', 'a/b', 'a b', '中文', 'A']) {
            expect(() => fromBase64Url(bad), bad).toThrow(TypeError);
        }
    });
});
