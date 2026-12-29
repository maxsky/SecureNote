import { readFileSync } from 'node:fs';
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript';
import { describe, expect, it } from 'vitest';
import { createApiClient, isApiErrorBody } from '../src';

const specUrl = new URL('../openapi.json', import.meta.url);
const generatedUrl = new URL('../src/generated/openapi.ts', import.meta.url);
const normalize = (text: string): string => text.replace(/\r\n/g, '\n');

describe('生成的类型', () => {
    it('与 openapi.json 一致（不一致时运行 yarn workspace @securenote/api-contract generate）', async () => {
        const fresh = `${COMMENT_HEADER}${astToString(await openapiTS(specUrl))}`;
        expect(normalize(readFileSync(generatedUrl, 'utf8'))).toBe(normalize(fresh));
    });
});

describe('契约的写法', () => {
    /** 契约里每一个 schema 节点，连同它的位置。 */
    function* schemaNodes(node: unknown, path = ''): Generator<[string, Record<string, unknown>]> {
        if (!node || typeof node !== 'object') return;
        if (!Array.isArray(node)) yield [path, node as Record<string, unknown>];
        for (const [key, value] of Object.entries(node)) yield* schemaNodes(value, `${path}/${key}`);
    }

    // 「可为空的对象」会被导出成 allOf 里带一个允许为 null 的类型。这种写法语义上不成立，
    // 生成的 TypeScript 类型是错的，Dart 的生成器也不认。没有的字段应当不出现（optional），而不是给 null
    it('没有「可为空的对象引用」：这样的字段应当做成可选的', () => {
        const spec: unknown = JSON.parse(readFileSync(specUrl, 'utf8'));
        const offenders: string[] = [];
        for (const [path, node] of schemaNodes(spec)) {
            const parts = Array.isArray(node.allOf) ? (node.allOf as Record<string, unknown>[]) : [];
            const allowsNull = parts.some((part) => Array.isArray(part.type) && part.type.includes('null'));
            if (allowsNull) offenders.push(path);
        }
        expect(offenders).toEqual([]);
    });

    type Operation = { parameters?: { name: string; schema?: Record<string, unknown> }[]; requestBody?: unknown };
    const operations = (): [string, Operation][] => {
        const spec = JSON.parse(readFileSync(specUrl, 'utf8')) as { paths: Record<string, Record<string, Operation>> };
        return Object.entries(spec.paths).flatMap(([path, methods]) =>
            Object.entries(methods).map(([method, op]): [string, Operation] => [`${method.toUpperCase()} ${path}`, op]),
        );
    };

    // App 的生成器（swagger_parser）遇到下面两种写法时整个接口都不生成（docs/10-api.md 第 4 节）
    it('参数不用 anyOf、oneOf：几种取值时改成带 pattern 的字符串', () => {
        const offenders = operations().flatMap(([name, op]) =>
            (op.parameters ?? [])
                .filter((param) => param.schema && ('anyOf' in param.schema || 'oneOf' in param.schema))
                .map((param) => `${name} ${param.name}`),
        );
        expect(offenders).toEqual([]);
    });

    it('请求体的类型不用通配符：列出具体的类型', () => {
        const offenders = operations().flatMap(([name, op]) => {
            const content = (op.requestBody as { content?: Record<string, unknown> } | undefined)?.content ?? {};
            return Object.keys(content)
                .filter((type) => type.includes('*'))
                .map((type) => `${name} ${type}`);
        });
        expect(offenders).toEqual([]);
    });
});

describe('createApiClient', () => {
    it('按契约里的路径发请求，并解析 JSON', async () => {
        const seen: Request[] = [];
        const client = createApiClient({
            baseUrl: 'https://note.example',
            fetch: async (request) => {
                seen.push(request);
                return Response.json({ salt: 'AAECAwQFBgcICQoLDA0ODw', kdf: { alg: 'argon2id' } });
            },
        });
        const { data, error, response } = await client.GET('/api/v1/auth/params');
        expect(seen[0]?.url).toBe('https://note.example/api/v1/auth/params');
        expect(response.status).toBe(200);
        expect(error).toBeUndefined();
        expect(data?.salt).toBe('AAECAwQFBgcICQoLDA0ODw');
    });

    it('把请求体序列化成 JSON', async () => {
        let body: unknown;
        const client = createApiClient({
            baseUrl: 'https://note.example',
            fetch: async (request) => {
                body = await request.json();
                return Response.json(
                    { error: { code: 'invalid_credentials', message: '密码不正确' } },
                    { status: 401 },
                );
            },
        });
        const { data, error, response } = await client.POST('/api/v1/auth/login', {
            body: { login_auth: 'abc', device_name: 'Chrome · Windows', client: 'web' },
        });
        expect(body).toEqual({ login_auth: 'abc', device_name: 'Chrome · Windows', client: 'web' });
        expect(response.status).toBe(401);
        expect(data).toBeUndefined();
        expect(isApiErrorBody(error)).toBe(true);
        expect(error?.error.code).toBe('invalid_credentials');
    });
});

describe('isApiErrorBody', () => {
    it('只认统一的错误格式', () => {
        expect(isApiErrorBody({ error: { code: 'not_found', message: '接口不存在' } })).toBe(true);
        expect(isApiErrorBody({ error: { code: 'locked_out', message: 'x', details: { retry_after: 60 } } })).toBe(
            true,
        );
        expect(isApiErrorBody(null)).toBe(false);
        expect(isApiErrorBody('<!DOCTYPE html>')).toBe(false);
        expect(isApiErrorBody({ error: 'oops' })).toBe(false);
        expect(isApiErrorBody({ error: { code: 1, message: 'x' } })).toBe(false);
    });
});
