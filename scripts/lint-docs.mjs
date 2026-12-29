// 检查（并可修正）文档里两类会导致渲染失败的 Markdown 写法。
//
// 1. 强调标记的边界紧贴标点。
//    按 CommonMark 的规则，结束的 ** 前面是标点、后面紧跟文字时，它不算结束标记，星号会原样显示出来。
//    例如「**通过。**在真实环境里」。开头的 ** 后面是标点、前面紧跟文字时同理。
//    修正办法：在标记外侧补一个空格。
//
// 2. 表格中间多出空行。
//    表格的行之间不能有空行，否则空行之后的部分不再是表格。
//
// 用法：
//   node scripts/lint-docs.mjs          只检查，有问题时以非零状态退出
//   node scripts/lint-docs.mjs --fix    就地修正
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const fix = process.argv.includes('--fix');

const isSpace = (ch) => ch === undefined || /\s/u.test(ch);
const isPunct = (ch) => ch !== undefined && /[\p{P}\p{S}]/u.test(ch);

/** 把行内代码的内容换成占位字符，保留两侧的反引号。这样代码里的星号不会被当成强调标记。 */
function maskInlineCode(line) {
    return line.replace(/(`+)(.+?)\1/g, (_, ticks, body) => ticks + 'x'.repeat(body.length) + ticks);
}

/** 返回这一行里需要补空格的位置（下标指向应当插入空格的地方）。 */
function emphasisIssues(line) {
    const masked = maskInlineCode(line);
    const inserts = [];
    const re = /\*\*(?!\s)(.+?)(?<!\s)\*\*/g;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
        const open = m.index;
        const close = m.index + m[0].length; // 结束标记之后的位置
        const inner = m[1];
        const before = masked[open - 1];
        const after = masked[close];
        // 结束标记：前面是标点，后面既不是空白也不是标点
        if (isPunct(inner.at(-1)) && !isSpace(after) && !isPunct(after)) inserts.push(close);
        // 开始标记：后面是标点，前面既不是空白也不是标点
        if (isPunct(inner[0]) && !isSpace(before) && !isPunct(before)) inserts.push(open);
    }
    return inserts;
}

const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line ?? '');
const isSeparatorRow = (line) => /^\s*\|[\s:|-]+\|\s*$/.test(line ?? '') && /-/.test(line ?? '');

/** 一行表格有几列。行内代码里的竖线和转义过的竖线不算分隔符。 */
function columnCount(line) {
    const masked = maskInlineCode(line).replace(/\\\|/g, 'xx').trim();
    return masked.replace(/^\|/, '').replace(/\|$/, '').split('|').length;
}

function lintFile(file) {
    const lines = readFileSync(file, 'utf8').split('\n');
    const problems = [];
    const out = [];
    let inFence = false;
    let expectedColumns = 0;

    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;

        if (!inFence) {
            // 表格的列数：每一行都应当与表头一致，否则多出的内容会被丢掉或者整行错位。只报告，不自动修
            if (isTableRow(line) && isSeparatorRow(lines[i + 1])) expectedColumns = columnCount(line);
            else if (!isTableRow(line)) expectedColumns = 0;
            else if (expectedColumns && !isSeparatorRow(line) && columnCount(line) !== expectedColumns) {
                problems.push({
                    line: i + 1,
                    kind: `table row has ${columnCount(line)} columns, the header has ${expectedColumns}`,
                    text: line.trim().slice(0, 60),
                });
            }

            // 表格中间的空行：上一行和下一行都是表格行，而且下一行不是一张新表的表头
            if (
                line.trim() === '' &&
                isTableRow(out.at(-1)) &&
                isTableRow(lines[i + 1]) &&
                !isSeparatorRow(lines[i + 2])
            ) {
                problems.push({ line: i + 1, kind: 'blank line inside a table', text: lines[i + 1].slice(0, 60) });
                if (fix) continue; // 丢掉这个空行
            }

            const inserts = emphasisIssues(line);
            if (inserts.length) {
                problems.push({
                    line: i + 1,
                    kind: 'emphasis marker touches punctuation',
                    text: line.trim().slice(0, 70),
                });
                if (fix) {
                    for (const pos of [...inserts].sort((a, b) => b - a))
                        line = `${line.slice(0, pos)} ${line.slice(pos)}`;
                }
            }
        }
        out.push(line);
    }

    if (fix && problems.length) writeFileSync(file, out.join('\n'));
    return problems;
}

// docs/ 和官网帮助（apps/site/content/）下的全部，再加根目录的 README（中英文）和 CHANGELOG
const files = [
    ...['docs', 'apps/site/content'].flatMap((dir) =>
        readdirSync(join(root, dir), { recursive: true })
            .filter((f) => f.endsWith('.md'))
            .sort()
            .map((f) => join(root, dir, f)),
    ),
    ...['README.md', 'README.en.md', 'CHANGELOG.md'].map((f) => join(root, f)).filter((f) => existsSync(f)),
];

let total = 0;
for (const file of files) {
    const problems = lintFile(file);
    total += problems.length;
    for (const p of problems)
        console.log(`${file.slice(root.length + 1).replace(/\\/g, '/')}:${p.line}  ${p.kind}  ${p.text}`);
}

if (total === 0) console.log('Docs check passed.');
else console.log(`\n${total} problem(s)${fix ? ', fixed' : '. Run `node scripts/lint-docs.mjs --fix` to fix them'}.`);
process.exit(total > 0 && !fix ? 1 : 0);
