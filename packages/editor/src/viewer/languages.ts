// 代码高亮支持的语言（docs/13-editor-spec.md 第 9 节）：只打包常用的二十来种，其余按纯文本显示。
//
// 这里只有名字，没有语法定义。只读渲染器靠它判断「这个代码块值不值得去下载高亮的代码」，
// 语法定义在 highlight.ts 里，test/highlight.test.ts 保证两边一致。

/** 语言名 → 别名 */
export const HIGHLIGHT_LANGUAGES: Record<string, readonly string[]> = {
    bash: ['sh', 'shell', 'zsh'],
    c: ['h'],
    cpp: ['c++', 'cc', 'cxx', 'hpp'],
    csharp: ['cs', 'c#'],
    css: [],
    diff: ['patch'],
    dockerfile: ['docker'],
    go: ['golang'],
    // 「键=值」加 # 注释的配置文件都按 ini 着色：.env、Java 的 properties、各种 .cfg、.conf（2026-12-14 问到的）
    ini: ['toml', 'env', 'dotenv', '.env', 'properties', 'cfg', 'conf'],
    java: [],
    javascript: ['js', 'jsx', 'mjs', 'cjs'],
    json: ['jsonc'],
    kotlin: ['kt', 'kts'],
    markdown: ['md'],
    php: [],
    python: ['py'],
    ruby: ['rb'],
    rust: ['rs'],
    sql: [],
    swift: [],
    typescript: ['ts', 'tsx', 'mts', 'cts'],
    xml: ['html', 'xhtml', 'svg', 'vue'],
    yaml: ['yml'],
};

const CANONICAL = new Map<string, string>();
for (const [name, aliases] of Object.entries(HIGHLIGHT_LANGUAGES)) {
    CANONICAL.set(name, name);
    for (const alias of aliases) CANONICAL.set(alias, name);
}

/** 代码块上显示的语言名：认识的写成通行的大小写（别名按写的那个显示，比如 html、tsx），不认识的照原样 */
const LABELS: Record<string, string> = {
    bash: 'Bash',
    sh: 'Shell',
    shell: 'Shell',
    zsh: 'Zsh',
    c: 'C',
    h: 'C',
    cpp: 'C++',
    'c++': 'C++',
    cc: 'C++',
    cxx: 'C++',
    hpp: 'C++',
    csharp: 'C#',
    cs: 'C#',
    'c#': 'C#',
    css: 'CSS',
    diff: 'Diff',
    patch: 'Diff',
    dockerfile: 'Dockerfile',
    docker: 'Dockerfile',
    go: 'Go',
    golang: 'Go',
    ini: 'INI',
    toml: 'TOML',
    env: '.env',
    dotenv: '.env',
    '.env': '.env',
    properties: 'Properties',
    cfg: 'CFG',
    conf: 'Conf',
    java: 'Java',
    javascript: 'JavaScript',
    js: 'JavaScript',
    jsx: 'JSX',
    mjs: 'JavaScript',
    cjs: 'JavaScript',
    json: 'JSON',
    jsonc: 'JSON',
    kotlin: 'Kotlin',
    kt: 'Kotlin',
    kts: 'Kotlin',
    markdown: 'Markdown',
    md: 'Markdown',
    php: 'PHP',
    python: 'Python',
    py: 'Python',
    ruby: 'Ruby',
    rb: 'Ruby',
    rust: 'Rust',
    rs: 'Rust',
    sql: 'SQL',
    swift: 'Swift',
    typescript: 'TypeScript',
    ts: 'TypeScript',
    tsx: 'TSX',
    mts: 'TypeScript',
    cts: 'TypeScript',
    xml: 'XML',
    html: 'HTML',
    xhtml: 'XHTML',
    svg: 'SVG',
    vue: 'Vue',
    yaml: 'YAML',
    yml: 'YAML',
    text: 'Text',
    plaintext: 'Text',
};

/** 代码块上显示的语言名；没写语言时为空串。最多 24 个字符 */
export function codeLanguageLabel(language: unknown): string {
    if (typeof language !== 'string') return '';
    const raw = language.trim();
    return (LABELS[raw.toLowerCase()] ?? raw).slice(0, 24);
}

/** 代码块的语言标记 → 高亮用的语言名；不在列表里时返回 null（按纯文本显示） */
export function highlightLanguage(language: unknown): string | null {
    return typeof language === 'string' ? (CANONICAL.get(language.trim().toLowerCase()) ?? null) : null;
}
