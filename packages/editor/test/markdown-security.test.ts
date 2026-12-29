// @vitest-environment node
// 同一组安全断言在没有 DOM 的环境里也跑一遍（Worker 里就是这种环境）。
// 真正能测出「原始 HTML 被解析成节点」的是 markdown-security.jsdom.test.ts。
import { expect, test } from 'vitest';

import { markdownToDoc } from '../src/convert';
import { securityCases } from './fixtures/markdown-cases';
import { defineSecurityTests } from './shared/security';

test('这个文件在没有 DOM 的环境里跑', () => {
    expect(typeof document).toBe('undefined');
});

defineSecurityTests();

test('解析结果与有 DOM 的环境里逐字节相同', async () => {
    const result = Object.fromEntries(securityCases.map((c) => [c.id, markdownToDoc(c.md).doc]));
    await expect(JSON.stringify(result, null, 2)).toMatchFileSnapshot('./__snapshots__/security-parse.snap');
});
