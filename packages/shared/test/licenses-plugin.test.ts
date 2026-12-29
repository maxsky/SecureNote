// 第三方许可声明的 Vite 插件（build/licenses/plugin.ts）的 module()：真的打包一次，看虚拟模块的两个导出换成了列表。
// 入口打进一个临时 node_modules 里的包，再按需 import 虚拟模块，和网页、官网的用法一样。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type Rolldown } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { createLicenseCollector } from '../build/licenses/plugin';

const root = mkdtempSync(join(tmpdir(), 'sn-licenses-plugin-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const pkg = join(root, 'node_modules/tiny-lib');
mkdirSync(pkg, { recursive: true });
writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'tiny-lib', version: '2.3.4', license: 'MIT' }));
writeFileSync(join(pkg, 'index.js'), 'export const answer = () => 42;\n');
writeFileSync(join(pkg, 'LICENSE'), 'Tiny license\n');

/** 用 entry 的代码打包一次，返回虚拟模块所在的代码块（自成一块，没有别的 import） */
async function bundle(name: string, entry: string): Promise<string> {
    const file = join(root, `${name}.js`);
    writeFileSync(file, `import { answer } from 'tiny-lib';\nconsole.log(answer());\n${entry}\n`);
    const result = (await build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [createLicenseCollector().module()],
        build: { write: false, minify: false, rollupOptions: { input: file } },
    })) as Rolldown.RolldownOutput;
    const chunks = result.output.filter((item): item is Rolldown.OutputChunk => item.type === 'chunk');
    const licenses = chunks.filter((chunk) => chunk.moduleIds.includes('\0virtual:sn-third-party-licenses'));
    expect(licenses).toHaveLength(1);
    return licenses[0]!.code;
}

/** 把打出来的代码块当作模块载入，拿到它的导出 */
const load = async (code: string): Promise<Record<string, unknown>> =>
    (await import(`data:text/javascript,${encodeURIComponent(code)}`)) as Record<string, unknown>;

const ENTRIES = [{ packages: ['tiny-lib'], text: 'Tiny license', group: 'ui' }];

describe('licenses.module()', () => {
    it('两个导出都用到时都换成列表', async () => {
        const code = await bundle(
            'both',
            "const m = await import('virtual:sn-third-party-licenses');\nconsole.log(m.default, m.packages);",
        );
        expect(code).not.toContain('__SN_THIRD_PARTY_');
        const module = await load(code);
        expect(module.default).toEqual(ENTRIES);
        expect(module.packages).toEqual([{ name: 'tiny-lib', version: '2.3.4', license: 'MIT' }]);
    });

    it('只用默认导出（网页）时 packages 被摇掉', async () => {
        const code = await bundle(
            'entries-only',
            "console.log((await import('virtual:sn-third-party-licenses')).default);",
        );
        expect(code).not.toContain('__SN_THIRD_PARTY_');
        const module = await load(code);
        expect(module.default).toEqual(ENTRIES);
        expect(module).not.toHaveProperty('packages');
    });
});
