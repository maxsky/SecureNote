// 设置 · 关于 · 开源许可：声明列表先分组、组里同一前缀的包收成一行，打开时才加载、失败了下次再试。
import { describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { LICENSE_GROUPS } from '../../../packages/shared/build/licenses/groups';
import {
    LICENSE_GROUP_ORDER,
    licenseGroups,
    licensePrefixOf,
    type LicenseEntry,
    type LicenseGroup,
    type LicenseRow,
} from '../app/features/settings/core/third-party-licenses';
import { useThirdPartyLicenses } from '../app/features/settings/core/useThirdPartyLicenses';

const MIT = 'MIT License\n\nCopyright (c) Evan You';
const ISC = 'ISC License\n\nCopyright 2010-2024 Mike Bostock';

/** 一组里所有的包，不管收没收在前缀下面 */
const rowsOf = (group: LicenseGroup): LicenseRow[] =>
    group.items.flatMap((item) => (item.kind === 'prefix' ? item.rows : [item.row]));

/** 只有包名的声明，都在一个功能分组里；列出打开后的每一行：单独的包给名字，前缀给 [前缀, 包名…] */
const linesOf = (names: string[], group = 'code') =>
    licenseGroups([{ packages: names, text: MIT, group }])[0]!.items.map((item) =>
        item.kind === 'prefix' ? [item.prefix, ...item.rows.map((row) => row.name)] : item.row.name,
    );

describe('开源许可的分组', () => {
    it('网页认得的分组和构建时归类用的一致', () => {
        expect(LICENSE_GROUP_ORDER).toEqual(LICENSE_GROUPS);
    });

    it('按固定的顺序列出，不看声明里的先后；空的组不列', () => {
        const groups = licenseGroups([
            { packages: ['vue'], text: MIT, group: 'ui' },
            { packages: ['d3-array'], text: ISC, group: 'diagrams' },
            { packages: ['crelt'], text: MIT, group: 'code' },
        ]);
        expect(groups.map((group) => [group.key, group.count, rowsOf(group)])).toEqual([
            ['code', 1, [{ name: 'crelt', texts: [MIT] }]],
            ['diagrams', 1, [{ name: 'd3-array', texts: [ISC] }]],
            ['ui', 1, [{ name: 'vue', texts: [MIT] }]],
        ]);
    });

    it('没有分组、或者分组不认识的归到「界面和基础库」，和本来就在那一组的排在一起', () => {
        const groups = licenseGroups([
            { packages: ['vue'], text: MIT, group: 'ui' },
            { packages: ['axios'], text: MIT },
            { packages: ['newcomer'], text: ISC, group: 'constructor' },
        ]);
        expect(groups.map((group) => [group.key, rowsOf(group).map((row) => row.name)])).toEqual([
            ['ui', ['axios', 'newcomer', 'vue']],
        ]);
    });

    it('没有声明时一组也没有', () => {
        expect(licenseGroups([])).toEqual([]);
    });
});

describe('开源许可的行', () => {
    const licenseRows = (entries: LicenseEntry[]) => rowsOf(licenseGroups(entries)[0]!);

    it('全文相同的几个包拆开，每个包一行，带着那份全文', () => {
        const rows = licenseRows([{ packages: ['vue', '@vue/runtime-core'], text: MIT }]);
        expect(rows).toEqual([
            { name: '@vue/runtime-core', texts: [MIT] },
            { name: 'vue', texts: [MIT] },
        ]);
    });

    it('一个包出现在几项里（例如另附字体的许可）时，几份全文都在它那一行', () => {
        const entries: LicenseEntry[] = [
            { packages: ['katex'], text: MIT },
            { packages: ['katex', 'd3-array'], text: ISC },
        ];
        expect(licenseRows(entries)).toEqual([
            { name: 'd3-array', texts: [ISC] },
            { name: 'katex', texts: [MIT, ISC] },
        ]);
    });

    it('@ 开头的排在最前，别的按 ASCII 排', () => {
        const rows = licenseRows([
            {
                packages: ['naive-ui', '@vue/shared', 'codemirror', 'axios', '3d', 'Alpha', '@codemirror/view'],
                text: MIT,
            },
        ]);
        expect(rows.map((row) => row.name)).toEqual([
            '@codemirror/view',
            '@vue/shared',
            '3d',
            'Alpha',
            'axios',
            'codemirror',
            'naive-ui',
        ]);
    });
});

describe('开源许可的前缀', () => {
    it.each([
        ['@codemirror/view', '@codemirror'],
        ['SQLite3 Multiple Ciphers: libaegis', 'SQLite3 Multiple Ciphers'],
        ['androidx.camera:camera-core', 'androidx'],
        ['com.google.guava:guava', 'com.google'],
        ['junit:junit', 'junit'],
        ['d3-array', 'd3'],
        ['cytoscape', 'cytoscape'],
        ['cytoscape-fcose', 'cytoscape'],
        ['http_parser', 'http'],
        ['highlight.js', 'highlight.js'],
        ['_fe_analyzer_shared', null],
        ['', null],
    ])('「%s」的前缀是 %s', (name, prefix) => {
        expect(licensePrefixOf(name)).toBe(prefix);
    });

    it('同一前缀 2 个不收，3 个收成一行，里面是完整的包名', () => {
        expect(linesOf(['d3-array', 'd3-path'])).toEqual(['d3-array', 'd3-path']);
        expect(linesOf(['d3-array', 'd3-path', 'd3-axis'])).toEqual([['d3', 'd3-array', 'd3-axis', 'd3-path']]);
    });

    it('前缀行和单独的包混在一起排：@ 开头的在前，别的按 ASCII（大写在小写前）', () => {
        expect(
            linesOf(['crelt', 'Alpha', '@codemirror/view', '@codemirror/state', '@codemirror/lint', 'style-mod']),
        ).toEqual([
            ['@codemirror', '@codemirror/lint', '@codemirror/state', '@codemirror/view'],
            'Alpha',
            'crelt',
            'style-mod',
        ]);
    });

    it('作用域和同名的包是两个前缀；和前缀同名的包收在里面', () => {
        expect(linesOf(['chevrotain', '@chevrotain/gast', '@chevrotain/utils', '@chevrotain/types'])).toEqual([
            ['@chevrotain', '@chevrotain/gast', '@chevrotain/types', '@chevrotain/utils'],
            'chevrotain',
        ]);
        expect(linesOf(['cytoscape', 'cytoscape-fcose', 'cytoscape-cose-bilkent'])).toEqual([
            ['cytoscape', 'cytoscape', 'cytoscape-cose-bilkent', 'cytoscape-fcose'],
        ]);
    });

    it('取不出前缀的不收在一起', () => {
        expect(linesOf(['_a', '_b', '_c'])).toEqual(['_a', '_b', '_c']);
    });

    it('前缀只在同一个功能分组里算；个数是包的总数；每一行的键不重复', () => {
        const groups = licenseGroups([
            { packages: ['x-1', 'x-2', 'x-3', 'x'], text: MIT, group: 'code' },
            { packages: ['x-4', 'x-5'], text: MIT, group: 'ui' },
            { packages: ['x-6', 'x-7', 'x-8'], text: MIT, group: 'richtext' },
        ]);
        expect(groups.map((group) => [group.key, group.count, group.items.length])).toEqual([
            ['code', 4, 1],
            ['richtext', 3, 1],
            ['ui', 2, 2],
        ]);
        const keys = groups.flatMap((group) => [
            ...group.items.map((item) => item.key),
            ...group.items.flatMap((item) => (item.kind === 'prefix' ? item.rows.map((row) => row.name) : [])),
        ]);
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe('开源许可的加载', () => {
    const flush = async () => {
        await nextTick();
        await new Promise((resolve) => setTimeout(resolve, 0));
    };

    it('打开前不加载，打开后加载一次，关了再开不重复下载', async () => {
        const show = ref(false);
        const load = vi.fn(async () => [{ packages: ['vue'], text: MIT }]);
        const { groups, failed } = useThirdPartyLicenses(show, load);
        await flush();
        expect(load).not.toHaveBeenCalled();
        expect(groups.value).toBeNull();

        show.value = true;
        await flush();
        expect(groups.value?.flatMap(rowsOf)).toEqual([{ name: 'vue', texts: [MIT] }]);
        expect(failed.value).toBe(false);

        show.value = false;
        await flush();
        show.value = true;
        await flush();
        expect(load).toHaveBeenCalledOnce();
    });

    it('加载失败时显示失败，下次打开再试，成功后失败的提示消失', async () => {
        const show = ref(true);
        const load = vi
            .fn<() => Promise<LicenseEntry[]>>()
            .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
            .mockResolvedValueOnce([{ packages: ['vue'], text: MIT }]);
        const { groups, failed } = useThirdPartyLicenses(show, load);
        await flush();
        expect(failed.value).toBe(true);
        expect(groups.value).toBeNull();

        show.value = false;
        await flush();
        show.value = true;
        await flush();
        expect(failed.value).toBe(false);
        expect(groups.value?.flatMap(rowsOf)).toEqual([{ name: 'vue', texts: [MIT] }]);
        expect(load).toHaveBeenCalledTimes(2);
    });
});
