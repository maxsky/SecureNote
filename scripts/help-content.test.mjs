// 官网帮助文章的转换（apps/site/scripts/lib/help-content.mjs）：代码段的高亮、行内元素两边的空格。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { HELP_DIR, parseHelpPage } from '../apps/site/scripts/lib/help-content.mjs';
import en from '../apps/web/app/features/auth/core/texts/en.ts';
import zh from '../apps/web/app/features/auth/core/texts/zh-CN.ts';

const html = (body) => parseHelpPage(`---\ndescription: d\n---\n\n# t\n\n${body}\n`, 'zh-CN', 'access').html;

test('链接、加粗、行内代码和文字之间有空格，挨着标点的、已有空格的不补', () => {
    assert.equal(
        html('先[导出](backup.md)再**删除**它，**完成**。'),
        '<p>先 <a href="/zh/help/backup/">导出</a> 再 <strong>删除</strong> 它，<strong>完成</strong>。</p>\n',
    );
    assert.equal(html('填 `a` 或`b`'), '<p>填 <code>a</code> 或 <code>b</code></p>\n');
});

test('代码段按语言高亮，内容不变', () => {
    const out = html('```bash\nyarn deploy --config a.jsonc   # 说明 <名字>\n```');
    assert.match(out, /<span class="hljs-built_in">yarn<\/span>/);
    assert.match(out, /<span class="hljs-attr">--config<\/span>/);
    assert.match(out, /<span class="hljs-comment"># 说明 &lt;名字&gt;<\/span>/);
    assert.equal(out.replace(/<[^>]+>/g, ''), 'yarn deploy --config a.jsonc   # 说明 &lt;名字&gt;\n\n');
});

test('只有行首的命令上色，参数里同名的不上', () => {
    const out = html('```bash\ngit clone x\ncorepack enable\n```');
    assert.deepEqual(
        [...out.matchAll(/<span[^>]*>([^<]+)/g)].map((m) => m[1]),
        ['git', 'corepack'],
    );
});

test('图表源码和纯文字只转义，不高亮', () => {
    assert.match(html('```mermaid\nA --> B<x>\n```'), /<pre><code>A --> B&lt;x>\n<\/code><\/pre>/);
});

test('没写语言、不支持的语言报错', () => {
    assert.throws(() => html('```\nx\n```'), /language/);
    assert.throws(() => html('```ruby\nx\n```'), /language/);
});

test('网页认领页链到的「已经在用了，想换区域」一节，中英文都在', () => {
    for (const [locale, text] of [
        ['zh-CN', zh],
        ['en', en],
    ]) {
        const source = readFileSync(join(HELP_DIR, locale, 'deploy.md'), 'utf8');
        assert.ok(parseHelpPage(source, locale, 'deploy').anchors.has(text.regions.helpAnchor), locale);
    }
});
