// 代码检查。除了常规规则，这里最重要的是两套界面之间的边界（docs/14-web-client.md 第 3.1 节）：
//
//   core/        业务逻辑。不许用 Naive UI、Vant，也不许引用任何 .vue 文件
//   ui-desktop/  桌面界面。只用 Naive UI，不许碰 Vant 和 ui-mobile/
//   ui-mobile/   移动界面。只用 Vant，不许碰 Naive UI 和 ui-desktop/
//
// 检查分两层，缺一不可：两个界面库的组件都是自动导入的，在模板里直接写标签不会产生 import 语句，
// 所以除了限制脚本里的 import，还要限制模板里的组件标签。
// 一旦某一层漏了，另一套界面库就会被悄悄打进不该有它的代码块里。
import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// ---------------------------------------------------------------- 第一层：脚本里的 import

const NAIVE_IMPORTS = { group: ['naive-ui', 'naive-ui/*'], message: '这里不能使用 Naive UI：它只属于 ui-desktop/。' };
const VANT_IMPORTS = { group: ['vant', 'vant/*', '@vant/*'], message: '这里不能使用 Vant：它只属于 ui-mobile/。' };
const DESKTOP_IMPORTS = { group: ['**/ui-desktop/**', '**/ui-desktop'], message: '这里不能引用桌面界面的代码。' };
const MOBILE_IMPORTS = { group: ['**/ui-mobile/**', '**/ui-mobile'], message: '这里不能引用移动界面的代码。' };
const VUE_FILE_IMPORTS = { group: ['*.vue'], message: 'core/ 里不能引用界面组件。' };

const restrictImports = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

// ---------------------------------------------------------------- 第二层：模板里的标签和自动导入的函数

// 模板里的标签。短横线写法（n-button）和大驼峰写法（NButton）都要拦。
// 大驼峰的第二个字母必须是大写，所以不会误伤 NuxtPage、NuxtLink
const NAIVE_TAG = {
    selector: 'VElement[rawName=/^(n-|N[A-Z])/]',
    message: '这里不能使用 Naive UI 的组件（n- 开头的标签）：它只属于 ui-desktop/。',
};
const VANT_TAG = {
    selector: 'VElement[rawName=/^(van-|Van[A-Z])/]',
    message: '这里不能使用 Vant 的组件（van- 开头的标签）：它只属于 ui-mobile/。',
};
// modules/naive-ui.ts 把这几个函数登记成了自动导入，不写 import 也能调用，所以按名字拦
const NAIVE_COMPOSABLE = {
    selector:
        'CallExpression[callee.name=/^(useDialog|useMessage|useNotification|useLoadingBar|useModal|useThemeVars)$/]',
    message: '这里不能使用 Naive UI 的组合式函数：它只属于 ui-desktop/。',
};
// 路由表用动态 import() 引用页面组件，no-restricted-imports 管不到，单独限制
const dynamicImportOf = (directory, label) => ({
    selector: `ImportExpression[source.value=/\\/${directory}\\//]`,
    message: `这张路由表不能引用${label}界面的页面。`,
});

const restrictSyntax = (...rules) => ({
    'no-restricted-syntax': ['error', ...rules],
    'vue/no-restricted-syntax': ['error', ...rules],
});

export default tseslint.config(
    { ignores: ['.nuxt/**', '.output/**', 'node_modules/**', 'public/**', 'e2e/.results/**', 'test-results/**'] },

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
        // 配置文件、构建脚本、测试都跑在 Node 里
        files: ['*.{ts,mjs}', 'build/**', 'modules/**', 'scripts/**', 'e2e/**', 'test/**'],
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
            // n-split 的具名插槽就叫 1 和 2
            'vue/valid-v-slot': ['error', { allowModifiers: false }],
        },
    },

    {
        // 文件名是 Nuxt 规定的
        files: ['app/error.vue'],
        rules: { 'vue/multi-word-component-names': 'off' },
    },

    // ---------------------------------------------------------------- 界面边界

    {
        // 默认：应用代码里既不能用 Naive UI 也不能用 Vant。下面两条为各自的界面目录放开其中一个
        files: ['app/**/*.{ts,vue}'],
        rules: {
            ...restrictImports(NAIVE_IMPORTS, VANT_IMPORTS),
            ...restrictSyntax(NAIVE_TAG, VANT_TAG, NAIVE_COMPOSABLE),
        },
    },
    {
        files: ['app/features/*/core/**/*.{ts,vue}'],
        rules: {
            ...restrictImports(NAIVE_IMPORTS, VANT_IMPORTS, DESKTOP_IMPORTS, MOBILE_IMPORTS, VUE_FILE_IMPORTS),
            ...restrictSyntax(NAIVE_TAG, VANT_TAG, NAIVE_COMPOSABLE),
        },
    },
    {
        files: ['app/features/*/ui-desktop/**/*.{ts,vue}'],
        rules: {
            ...restrictImports(VANT_IMPORTS, MOBILE_IMPORTS),
            ...restrictSyntax(VANT_TAG),
        },
    },
    {
        files: ['app/features/*/ui-mobile/**/*.{ts,vue}'],
        rules: {
            ...restrictImports(NAIVE_IMPORTS, DESKTOP_IMPORTS),
            ...restrictSyntax(NAIVE_TAG, NAIVE_COMPOSABLE),
        },
    },
    {
        files: ['app/routes.desktop.ts'],
        rules: restrictSyntax(dynamicImportOf('ui-mobile', '移动')),
    },
    {
        files: ['app/routes.mobile.ts'],
        rules: restrictSyntax(dynamicImportOf('ui-desktop', '桌面')),
    },
    {
        // 只引入 Vant 自带的全局组件类型声明，没有运行时代码
        files: ['app/types/vant.d.ts'],
        rules: { 'no-restricted-imports': 'off' },
    },
);
