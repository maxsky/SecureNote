import type { Database } from '../infra/database';

export interface UsageRow {
    requests: number;
    share_requests: number;
    rows_read: number;
    rows_written: number;
    anon_writes: number;
}

export interface UsageDelta {
    requests?: number;
    shareRequests?: number;
    rowsRead?: number;
    rowsWritten?: number;
    anonWrites?: number;
}

/** 每日用量。day 是 UTC 日期（YYYY-MM-DD）。 */
export class UsageRepository {
    constructor(private readonly db: Database) {}

    selectStatement(day: string): D1PreparedStatement {
        return this.db
            .prepare(
                `SELECT requests, share_requests, rows_read, rows_written, anon_writes FROM usage_daily WHERE day = ?1`,
            )
            .bind(day);
    }

    async find(day: string): Promise<UsageRow | null> {
        return this.db.first<UsageRow>(
            `SELECT requests, share_requests, rows_read, rows_written, anon_writes FROM usage_daily WHERE day = ?1`,
            day,
        );
    }

    /** 最近若干天的用量，新的在前。用量面板的趋势图用。 */
    listRecent(days: number): Promise<(UsageRow & { day: string })[]> {
        return this.db.all<UsageRow & { day: string }>(
            `SELECT day, requests, share_requests, rows_read, rows_written, anon_writes
             FROM usage_daily ORDER BY day DESC LIMIT ?1`,
            days,
        );
    }

    async add(day: string, delta: UsageDelta): Promise<void> {
        await this.db.batch([this.addStatement(day, delta)]);
    }

    /** 给某一天的用量加上一个增量。当天的行不存在时创建。 */
    addStatement(day: string, delta: UsageDelta): D1PreparedStatement {
        return this.db
            .prepare(
                `INSERT INTO usage_daily (day, requests, share_requests, rows_read, rows_written, anon_writes) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (day) DO UPDATE SET
           requests = requests + excluded.requests,
           share_requests = share_requests + excluded.share_requests,
           rows_read = rows_read + excluded.rows_read,
           rows_written = rows_written + excluded.rows_written,
           anon_writes = anon_writes + excluded.anon_writes`,
            )
            .bind(
                day,
                delta.requests ?? 0,
                delta.shareRequests ?? 0,
                delta.rowsRead ?? 0,
                delta.rowsWritten ?? 0,
                delta.anonWrites ?? 0,
            );
    }
}
