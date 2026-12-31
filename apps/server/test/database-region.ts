// 本地模拟的 D1 不带区域。这里包一层，查询结果里像线上那样带着答复的区域。
import { env } from 'cloudflare:workers';
import type { Env } from '../src/env';

/** 本地模拟的 D1，查询结果里像线上那样带着答复的区域 */
export function databaseIn(region: string, primary = true): D1Database {
    const served = <T extends D1Response>(result: T): T => ({
        ...result,
        meta: { ...result.meta, served_by_region: region, served_by_primary: primary },
    });
    const statement = (inner: D1PreparedStatement): D1PreparedStatement =>
        new Proxy(inner, {
            get(target, key) {
                if (key === 'bind') return (...values: unknown[]) => statement(target.bind(...values));
                if (key === 'all') return async () => served(await target.all());
                const value: unknown = Reflect.get(target, key, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
    return new Proxy((env as unknown as Env).DB, {
        get(target, key) {
            if (key === 'prepare') return (sql: string) => statement(target.prepare(sql));
            const value: unknown = Reflect.get(target, key, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}
