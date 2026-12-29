// Cloudflare 的 D1 当日额度用完时的接口表现（docs/03-quota-budget.md 第 6 节、docs/10-api.md 第 1.2 节）。
// 真的把额度用完做不到，这里把数据库包一层，让查询报出 D1 在额度用完时的原话。
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import type { Env } from '../src/env';
import type { ErrorBody } from '../src/errors';
import { d1DailyLimit } from '../src/infra/database';
import { createClaimedApp, resetDatabase } from './helpers';
import { apply, type Claimed, id, mid, noteCreate, row } from './notes-helpers';

const realDb = (env as unknown as Env).DB;

/** D1 在额度用完时报的错，原文见 src/infra/database.ts 的 DAILY_LIMIT */
const limitError = (kind: 'read' | 'write') =>
    new Error(`D1_ERROR: Your account has exceeded D1’s free tier daily row ${kind} limit. Resets at 00:00 UTC.`);

const WRITE = /^\s*(insert|update|delete|replace)\b/i;

/**
 * 额度用完的数据库。read：所有查询都失败；write：读照常，写失败。
 * 失败的语句换成一个只会报错的假对象，不把它交给真的 batch。
 */
function exhaustedDb(kind: 'read' | 'write'): D1Database {
    const failing = new WeakSet<object>();
    const fake = (): D1PreparedStatement => {
        const reject = () => Promise.reject(limitError(kind));
        const statement = { first: reject, all: reject, run: reject, raw: reject } as unknown as D1PreparedStatement;
        (statement as unknown as { bind: () => D1PreparedStatement }).bind = () => statement;
        failing.add(statement);
        return statement;
    };
    return new Proxy(realDb, {
        get(target, property) {
            if (property === 'prepare') {
                return (sql: string) => (kind === 'read' || WRITE.test(sql) ? fake() : target.prepare(sql));
            }
            if (property === 'batch') {
                return (statements: D1PreparedStatement[]) =>
                    kind === 'read' || statements.some((s) => failing.has(s))
                        ? Promise.reject(limitError(kind))
                        : target.batch(statements);
            }
            const value = Reflect.get(target, property) as unknown;
            return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
    });
}

const errorOf = async (res: Response) => ((await res.json()) as ErrorBody).error;

/** 假时钟是 2026-11-26 12:00 UTC，离下一个 UTC 零点还有 12 小时 */
const UNTIL_MIDNIGHT = 12 * 60 * 60;

beforeEach(resetDatabase);

let errors: MockInstance<typeof console.error>;
beforeEach(() => {
    errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errors.mockRestore());

describe('D1 当日额度用完', () => {
    let t: Claimed;
    beforeEach(async () => {
        t = await createClaimedApp();
        await apply(t, noteCreate(10, { markdown: '第一版' }));
    });

    it('读取额度用完：任何接口都返回 503 quota_exhausted，告诉客户端到 UTC 零点恢复', async () => {
        const db = exhaustedDb('read');
        for (const path of ['/api/v1/meta', '/api/v1/auth/session', '/api/v1/notes']) {
            const res = await t.request(path, { headers: { cookie: t.cookie } }, { DB: db });
            expect(res.status, path).toBe(503);
            expect(res.headers.get('Retry-After')).toBe(String(UNTIL_MIDNIGHT));
            expect(await errorOf(res)).toMatchObject({
                code: 'quota_exhausted',
                details: { retry_after: UNTIL_MIDNIGHT, limit: 'rows_read' },
            });
        }
        // 日志写明是额度，不当成未知错误
        const logged = errors.mock.calls.map((call) => call.join(' '));
        expect(logged.some((line) => line.includes('d1 daily limit reached rows_read'))).toBe(true);
        expect(logged.some((line) => line.startsWith('unhandled'))).toBe(false);
    });

    it('写入额度用完：读照常；保存返回 503 quota_exhausted，什么也没写进去；恢复后照常保存', async () => {
        const db = exhaustedDb('write');
        const list = await t.request('/api/v1/notes', { headers: { cookie: t.cookie } }, { DB: db });
        expect(list.status).toBe(200);

        const save = (markdown: string, override: Partial<Env> = {}) =>
            t.send(
                'PUT',
                `/api/v1/notes/${id(10)}/content`,
                {
                    mutation_id: mid(),
                    base_content_version: 1,
                    format: 'markdown',
                    markdown,
                    excerpt: markdown,
                    schema_version: 0,
                },
                { cookie: t.cookie },
                override,
            );
        const rejected = await save('额度用完时写的', { DB: db });
        expect(rejected.status).toBe(503);
        expect(rejected.headers.get('Retry-After')).toBe(String(UNTIL_MIDNIGHT));
        expect(await errorOf(rejected)).toMatchObject({
            code: 'quota_exhausted',
            details: { retry_after: UNTIL_MIDNIGHT, limit: 'rows_written' },
        });
        expect((await row<{ markdown: string }>('SELECT markdown FROM note_contents'))?.markdown).toBe('第一版');

        // 次日额度恢复：客户端重发草稿里的内容，照常保存
        const accepted = await save('额度用完时写的');
        expect(accepted.status).toBe(200);
        expect((await row<{ markdown: string }>('SELECT markdown FROM note_contents'))?.markdown).toBe(
            '额度用完时写的',
        );
    });

    it('离 UTC 零点只剩不到一秒时，Retry-After 也至少是 1', async () => {
        t.clock.advance(UNTIL_MIDNIGHT * 1000 - 300);
        const res = await t.request('/api/v1/meta', {}, { DB: exhaustedDb('read') });
        expect(res.status).toBe(503);
        expect(res.headers.get('Retry-After')).toBe('1');
    });
});

describe('识别 D1 的额度报错', () => {
    it('读取和写入两种原话，直撇号和弯撇号都认', () => {
        expect(d1DailyLimit(limitError('read'))).toBe('rows_read');
        expect(d1DailyLimit(limitError('write'))).toBe('rows_written');
        expect(d1DailyLimit(new Error("Your account has exceeded D1's free tier daily row read limit"))).toBe(
            'rows_read',
        );
    });

    it('被包过一层的也认', () => {
        const wrapped = new Error('Failed query', { cause: limitError('write') });
        expect(d1DailyLimit(wrapped)).toBe('rows_written');
    });

    it('别的错误不算', () => {
        expect(d1DailyLimit(new Error('D1_ERROR: UNIQUE constraint failed: notes.id'))).toBeNull();
        expect(d1DailyLimit('daily row read limit')).toBeNull();
        expect(d1DailyLimit(null)).toBeNull();
    });

    it('别的数据库错误照旧是 500 internal_error', async () => {
        const t = await createClaimedApp();
        const broken = new Proxy(realDb, {
            get(target, property) {
                if (property === 'prepare') {
                    return () => {
                        throw new Error('D1_ERROR: something else');
                    };
                }
                const value = Reflect.get(target, property) as unknown;
                return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
            },
        });
        const res = await t.request('/api/v1/meta', {}, { DB: broken });
        expect(res.status).toBe(500);
        expect((await errorOf(res)).code).toBe('internal_error');
    });
});
