// 生成指定字节数（UTF-8）的 Markdown：中英文混合，含标题、列表、任务、引用、代码块、表格、公式、链接。
// 用固定种子的伪随机数，保证每次生成的内容一样。
export function generateMarkdown(targetBytes: number, seed = 42): string {
    let s = seed >>> 0;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]!;
    const zh = [
        '笔记系统的编辑器是一个独立的包',
        '富文本笔记以文档结构为准',
        '每次保存时派生一份 Markdown',
        '预览与只读渲染器共用同一套代码',
        '外部媒体默认需要点击后才加载',
        '公式和图表按需加载对应的库',
        '源码原样保存，一字不改',
        '分栏视图需要滚动同步',
        '长文档的渲染放到空闲时进行',
        '附件用自定义的地址前缀引用',
    ];
    const en = [
        'The quick brown fox jumps over the lazy dog.',
        'Markdown source is stored verbatim.',
        'CodeMirror 6 virtualizes the viewport.',
        'Tiptap is built on top of ProseMirror.',
        'Content Security Policy blocks inline scripts.',
        'Lazy loading keeps the initial bundle small.',
    ];
    const sentence = () => (rnd() < 0.6 ? pick(zh) + pick(['，', '；', '。']) + pick(zh) + '。' : pick(en));
    const inline = () => {
        const r = rnd();
        if (r < 0.12) return `**${pick(zh)}**`;
        if (r < 0.2) return `*${pick(en).slice(0, 20)}*`;
        if (r < 0.28) return `\`${pick(['const a = 1', 'npm run build', 'editor.getJSON()', 'SELECT * FROM notes'])}\``;
        if (r < 0.34) return `[${pick(zh).slice(0, 6)}](https://example.com/docs/${Math.floor(rnd() * 1000)})`;
        if (r < 0.38) return `$x_{${Math.floor(rnd() * 9)}}^2 + y$`;
        if (r < 0.41) return `~~${pick(zh).slice(0, 5)}~~`;
        return sentence();
    };
    const paragraph = () => Array.from({ length: 2 + Math.floor(rnd() * 4) }, inline).join(' ');
    const code = () => {
        const lang = pick(['ts', 'python', 'sql', 'bash', 'json']);
        const lines = Array.from(
            { length: 4 + Math.floor(rnd() * 12) },
            (_, i) =>
                `${'  '.repeat(i % 3)}${pick(['const value', 'function run', 'return result', 'if (ok)', 'await fetch'])}_${i} = ${Math.floor(rnd() * 1e6)} // ${pick(zh).slice(0, 8)}`,
        );
        return '```' + lang + '\n' + lines.join('\n') + '\n```';
    };
    const table = () => {
        const rows = 3 + Math.floor(rnd() * 6);
        const out = ['| 名称 | 说明 | Value |', '| --- | --- | ---: |'];
        for (let i = 0; i < rows; i += 1)
            out.push(`| ${pick(zh).slice(0, 6)} | ${pick(en).slice(0, 24)} **${i}** | ${Math.floor(rnd() * 10000)} |`);
        return out.join('\n');
    };
    const list = () =>
        Array.from({ length: 3 + Math.floor(rnd() * 5) }, (_, i) => `${i % 3 === 2 ? '  ' : ''}- ${inline()}`).join(
            '\n',
        );
    const tasks = () =>
        Array.from({ length: 2 + Math.floor(rnd() * 4) }, () => `- [${rnd() < 0.5 ? 'x' : ' '}] ${pick(zh)}`).join(
            '\n',
        );
    const ordered = () =>
        Array.from({ length: 3 + Math.floor(rnd() * 4) }, (_, i) => `${i + 1}. ${sentence()}`).join('\n');
    const quote = () => `> ${sentence()}\n> ${sentence()}`;
    const math = () => `$$\n\\sum_{i=1}^{n} x_i^2 = ${Math.floor(rnd() * 100)}\n$$`;

    const enc = new TextEncoder();
    const blocks: string[] = [];
    let bytes = 0;
    let section = 0;
    const push = (b: string) => {
        blocks.push(b);
        bytes += enc.encode(b).length + 2;
    };
    push('# 一份很长的 Markdown 文档 / A very long Markdown document');
    while (bytes < targetBytes) {
        const r = rnd();
        if (r < 0.07) push(`## 第 ${(section += 1)} 节 Section ${section}`);
        else if (r < 0.1) push(`### ${pick(zh)}`);
        else if (r < 0.62) push(paragraph());
        else if (r < 0.72) push(list());
        else if (r < 0.77) push(tasks());
        else if (r < 0.82) push(ordered());
        else if (r < 0.9) push(code());
        else if (r < 0.95) push(table());
        else if (r < 0.98) push(quote());
        else push(math());
    }
    let text = blocks.join('\n\n');
    // 精确裁到目标字节数以内（按行裁，保证最后一行完整）
    while (enc.encode(text).length > targetBytes) text = text.slice(0, text.lastIndexOf('\n'));
    return text + '\n';
}
