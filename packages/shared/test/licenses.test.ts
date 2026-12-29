// 第三方许可声明的收集（build/licenses/collect.ts）：包目录的识别、许可文件的读取、补全、合并、分组和白名单。
// 包放在临时目录的 node_modules 里，模块 id 照打包器给的样子写。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { collectLicenses, groupTexts, normalizeText, packageDirOf, readPackage } from '../build/licenses/collect';
import { licenseGroupOf } from '../build/licenses/groups';
import { EXTRA_NOTICES, LICENSE_TEXTS } from '../build/licenses/notices';

const root = mkdtempSync(join(tmpdir(), 'sn-licenses-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** 在临时的 node_modules 里放一个包，返回它里面一个源文件的路径（当作模块 id） */
function fakePackage(name: string, manifest: Record<string, unknown>, files: Record<string, string> = {}): string {
    const dir = join(root, 'node_modules', name);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...manifest }));
    writeFileSync(join(dir, 'dist/index.js'), 'export {};');
    for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, file), content);
    return join(dir, 'dist/index.js');
}

describe('packageDirOf', () => {
    it('取最后一段 node_modules 下的包，作用域包带上作用域', () => {
        expect(packageDirOf('/a/node_modules/marked/lib/marked.esm.js')).toBe('/a/node_modules/marked');
        expect(packageDirOf('/a/node_modules/@tiptap/core/dist/index.js')).toBe('/a/node_modules/@tiptap/core');
        expect(packageDirOf('/a/node_modules/katex/node_modules/commander/index.js')).toBe(
            '/a/node_modules/katex/node_modules/commander',
        );
    });

    it('去掉打包器加的 \\0 前缀、查询串和 Windows 的反斜杠', () => {
        expect(packageDirOf('\0/a/node_modules/vant/es/icon/index.css?direct')).toBe('/a/node_modules/vant');
        expect(packageDirOf('C:\\a\\node_modules\\dayjs\\dayjs.min.js')).toBe('C:/a/node_modules/dayjs');
    });

    it('自己的代码、虚拟模块、工具目录不算', () => {
        expect(packageDirOf('/repo/packages/editor/src/index.ts')).toBeNull();
        expect(packageDirOf('\0rolldown/runtime.js')).toBeNull();
        expect(packageDirOf('/a/node_modules/.vite/deps/chunk.js')).toBeNull();
    });
});

describe('normalizeText', () => {
    it('统一换行，去掉行尾空白和首尾空行', () => {
        expect(normalizeText('\r\n\r\nMIT License  \r\n\r\nCopyright\t\n\n')).toBe('MIT License\n\nCopyright');
    });
});

describe('readPackage', () => {
    it('读包里所有的许可文件（含 NOTICE），名字像许可文件的代码不算', () => {
        const id = fakePackage(
            'with-notice',
            { license: 'Apache-2.0' },
            { LICENSE: 'Apache License\n', NOTICE: 'Notice text\n', 'license.js': 'export {}' },
        );
        expect(readPackage(packageDirOf(id)!)).toEqual({
            name: 'with-notice',
            version: '1.0.0',
            license: 'Apache-2.0',
            texts: ['Apache License', 'Notice text'],
        });
    });

    it('没有许可文件的 MIT 包按 author 补上标准条款', () => {
        const id = fakePackage('no-file', { license: 'MIT', author: { name: 'Someone' } });
        const [text] = readPackage(packageDirOf(id)!).texts;
        expect(text).toMatch(/^Copyright \(c\) Someone\n\nPermission is hereby granted/);
    });

    it('notices.ts 里记了上游全文的包用那一份', () => {
        const id = fakePackage('@iconify-json/lucide', { license: 'ISC' });
        expect(readPackage(packageDirOf(id)!).texts).toEqual([normalizeText(LICENSE_TEXTS['@iconify-json/lucide']!)]);
    });
});

describe('collectLicenses', () => {
    it('全文相同的包合成一项，包名排序；本项目自己的包不算', () => {
        const ids = [
            fakePackage('zeta', { license: 'MIT' }, { LICENSE: 'Same text' }),
            fakePackage('alpha', { license: 'ISC' }, { 'LICENSE.md': 'Same text\n' }),
            fakePackage('beta', { license: 'BSD-3-Clause' }, { LICENSE: 'Other text' }),
            fakePackage('@securenote/editor', { license: 'AGPL-3.0-or-later' }, { LICENSE: 'AGPL' }),
        ];
        // 同一个包的几个模块只算一次
        const { entries, packages } = collectLicenses([...ids, ids[0]!]);
        expect(packages.map((item) => item.name)).toEqual(['alpha', 'beta', 'zeta']);
        expect(entries).toEqual([
            { packages: ['alpha', 'zeta'], text: 'Same text', group: 'ui' },
            { packages: ['beta'], text: 'Other text', group: 'ui' },
        ]);
    });

    it('许可证不在白名单里、或者找不到许可文本时失败，列出所有这样的包', () => {
        const ids = [
            fakePackage('copyleft', { license: 'GPL-3.0-only' }, { LICENSE: 'GPL' }),
            fakePackage('no-text', { license: 'MIT' }),
            fakePackage('fine', { license: 'MIT' }, { LICENSE: 'MIT text' }),
        ];
        expect(() => collectLicenses(ids)).toThrow(/copyleft@1\.0\.0：许可证「GPL-3\.0-only」[\s\S]*no-text@1\.0\.0/);
    });

    it('额外列上的包（不以模块形式进产物的）也算', () => {
        const id = fakePackage('icons', { license: 'MIT' }, { LICENSE: 'Icons' });
        expect(collectLicenses([], [packageDirOf(id)!]).entries).toEqual([
            { packages: ['icons'], text: 'Icons', group: 'ui' },
        ]);
    });
});

describe('licenseGroupOf', () => {
    it.each([
        ['@codemirror/view', 'code'],
        ['@lezer/lr', 'code'],
        ['highlight.js', 'code'],
        ['@tiptap/core', 'richtext'],
        ['prosemirror-model', 'richtext'],
        ['dompurify', 'richtext'],
        ['d3-array', 'diagrams'],
        ['dagre-d3-es', 'diagrams'],
        ['cytoscape', 'diagrams'],
        ['cytoscape-fcose', 'diagrams'],
        ['@chevrotain/gast', 'diagrams'],
        ['katex', 'diagrams'],
        ['naive-ui', 'ui'],
    ])('%s 归 %s', (name, group) => {
        expect(licenseGroupOf(name)).toBe(group);
    });

    it('作用域和前缀要整段对上，只是名字相近的归 ui', () => {
        for (const name of [
            'codemirror',
            '@codemirror-extra/view',
            'd3',
            '@types/d3-array',
            '@acme/katex',
            'marked-x',
        ]) {
            expect(licenseGroupOf(name), name).toBe('ui');
        }
    });

    it('不认识的包归 ui，空名字也不报错', () => {
        expect(licenseGroupOf('some-new-package')).toBe('ui');
        expect(licenseGroupOf('')).toBe('ui');
    });

    it('名字和对象自带的属性一样时也归 ui', () => {
        expect(licenseGroupOf('constructor')).toBe('ui');
    });
});

describe('groupTexts', () => {
    it('同一段全文的包分属不同组时，各组各成一项', () => {
        const item = (name: string) => ({ name, version: '1.0.0', license: 'MIT', texts: ['Same text'] });
        expect(groupTexts(['w3c-keyname', 'vue', 'orderedmap', 'crelt', 'rope-sequence'].map(item))).toEqual([
            { packages: ['crelt', 'w3c-keyname'], text: 'Same text', group: 'code' },
            { packages: ['orderedmap', 'rope-sequence'], text: 'Same text', group: 'richtext' },
            { packages: ['vue'], text: 'Same text', group: 'ui' },
        ]);
    });

    it('elkjs 附上按 EPL-2.0 使用的说明，KaTeX 附上字体的 OFL 1.1', () => {
        const entries = groupTexts([
            { name: 'elkjs', version: '0.12.2', license: 'EPL-2.0 OR GPL-3.0-or-later', texts: ['EPL-2.0 text'] },
            { name: 'katex', version: '0.19.1', license: 'MIT', texts: ['MIT text'] },
        ]);
        const textsOf = (name: string) => entries.filter((e) => e.packages.includes(name)).map((e) => e.text);
        expect(textsOf('elkjs')).toEqual(['EPL-2.0 text', normalizeText(EXTRA_NOTICES.elkjs![0]!)]);
        expect(textsOf('elkjs')[1]).toContain('SecureNote 按 EPL-2.0 使用 elkjs');
        expect(textsOf('katex')).toHaveLength(2);
        expect(textsOf('katex').join('\n')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    });
});
