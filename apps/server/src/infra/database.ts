/**
 * D1 的薄封装。所有查询都经过这里，目的有两个：
 * 1. 累计每次查询返回的读写行数，供用量统计使用（docs/03-quota-budget.md 第 7.4 节）。
 * 2. 写入一律走原生的 batch()，这样才能拿到行数，也才有「整批原子」的保证。
 */

/** 一次请求内累计的读写行数。 */
export class RowMeter {
    rowsRead = 0;
    rowsWritten = 0;
    /** 最近一次查询返回的数据库大小（字节）。D1 在每次查询的结果里都会带上它 */
    databaseBytes: number | null = null;
    /** 数据库（主库）所在的区域，大写的代码，例如 APAC。D1 在查询的结果里带上它，本地模拟的没有 */
    databaseRegion: string | null = null;

    add(
        meta:
            | Pick<
                  Partial<D1Meta>,
                  'rows_read' | 'rows_written' | 'size_after' | 'served_by_region' | 'served_by_primary'
              >
            | undefined,
    ): void {
        this.rowsRead += meta?.rows_read ?? 0;
        this.rowsWritten += meta?.rows_written ?? 0;
        if (typeof meta?.size_after === 'number') this.databaseBytes = meta.size_after;
        // 只读副本答复的，区域是副本的，不算
        if (meta?.served_by_region && meta.served_by_primary !== false) {
            this.databaseRegion = meta.served_by_region.toUpperCase();
        }
    }
}

/**
 * 「id 在这个列表里」的写法：把整个列表作为一个 JSON 数组参数传入，占一个绑定参数。
 * D1 一条语句最多绑定 100 个参数，逐个绑定的话列表一长就会超限。
 * 用法：`WHERE id IN ${IN_JSON_LIST}`，对应的参数用 jsonList(ids)。
 */
export const IN_JSON_LIST = '(SELECT value FROM json_each(?))';

export const jsonList = (values: readonly string[]): string => JSON.stringify(values);

/** 断言失败时 D1 报出的约束名，见 db/schema.ts 里的 _cas_guard 表。 */
const CAS_GUARD_CONSTRAINT = 'cas_guard';

/** 判断一次 batch 的失败是不是断言语句没通过（而不是别的数据库错误）。 */
export function isCasFailure(err: unknown): boolean {
    return err instanceof Error && err.message.includes(CAS_GUARD_CONSTRAINT);
}

/**
 * 免费计划的 D1 超过每日的读取行或写入行额度时，查询报的错（2026-09-01 起强制，00:00 UTC 重置）。
 * 原文是「Your account has exceeded D1's free tier daily row read limit」，写入的把 read 换成 write。
 * 撇号可能是直的也可能是弯的，只匹配后半句。
 */
const DAILY_LIMIT = /daily row (read|write) limit/i;

/**
 * 这个错误是不是 D1 的每日额度用完了。是的话返回用完的是哪一项，不是返回 null。
 * 错误可能被包过一层，顺着 cause 往下找。
 */
export function d1DailyLimit(err: unknown): 'rows_read' | 'rows_written' | null {
    for (let current = err, depth = 0; current instanceof Error && depth < 5; current = current.cause, depth++) {
        const match = DAILY_LIMIT.exec(current.message);
        if (match) return match[1]!.toLowerCase() === 'read' ? 'rows_read' : 'rows_written';
    }
    return null;
}

export class Database {
    constructor(
        private readonly d1: D1Database,
        readonly meter: RowMeter = new RowMeter(),
    ) {}

    prepare(sql: string): D1PreparedStatement {
        return this.d1.prepare(sql);
    }

    /** 读一行。没有则返回 null。 */
    async first<T>(sql: string, ...params: unknown[]): Promise<T | null> {
        const result = await this.d1
            .prepare(sql)
            .bind(...params)
            .all<T>();
        this.meter.add(result.meta);
        return result.results[0] ?? null;
    }

    /** 读多行。 */
    async all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
        const result = await this.d1
            .prepare(sql)
            .bind(...params)
            .all<T>();
        this.meter.add(result.meta);
        return result.results;
    }

    /**
     * 断言语句，放在 batch 的最前面：条件不成立时整批回滚（docs/09-sync-protocol.md 的 CAS 做法）。
     * 原理是往 _cas_guard 里插入一个违反约束的值。条件成立时它什么也不写。
     * `condition` 是一个能放进 EXISTS (...) 的查询。
     */
    assertExists(condition: string, ...params: unknown[]): D1PreparedStatement {
        return this.d1.prepare(`INSERT INTO _cas_guard (ok) SELECT 0 WHERE NOT EXISTS (${condition})`).bind(...params);
    }

    /** 与 assertExists 相反：查询有结果时整批回滚。用来断言「不存在」，例如移动文件夹不会成环。 */
    assertNotExists(condition: string, ...params: unknown[]): D1PreparedStatement {
        return this.d1.prepare(`INSERT INTO _cas_guard (ok) SELECT 0 WHERE EXISTS (${condition})`).bind(...params);
    }

    /**
     * 原子地执行一组语句：全部成功，或者全部回滚。
     * D1 没有交互式事务，这是唯一的原子写入手段。
     */
    async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
        const results = await this.d1.batch(statements);
        for (const r of results) this.meter.add(r.meta);
        return results;
    }
}
