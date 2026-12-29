// 代码检查，规则照 apps/web/eslint.config.mjs。Web 的界面库边界在官网上适用的部分：
//
//   官网只用 Naive UI：app/ 里不许用 Vant。和 Web 一样分两层拦，脚本里的 import 和模板里的组件标签
//   （组件是自动导入的，模板里直接写标签不会产生 import 语句）。
//   app/texts/、app/utils/locale.ts 和 help.ts 还会被构建后的脚本直接用 Node 运行（scripts/lib/head.mjs），
//   它们只能用 import type：Node 不认识 ~ 这样的别名，也不会补 .ts 后缀，界面库和 .vue 文件更跑不起来。
import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const VANT_IMPORTS = { group: ['vant', 'vant/*', '@vant/*'], message: '官网只用 Naive UI，不能使用 Vant。' };

// 模板里的标签。短横线写法（van-button）和大驼峰写法（VanButton）都要拦
const VANT_TAG = {
    selector: 'VElement[rawName=/^(van-|Van[A-Z])/]',
    message: '官网只用 Naive UI，不能使用 Vant 的组件（van- 开头的标签）。',
};

// import { type X } 也算：Node 去掉类型之后它会变成一条空的 import，照样要去找那个文件
const VALUE_IMPORT = {
    selector: "ImportDeclaration[importKind='value']",
    message: '这个文件也会被构建后的脚本直接用 Node 运行（scripts/lib/head.mjs），只能用 import type。',
};

export default tseslint.config(
    // .wrangler：本机预览（yarn preview）的临时文件
    { ignores: ['.nuxt/**', '.output/**', 'dist/**', 'node_modules/**', '.screenshots/**', '.wrangler/**'] },

    js.configs.recommended,
    ...tseslint.configs.recommended,
    ...vue.configs['flat/recommended'],

    {
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.browser },
        },
    },
    {
        files: ['**/*.vue'],
        languageOptions: { parserOptions: { parser: tseslint.parser } },
    },
    {
        // 配置文件、模块和构建脚本跑在 Node 里
        files: ['*.{ts,mjs}', 'modules/**', 'scripts/**'],
        languageOptions: { globals: { ...globals.node } },
    },
    {
        rules: {
            // 排版交给 Prettier（缩进 4 个空格等），关掉 eslint-plugin-vue 里与它冲突的排版规则
            'vue/html-indent': 'off',
            'vue/max-attributes-per-line': 'off',
            'vue/singleline-html-element-content-newline': 'off',
            'vue/multiline-html-element-content-newline': 'off',
            'vue/html-self-closing': 'off',
            'vue/html-closing-bracket-newline': 'off',
            'vue/first-attribute-linebreak': 'off',
        },
    },
    {
        // 页面的文件名由 Nuxt 的路由约定决定（index.vue、[...slug].vue），不会被当成组件标签使用
        files: ['app/pages/**/*.vue'],
        rules: { 'vue/multi-word-component-names': 'off' },
    },

    // ---------------------------------------------------------------- 界面库的边界

    {
        files: ['app/**/*.{ts,vue}'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [VANT_IMPORTS] }],
            'vue/no-restricted-syntax': ['error', VANT_TAG],
        },
    },
    {
        files: ['app/texts/**/*.ts', 'app/utils/{help,locale}.ts'],
        rules: { 'no-restricted-syntax': ['error', VALUE_IMPORT] },
    },
);
