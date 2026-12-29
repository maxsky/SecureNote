// 契约的兼容检查（test/compat.ts）：先用小的样例核对每条规则，再拿当前的契约和上一个正式版的快照比较。
// 快照在 baseline/ 里，发布正式版时存一份（docs/16-deployment.md 发布那一节）；还没有快照时跳过最后一项。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compatibilityProblems, type Spec } from './compat';

const spec = (schemas: Record<string, unknown>, paths?: Spec['paths']): Spec => ({
    paths: paths ?? {
        '/api/v1/things': {
            post: {
                parameters: [{ in: 'query', name: 'scope', required: false }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } },
                },
                responses: {
                    '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Output' } } } },
                },
            },
        },
    },
    components: { schemas: schemas as Record<string, Record<string, unknown>> },
});

const input = (extra: Record<string, unknown> = {}, required = ['name']) => ({
    type: 'object',
    properties: { name: { type: 'string' }, kind: { type: 'string', enum: ['a', 'b'] }, ...extra },
    required,
});
const output = (extra: Record<string, unknown> = {}, required = ['id', 'state']) => ({
    type: 'object',
    properties: { id: { type: 'string' }, state: { type: 'string', enum: ['x', 'y'] }, ...extra },
    required,
});
const base = spec({ Input: input(), Output: output() });

describe('兼容检查的规则', () => {
    it('一样的契约没有问题', () => {
        expect(compatibilityProblems(base, base)).toEqual([]);
    });

    it('可以加接口、加可选的字段、给返回的枚举加值', () => {
        const current = spec({
            Input: input({ note: { type: 'string' } }),
            Output: output({ extra: { type: 'integer' }, state: { type: 'string', enum: ['x', 'y', 'z'] } }),
        });
        current.paths['/api/v1/new'] = { get: { responses: {} } };
        expect(compatibilityProblems(base, current)).toEqual([]);
    });

    it('删掉接口、请求或返回的字段、参数都不行', () => {
        const current = spec({
            Input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
            Output: output(),
        });
        current.paths['/api/v1/things']!.post!.parameters = [];
        const problems = compatibilityProblems(base, current);
        expect(problems).toContain('POST /api/v1/things parameter query:scope: removed');
        expect(problems).toContain('POST /api/v1/things body.kind: removed from the request');

        const noOutput = spec({
            Input: input(),
            Output: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        });
        expect(compatibilityProblems(base, noOutput)).toContain(
            'POST /api/v1/things 200.state: removed from the response',
        );

        expect(compatibilityProblems(base, spec({ Input: input(), Output: output() }, {}))).toEqual([
            'POST /api/v1/things: the endpoint was removed',
        ]);
    });

    it('新加的返回字段标成必填：新 App 连旧实例时拿不到（rc.1 之后的 device_token）', () => {
        const current = spec({
            Input: input(),
            Output: output({ device_token: { type: ['string', 'null'] } }, ['id', 'state', 'device_token']),
        });
        expect(compatibilityProblems(base, current)).toEqual([
            'POST /api/v1/things 200.device_token: a new response field must be optional',
        ]);
    });

    it('请求里新加必填的字段、参数，或者可选的改成必填：旧 App 不会发', () => {
        const current = spec({
            Input: input({ token: { type: 'string' } }, ['name', 'token', 'kind']),
            Output: output(),
        });
        current.paths['/api/v1/things']!.post!.parameters = [
            { in: 'query', name: 'scope', required: true },
            { in: 'query', name: 'page', required: true },
        ];
        expect(compatibilityProblems(base, current).sort()).toEqual(
            [
                'POST /api/v1/things body.kind: became required in the request',
                'POST /api/v1/things body.token: a new request field must be optional',
                'POST /api/v1/things parameter query:page: a new parameter must be optional',
                'POST /api/v1/things parameter query:scope: became required',
            ].sort(),
        );
    });

    it('返回里原来必填的改成可选、类型变宽：旧 App 认为一定有、解析不了 null', () => {
        const current = spec({ Input: input(), Output: output({ id: { type: ['string', 'null'] } }, ['id']) });
        expect(compatibilityProblems(base, current).sort()).toEqual(
            [
                'POST /api/v1/things 200.id: the response type now also allows null',
                'POST /api/v1/things 200.state: is no longer always in the response',
            ].sort(),
        );
    });

    it('请求的枚举去掉值、类型变窄：旧 App 还会这样发', () => {
        const current = spec({
            Input: input({ kind: { type: 'string', enum: ['a'] }, name: { type: 'integer' } }),
            Output: output(),
        });
        expect(compatibilityProblems(base, current).sort()).toEqual(
            [
                'POST /api/v1/things body.kind: the request no longer accepts "b"',
                'POST /api/v1/things body.name: the request no longer accepts string',
            ].sort(),
        );
    });

    it('展开 $ref、allOf 和数组；递归的结构不会转不出来', () => {
        const node = (extra: Record<string, unknown> = {}, required = ['type']) => ({
            type: 'object',
            properties: {
                type: { type: 'string' },
                content: { type: 'array', items: { $ref: '#/components/schemas/Node' } },
                ...extra,
            },
            required,
        });
        const wrap = {
            allOf: [
                { $ref: '#/components/schemas/Node' },
                { type: 'object', properties: { size: { type: 'integer' } }, required: ['size'] },
            ],
        };
        const before = spec({
            Input: input(),
            Output: output({ doc: { $ref: '#/components/schemas/Wrapped' } }),
            Node: node(),
            Wrapped: wrap,
        });
        const after = spec({
            Input: input(),
            Output: output({ doc: { $ref: '#/components/schemas/Wrapped' } }),
            Node: node({ marks: { type: 'array', items: { type: 'string' } } }, ['type', 'marks']),
            Wrapped: wrap,
        });
        // allOf 展开后的字段和递归进去的同一个结构各报一次：两处都真的会出问题
        expect(compatibilityProblems(before, after)).toEqual([
            'POST /api/v1/things 200.doc.content[].marks: a new response field must be optional',
            'POST /api/v1/things 200.doc.marks: a new response field must be optional',
        ]);
    });
});

describe('和上一个正式版的契约比较', () => {
    const dir = new URL('../baseline/', import.meta.url);
    const latest = existsSync(dir)
        ? readdirSync(dir)
              .filter((name) => /^v\d+\.\d+\.\d+\.json$/.test(name))
              .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
              .at(-1)
        : undefined;

    it.runIf(latest !== undefined)(`没有不兼容的改动（对比 baseline/${latest ?? '…'}）`, () => {
        const baseline = JSON.parse(readFileSync(new URL(latest!, dir), 'utf8')) as Spec;
        const current = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8')) as Spec;
        expect(compatibilityProblems(baseline, current)).toEqual([]);
    });
});
