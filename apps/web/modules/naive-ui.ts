// 把 Naive UI 的组件登记给 Nuxt 自带的组件自动导入（按需引入、可摇树）。
// 接入方式经过实测确定，见 docs/14-web-client.md 第 3.1.1 节。
import { addComponent, addImports, defineNuxtModule } from '@nuxt/kit';
import naive from 'naive-ui';

/** 这些组合式函数只允许在 ui-desktop/ 里使用，由 ESLint 规则限制（见 eslint.config.mjs）。 */
const COMPOSABLES = ['useDialog', 'useMessage', 'useNotification', 'useLoadingBar', 'useModal', 'useThemeVars'];

export default defineNuxtModule({
    meta: { name: 'securenote-naive-ui' },
    setup() {
        for (const name of Object.keys(naive).filter((key) => /^N[A-Z]/.test(key))) {
            addComponent({ name, export: name, filePath: 'naive-ui' });
        }
        for (const name of COMPOSABLES) {
            addImports({ name, from: 'naive-ui' });
        }
        // 不要把 naive-ui 加进 build.transpile：那是给服务端渲染用的，
        // ssr: false 下不需要，加了会让开发模式的请求数增加十倍以上
    },
});
