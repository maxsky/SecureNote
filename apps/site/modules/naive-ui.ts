// 把 Naive UI 的组件登记给 Nuxt 自带的组件自动导入（按需引入、可摇树），和 apps/web/modules/naive-ui.ts 同一种接入方式。
import { addComponent, defineNuxtModule } from '@nuxt/kit';
import naive from 'naive-ui';

export default defineNuxtModule({
    meta: { name: 'securenote-site-naive-ui' },
    setup() {
        for (const name of Object.keys(naive).filter((key) => /^N[A-Z]/.test(key))) {
            addComponent({ name, export: name, filePath: 'naive-ui' });
        }
    },
});
