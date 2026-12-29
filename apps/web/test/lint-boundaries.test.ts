// 两套界面之间的边界靠 ESLint 规则来守（docs/14-web-client.md 第 3.1 节）。
// 规则写错了不会有任何报错，只是悄悄不起作用，所以这里用实际的代码片段验证每一条都真的能拦住。
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const webRoot = resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: webRoot });

/** 把一段代码当作指定路径下的文件来检查，返回触发的规则名和说明。 */
async function lint(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: resolve(webRoot, file) });
    return (result?.messages ?? []).map((m) => `${m.ruleId}: ${m.message}`);
}

// 第一次检查要加载配置、解析器和插件，约一秒（CI 上要几秒），以前这段时间全算在第一条用例头上，会超时。
// 先在这里热身一次，单独给它留足时间；之后每次检查只要几毫秒
beforeAll(async () => {
    await lint('app/features/demo/core/warmup.ts', 'export const a = 1;\n');
    await lint('app/features/demo/ui-desktop/Warmup.vue', vueFile('<div />'));
}, 60_000);

const vueFile = (template: string, script = ''): string =>
    `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n    ${template}\n</template>\n`;

const CORE = 'app/features/demo/core/useDemo.ts';
const DESKTOP_VUE = 'app/features/demo/ui-desktop/DemoPage.vue';
const DESKTOP_TS = 'app/features/demo/ui-desktop/helper.ts';
const MOBILE_VUE = 'app/features/demo/ui-mobile/DemoPage.vue';
const MOBILE_TS = 'app/features/demo/ui-mobile/helper.ts';

describe('第一层：脚本里的 import', () => {
    it.each([
        ["import { NButton } from 'naive-ui';", 'Naive UI'],
        ["import { showToast } from 'vant';", 'Vant'],
        ["import 'vant/es/toast/style';", 'Vant'],
        ["import Page from '../ui-desktop/DemoPage.vue';", '桌面界面'],
        ["import { helper } from '../ui-mobile/helper';", '移动界面'],
        ["import Widget from './Widget.vue';", '界面组件'],
    ])('core/ 里不许 %s', async (code, expected) => {
        const messages = await lint(CORE, `${code}\n`);
        expect(messages.join('\n')).toContain('no-restricted-imports');
        expect(messages.join('\n')).toContain(expected);
    });

    it('core/ 里可以用 Vue、Pinia、VueUse 和接口契约', async () => {
        const code = [
            "import { useLocalStorage } from '@vueuse/core';",
            "import type { Session } from '@securenote/api-contract';",
            "import { defineStore } from 'pinia';",
            "import { ref } from 'vue';",
            'export const useDemo = defineStore("demo", () => ({ a: ref<Session | null>(null), b: useLocalStorage("k", 1) }));',
        ].join('\n');
        expect(await lint(CORE, `${code}\n`)).toEqual([]);
    });

    it('ui-desktop/ 里不许 Vant，也不许引用 ui-mobile/', async () => {
        expect((await lint(DESKTOP_TS, "import { showToast } from 'vant';\nshowToast('x');\n")).join('\n')).toContain(
            'Vant',
        );
        expect(
            (await lint(DESKTOP_TS, "import { helper } from '../ui-mobile/helper';\nhelper();\n")).join('\n'),
        ).toContain('移动界面');
    });

    it('ui-desktop/ 里可以用 Naive UI 和 core/', async () => {
        const code = "import { useMessage } from 'naive-ui';\nimport { useDemo } from '../core/useDemo';\n";
        expect(await lint(DESKTOP_TS, `${code}export const x = [useMessage, useDemo];\n`)).toEqual([]);
    });

    it('ui-mobile/ 里不许 Naive UI，也不许引用 ui-desktop/', async () => {
        expect((await lint(MOBILE_TS, "import { useMessage } from 'naive-ui';\nuseMessage();\n")).join('\n')).toContain(
            'Naive UI',
        );
        expect(
            (await lint(MOBILE_TS, "import { helper } from '../ui-desktop/helper';\nhelper();\n")).join('\n'),
        ).toContain('桌面界面');
    });

    it('ui-mobile/ 里可以用 Vant 和 core/', async () => {
        const code = "import { showToast } from 'vant';\nimport { useDemo } from '../core/useDemo';\n";
        expect(await lint(MOBILE_TS, `${code}export const x = [showToast, useDemo];\n`)).toEqual([]);
    });

    it('界面目录之外的应用代码两个库都不许用', async () => {
        expect((await lint('app/utils/helper/x.ts', "import { NButton } from 'naive-ui';\n")).join('\n')).toContain(
            'Naive UI',
        );
        expect((await lint('app/middleware/x.ts', "import { showToast } from 'vant';\n")).join('\n')).toContain('Vant');
    });
});

describe('第二层：模板里的组件标签', () => {
    it('ui-desktop/ 的模板里不许出现 van- 开头的标签', async () => {
        for (const tag of ['<van-button>x</van-button>', '<VanButton>x</VanButton>']) {
            const messages = await lint(DESKTOP_VUE, vueFile(tag));
            expect(messages.join('\n'), tag).toContain('vue/no-restricted-syntax');
            expect(messages.join('\n'), tag).toContain('Vant');
        }
    });

    it('ui-desktop/ 的模板里可以用 Naive UI 和 Nuxt 的组件', async () => {
        const template = '<n-flex><n-button>x</n-button><NuxtPage /><Icon name="lucide:lock" /></n-flex>';
        expect(await lint(DESKTOP_VUE, vueFile(template))).toEqual([]);
    });

    it('ui-mobile/ 的模板里不许出现 n- 开头的标签', async () => {
        for (const tag of ['<n-button>x</n-button>', '<NButton>x</NButton>']) {
            const messages = await lint(MOBILE_VUE, vueFile(tag));
            expect(messages.join('\n'), tag).toContain('vue/no-restricted-syntax');
            expect(messages.join('\n'), tag).toContain('Naive UI');
        }
    });

    it('ui-mobile/ 的模板里可以用 Vant 和 Nuxt 的组件', async () => {
        const template = '<van-space><van-button>x</van-button><NuxtPage /><Icon name="lucide:lock" /></van-space>';
        expect(await lint(MOBILE_VUE, vueFile(template))).toEqual([]);
    });

    it('界面目录之外的模板两者都不许', async () => {
        const messages = await lint('app/app.vue', vueFile('<n-button>x</n-button><van-button>y</van-button>'));
        expect(messages.join('\n')).toContain('Naive UI');
        expect(messages.join('\n')).toContain('Vant');
    });
});

describe('自动导入的 Naive UI 组合式函数', () => {
    // 它们不写 import 也能调用，第一层的规则看不到
    it('core/ 和 ui-mobile/ 里不许调用', async () => {
        for (const file of [CORE, MOBILE_TS]) {
            const messages = await lint(file, 'export const message = useMessage();\n');
            expect(messages.join('\n'), file).toContain('Naive UI 的组合式函数');
        }
        const inVue = await lint(MOBILE_VUE, vueFile('<van-button>x</van-button>', 'const dialog = useDialog();'));
        expect(inVue.join('\n')).toContain('Naive UI 的组合式函数');
    });

    it('ui-desktop/ 里可以调用', async () => {
        expect(await lint(DESKTOP_TS, 'export const message = useMessage();\n')).toEqual([]);
    });
});

describe('路由表', () => {
    const route = (dir: string) =>
        `export default [{ path: '/', component: () => import('./features/demo/${dir}/A.vue') }];\n`;

    it('桌面的路由表不许引用移动界面的页面，反过来也一样', async () => {
        expect((await lint('app/routes.desktop.ts', route('ui-mobile'))).join('\n')).toContain('移动界面的页面');
        expect((await lint('app/routes.mobile.ts', route('ui-desktop'))).join('\n')).toContain('桌面界面的页面');
    });

    it('各自引用自己的页面没有问题', async () => {
        expect(await lint('app/routes.desktop.ts', route('ui-desktop'))).toEqual([]);
        expect(await lint('app/routes.mobile.ts', route('ui-mobile'))).toEqual([]);
    });
});
