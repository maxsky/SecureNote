// 帮助文章里代码段的语言高亮：构建时算好，页面里只有带类名的 HTML，颜色在 site.css。
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import sql from 'highlight.js/lib/languages/sql';

/** 文章里会用到的命令，只在行首（和管道后面）算。自带的规则按单词认，会把 git clone 的 clone 也当成命令 */
const COMMANDS = /(?:(?<=^\s*)|(?<=[|;&]\s*))(?:cd|corepack|git|npm|npx|openssl|yarn)(?=\s)/m;

hljs.registerLanguage('bash', (api) => {
    const language = bash(api);
    return {
        ...language,
        keywords: {},
        contains: [
            { scope: 'built_in', begin: COMMANDS },
            // --name、-c 这样的选项
            { scope: 'attr', begin: /(?<=\s)--?[a-z][\w-]*/ },
            ...language.contains,
        ],
    };
});
hljs.registerLanguage('json', json);
hljs.registerLanguage('jsonc', json);
hljs.registerLanguage('sql', sql);

/** 不高亮的：图表源码、网址这类文字 */
const PLAIN = ['mermaid', 'text'];

/**
 * @param {string} code
 * @param {string | undefined} language 代码段开头写的语言，必须写
 */
export function highlightCode(code, language) {
    if (language && PLAIN.includes(language)) return code.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    if (!language || !hljs.getLanguage(language)) {
        throw new Error(`code block needs a supported language, got "${language ?? ''}"`);
    }
    return hljs.highlight(code, { language }).value;
}
