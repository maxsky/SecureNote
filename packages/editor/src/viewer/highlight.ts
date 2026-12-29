// 代码高亮：lowlight + 二十来种语言的语法定义。
// 富文本编辑器直接引用这个文件；只读渲染器在文档里出现带语言标记的代码块时才动态加载它。
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { createLowlight } from 'lowlight';

import { highlightLanguage } from './languages';

/** 这里的键必须与 languages.ts 里的 HIGHLIGHT_LANGUAGES 一致 */
export const lowlight = createLowlight({
    bash,
    c,
    cpp,
    csharp,
    css,
    diff,
    dockerfile,
    go,
    ini,
    java,
    javascript,
    json,
    kotlin,
    markdown,
    php,
    python,
    ruby,
    rust,
    sql,
    swift,
    typescript,
    xml,
    yaml,
});

type HastNode = { type: string; value?: string; properties?: { className?: string[] }; children?: HastNode[] };

const plain = (text: string): { type: 'root'; children: HastNode[] } => ({
    type: 'root',
    children: [{ type: 'text', value: text }],
});

/**
 * 交给 Tiptap 的代码块扩展用的 lowlight。与原版的区别：没有语言标记、或语言不在列表里时
 * 按纯文本显示，不做自动识别（规范第 9 节；自动识别也会让只读渲染器和编辑器的显示不一致）。
 */
export const editorLowlight = {
    listLanguages: () => [] as string[],
    registered: (language: string) => highlightLanguage(language) !== null,
    highlight: (language: string, text: string) => lowlight.highlight(highlightLanguage(language) ?? language, text),
    highlightAuto: (text: string) => plain(text),
};

function toDom(node: HastNode): Node {
    if (node.type === 'text') return document.createTextNode(node.value ?? '');
    const span = document.createElement('span');
    const classes = node.properties?.className;
    if (classes?.length) span.className = classes.join(' ');
    span.append(...(node.children ?? []).map(toDom));
    return span;
}

/** 只读渲染器用：把一段代码高亮成 DOM。language 不在列表里时返回 null */
export function highlightToDom(language: string, text: string): DocumentFragment | null {
    const name = highlightLanguage(language);
    if (!name) return null;
    const fragment = document.createDocumentFragment();
    fragment.append(...(lowlight.highlight(name, text).children as HastNode[]).map(toDom));
    return fragment;
}
