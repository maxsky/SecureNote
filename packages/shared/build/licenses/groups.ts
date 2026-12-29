// 开源许可的分组：打进产物的 npm 包归到哪一组。规则只在这里定义；网页和 App 按 LicenseEntry.group 分组显示，
// 组名、显示顺序在各自的界面里。App 另有几组（Flutter、安卓库、原生库）不经过这里。

/** npm 包的几组：代码编辑、富文本、图表和公式、界面和基础库（兜底） */
export const LICENSE_GROUPS = ['code', 'richtext', 'diagrams', 'ui'] as const;

export type LicenseGroup = (typeof LICENSE_GROUPS)[number];

interface GroupRule {
    group: Exclude<LicenseGroup, 'ui'>;
    /** 包名的开头：作用域（带斜杠）或同一系列的前缀 */
    prefixes: readonly string[];
    /** 完整的包名 */
    names: readonly string[];
}

const RULES: readonly GroupRule[] = [
    {
        group: 'code',
        prefixes: ['@codemirror/', '@lezer/'],
        names: [
            '@marijn/find-cluster-break',
            'crelt',
            'devlop',
            'highlight.js',
            'lowlight',
            'style-mod',
            'w3c-keyname',
        ],
    },
    {
        group: 'richtext',
        prefixes: ['@tiptap/', 'prosemirror-'],
        names: ['dompurify', 'linkifyjs', 'marked', 'orderedmap', 'rope-sequence'],
    },
    {
        group: 'diagrams',
        // cytoscape 本身和它的布局插件（cytoscape-fcose 等）
        prefixes: ['@chevrotain/', '@mermaid-js/', 'cytoscape', 'd3-'],
        names: [
            '@braintree/sanitize-url',
            '@iconify/utils',
            '@upsetjs/venn.js',
            'chevrotain',
            'cose-base',
            'dagre-d3-es',
            'dayjs',
            'elkjs',
            'es-toolkit',
            'katex',
            'khroma',
            'layout-base',
            'lodash-es',
            'mermaid',
            'roughjs',
            'stylis',
            'ts-dedent',
        ],
    },
];

/** 包归哪一组；哪条规则都对不上的归「界面和基础库」 */
export function licenseGroupOf(name: string): LicenseGroup {
    const rule = RULES.find(
        ({ prefixes, names }) => names.includes(name) || prefixes.some((prefix) => name.startsWith(prefix)),
    );
    return rule?.group ?? 'ui';
}
