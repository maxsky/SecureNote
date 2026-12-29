// 量各入口的体积，并检查入口的拆分是否成立。
//
// 用法：node e2e/measure.mjs（需要先构建演示页）。结果打印出来，并写到 e2e/.results/sizes.json。
//
// 「入口的体积」指进页面就必须下载的脚本：入口文件和它静态引用的全部文件。
// 动态加载的部分（KaTeX、Mermaid、代码高亮、预览的 Worker）单独列出。
// viewer、rich、markdown 三个页面用的是 Vue 组件，数字里包含 Vue 运行时和演示页的外壳；
// viewer-core 页面直接调用 createViewer，不经过 Vue，它的数字就是只读渲染器自己的体积。
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const packageDir = resolve(import.meta.dirname, '..');
const distDir = join(packageDir, 'dist/demo');
const resultsDir = join(packageDir, 'e2e/.results');

/** @typedef {{ file: string, src?: string, imports?: string[], dynamicImports?: string[], css?: string[], isEntry?: boolean, isDynamicEntry?: boolean }} Chunk */

/** @type {Record<string, Chunk>} */
const manifest = JSON.parse(readFileSync(join(distDir, '.vite/manifest.json'), 'utf8'));

const sizeCache = new Map();
/** @param {string} file 相对于构建目录的路径 */
function sizeOf(file) {
    if (!sizeCache.has(file)) {
        const bytes = readFileSync(join(distDir, file));
        sizeCache.set(file, { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length });
    }
    return sizeCache.get(file);
}

/** @param {Iterable<string>} files */
function total(files) {
    let raw = 0;
    let gzip = 0;
    let count = 0;
    for (const file of files) {
        const size = sizeOf(file);
        raw += size.raw;
        gzip += size.gzip;
        count += 1;
    }
    return { files: count, raw, gzip };
}

/**
 * 从一个清单项出发，沿静态引用走到的全部清单项（不跟动态引用）。
 * @param {string} key
 * @param {Set<string>} [seen]
 */
function staticClosure(key, seen = new Set()) {
    if (seen.has(key) || !manifest[key]) return seen;
    seen.add(key);
    for (const next of manifest[key].imports ?? []) staticClosure(next, seen);
    return seen;
}

const jsFiles = (keys) => new Set([...keys].map((key) => manifest[key].file).filter((file) => file.endsWith('.js')));
const cssFiles = (keys) => new Set([...keys].flatMap((key) => manifest[key].css ?? []));
const sourceOf = (file) => readFileSync(join(distDir, file), 'utf8');

/** 文件内容里出现这些字样，说明对应的库被打进来了 */
const MARKERS = {
    tiptap: ['ProseMirror-trailingBreak', 'prosemirror', 'enableContentCheck'],
    codemirror: ['cm-editor', 'cm-scroller', 'cm-content'],
    katex: ['katex-html', 'KaTeX_Main'],
    mermaid: ['mermaidAPI', 'flowchart-v2'],
    lowlight: ['hljs-keyword'],
};

/** @param {Set<string>} files */
function librariesIn(files) {
    const found = [];
    for (const [library, markers] of Object.entries(MARKERS)) {
        if ([...files].some((file) => markers.some((marker) => sourceOf(file).includes(marker)))) found.push(library);
    }
    return found;
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
const row = (name, size) =>
    `${name.padEnd(34)} ${String(size.files).padStart(3)} files  ${kb(size.raw).padStart(11)}  gzip ${kb(size.gzip).padStart(10)}`;

const pages = ['viewer-core', 'viewer', 'rich', 'markdown'];
const closures = Object.fromEntries(pages.map((page) => [page, staticClosure(`${page}.html`)]));

// 三个 Vue 页面共用的部分（Vue 运行时、演示页的外壳、只读渲染器）：量按需加载的部分时不重复计入
const sharedKeys = [...closures.viewer].filter((key) => closures.rich.has(key) && closures.markdown.has(key));
const report = { entries: {}, lazy: {}, checks: [] };

console.log('Entries (scripts downloaded on page load)');
for (const page of pages) {
    const files = jsFiles(closures[page]);
    const size = total(files);
    const css = total(cssFiles(closures[page]));
    const libraries = librariesIn(files);
    report.entries[page] = { js: size, css, libraries, files: [...files] };
    console.log(
        row(`  ${page}`, size),
        ` styles ${kb(css.raw)} / gzip ${kb(css.gzip)}`,
        ` includes: ${libraries.join(', ') || '(no editor libraries)'}`,
    );
}

// 拆分检查
const check = (name, ok, detail = '') => {
    report.checks.push({ name, ok, detail });
    console.log(`  ${ok ? 'pass' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
};
console.log('\nEntry splits');
const has = (page, library) => report.entries[page].libraries.includes(library);
for (const page of ['viewer-core', 'viewer']) {
    check(page + ': read-only renderer has no Tiptap', !has(page, 'tiptap'));
    check(page + ': read-only renderer has no CodeMirror', !has(page, 'codemirror'));
    check(page + ': read-only renderer has no syntax definitions (loaded on demand)', !has(page, 'lowlight'));
}
check('rich editor has Tiptap, no CodeMirror', has('rich', 'tiptap') && !has('rich', 'codemirror'));
check(
    'Markdown editor has CodeMirror, no Tiptap on the main thread',
    has('markdown', 'codemirror') && !has('markdown', 'tiptap'),
);
for (const page of pages) {
    check(`${page} entry has no KaTeX or Mermaid`, !has(page, 'katex') && !has(page, 'mermaid'));
}

// 动态加载的部分
console.log('\nLoaded on demand');
const dynamicKey = (pattern) =>
    Object.keys(manifest).find((key) => pattern.test(key) && manifest[key].isDynamicEntry) ??
    // 同时被静态和动态引用的模块在清单里是一个公共文件，按文件名找
    Object.keys(manifest).find((key) => pattern.test(manifest[key].file));
const lazy = (name, key, exclude = new Set()) => {
    if (!key) {
        console.log(`  ${name}: not found in the manifest`);
        return new Set();
    }
    const keys = new Set([...staticClosure(key)].filter((item) => !exclude.has(item)));
    const size = total(jsFiles(keys));
    const css = total(cssFiles(keys));
    report.lazy[name] = { js: size, css };
    console.log(row(`  ${name}`, size), css.files ? ` styles ${kb(css.raw)} / gzip ${kb(css.gzip)}` : '');
    return keys;
};
const shared = new Set(sharedKeys);
lazy('KaTeX', dynamicKey(/katex\/dist\/katex\.mjs$/), shared);
const katexCss = readdirSync(join(distDir, 'assets')).filter((name) => /^katex-.*\.css$/.test(name));
if (katexCss.length) {
    const css = total(katexCss.map((name) => `assets/${name}`));
    report.lazy['KaTeX styles'] = css;
    console.log(
        `  ${'KaTeX styles'.padEnd(34)}             ${kb(css.raw).padStart(11)}  gzip ${kb(css.gzip).padStart(10)}`,
    );
}
const fonts = readdirSync(join(distDir, 'assets')).filter((name) => /^KaTeX_.*\.woff2$/.test(name));
const fontBytes = fonts.reduce((sum, name) => sum + readFileSync(join(distDir, 'assets', name)).length, 0);
report.lazy['KaTeX fonts (woff2)'] = { files: fonts.length, raw: fontBytes };
console.log(
    `  ${'KaTeX fonts (woff2, on demand)'.padEnd(34)} ${String(fonts.length).padStart(3)} files  ${kb(fontBytes).padStart(11)}`,
);
lazy('Mermaid core (needed by every diagram)', dynamicKey(/mermaid\/dist\/mermaid\.core\.mjs$/), shared);
lazy(
    'Syntax highlighting (read-only renderer, on demand)',
    dynamicKey(/(src\/viewer\/highlight\.ts|assets\/highlight-[^/]*\.js)$/),
    shared,
);

const workers = readdirSync(join(distDir, 'assets')).filter((name) => /^preview-worker.*\.js$/.test(name));
if (workers.length) {
    const size = total(workers.map((name) => `assets/${name}`));
    report.lazy['Preview worker'] = {
        js: size,
        libraries: librariesIn(new Set(workers.map((name) => `assets/${name}`))),
    };
    console.log(row('  Preview worker (entry file)', size));
    check(
        'the worker has no KaTeX, Mermaid or CodeMirror',
        !report.lazy['Preview worker'].libraries.some((library) =>
            ['katex', 'mermaid', 'codemirror'].includes(library),
        ),
    );
}

const allJs = readdirSync(join(distDir, 'assets')).filter((name) => name.endsWith('.js'));
const everything = total(allJs.map((name) => `assets/${name}`));
report.all = everything;
console.log(row('\n  All scripts in the build directory', everything));

mkdirSync(resultsDir, { recursive: true });
writeFileSync(join(resultsDir, 'sizes.json'), `${JSON.stringify(report, null, 2)}\n`);
const failed = report.checks.filter((item) => !item.ok);
if (failed.length) {
    console.error(`\n${failed.length} split check(s) failed`);
    process.exitCode = 1;
}
