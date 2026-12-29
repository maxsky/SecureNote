// 生成文件夹排序键的测试向量 packages/shared/vectors/sort-key.json（docs/08-data-model.md 第 5 节）。
// Web（apps/web/test/library.test.ts）和 App（Dart）的测试读同一份文件，核对两边的算法一致。
// 用法（仓库根目录）：node apps/web/scripts/generate-sort-key-vectors.ts
// Node 直接运行 TypeScript（去掉类型注解），不用 tsx。
import { writeFileSync } from 'node:fs';
import { compareBySortKey, keyBetween } from '../app/utils/helper/sort-key.ts';

type Pair = [string | null, string | null];

const between: Pair[] = [];
const add = (a: string | null, b: string | null): string => {
    between.push([a, b]);
    return keyBetween(a, b);
};

// 1. 起点和 Web 测试里列出的情形
add(null, null);
for (const pair of [
    [null, 'a1'],
    ['a1', null],
    ['a1', 'a2'],
    ['a1', 'a1V'],
    ['a1V', 'a2'],
    ['az', 'b11'],
    ['a', 'a1'],
    ['V', null],
    ['V', 'W'],
    ['Vz', 'W'],
    [null, '1'],
    ['zz', null],
    ['bzz', null],
    ['az', null],
    ['b1z', null],
    ['a1V', null],
    ['zzz', null],
    ['y', null],
    ['a0', null],
    ['b1', null],
    ['1', '2'],
    ['1', '3'],
    ['01', '1'],
    ['a1', 'a10'],
    ['A', 'a'],
    ['a1z', 'a2'],
    ['a1zz', 'a2'],
    [null, 'a11'],
    [null, '01'],
] as Pair[]) {
    add(pair[0], pair[1]);
}

// 2. 连续在末尾追加：覆盖一位、两位计数器的进位
let last: string | null = null;
for (let i = 0; i < 130; i++) last = add(last, null);

// 3. 反复插在同一个位置（后一个键不变，前一个键逐步逼近）
let low = 'a1';
for (let i = 0; i < 40; i++) low = add(low, 'a2');

// 4. 反复插在同一个位置（前一个键不变，后一个键逐步逼近）
let high = 'a2';
for (let i = 0; i < 40; i++) high = add('a1', high);

// 5. 反复插到最前面
let first = 'a1';
for (let i = 0; i < 40; i++) first = add(null, first);

// 6. 从上面得到的键里取相邻的一对，在中间插入（固定种子的伪随机，结果可复现）
const pool = [...new Set(between.map(([a, b]) => keyBetween(a, b)))].sort();
let seed = 20261130;
const random = (n: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
};
for (let i = 0; i < 60; i++) {
    const index = random(pool.length - 1);
    add(pool[index]!, pool[index + 1]!);
}

const vectors = {
    description:
        '文件夹排序键（sort_key）的测试向量：给定前后两个键，生成介于两者之间的新键；以及按排序键排序的结果。规范见 docs/08-data-model.md 第 5 节。Web（TypeScript）和 App（Dart）的测试读同一份文件。',
    provenance:
        '由 apps/web/scripts/generate-sort-key-vectors.ts 用 Web 端的实现（apps/web/app/utils/helper/sort-key.ts 的 keyBetween、compareBySortKey）生成。',
    conventions: {
        between:
            'a 为 null 表示排在最前，b 为 null 表示排在最后；key 是 keyBetween(a, b) 的结果，严格介于 a、b 之间，不以 0 结尾',
        compare:
            '键按 UTF-16 码元逐个比较（JavaScript 的 <，Dart 的 String.compareTo），不按语言习惯；键相同时按 id 同样比较',
        invalid: 'a >= b 时报错，不生成键',
    },
    between: between.map(([a, b]) => ({ a, b, key: keyBetween(a, b) })),
    invalid: [
        { a: 'a2', b: 'a1' },
        { a: 'a1', b: 'a1' },
        { a: 'b', b: 'a' },
        { a: 'a10', b: 'a1' },
    ],
    order: [
        {
            items: [
                { id: '1', sort_key: 'a' },
                { id: '2', sort_key: 'B' },
                { id: '3', sort_key: '9' },
            ],
        },
        {
            items: [
                { id: 'b', sort_key: 'V' },
                { id: 'a', sort_key: 'V' },
            ],
        },
        {
            items: [
                { id: 'x', sort_key: 'a1V' },
                { id: 'y', sort_key: 'a1' },
                { id: 'z', sort_key: 'a2' },
                { id: 'w', sort_key: 'Zz' },
                { id: 'v', sort_key: 'b11' },
            ],
        },
    ].map(({ items }) => ({ items, sorted_ids: [...items].sort(compareBySortKey).map((item) => item.id) })),
};

for (const { a, b } of vectors.invalid) {
    let threw = false;
    try {
        keyBetween(a, b);
    } catch {
        threw = true;
    }
    if (!threw) throw new Error(`expected keyBetween(${a}, ${b}) to throw`);
}

const target = new URL('../../../packages/shared/vectors/sort-key.json', import.meta.url);
writeFileSync(target, `${JSON.stringify(vectors, null, 4)}\n`);
console.log(`Wrote ${vectors.between.length} between cases to ${target.pathname}`);
