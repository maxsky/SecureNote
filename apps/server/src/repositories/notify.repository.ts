import type { Database } from '../infra/database';

export interface EmailCounters {
    emails_sent: number;
    emails_skipped: number;
}

export interface NotifyMark {
    key: string;
    value: string;
    updated_at: number;
}

/**
 * 邮件通知用到的两样数据（docs/16-deployment.md 第 5.3 节）：
 * 每天发了几封（记在 usage_daily 上），以及 notify_marks 里的标记。
 */
export class NotifyRepository {
    constructor(private readonly db: Database) {}

    /**
     * 占一个名额：今天还没到上限时加 1，返回加完之后的数；占不到返回 null。
     * 用一条带条件的 UPSERT 完成，几个 Worker 实例同时发也不会超额。
     * 调用方保证上限不小于 1：今天的第一封走插入的分支，不经过条件。
     */
    async claim(day: string, dailyMax: number): Promise<number | null> {
        const row = await this.db.first<{ emails_sent: number }>(
            `INSERT INTO usage_daily (day, emails_sent) VALUES (?1, 1)
             ON CONFLICT (day) DO UPDATE SET emails_sent = emails_sent + 1
             WHERE emails_sent < ?2
             RETURNING emails_sent`,
            day,
            dailyMax,
        );
        return row?.emails_sent ?? null;
    }

    /** 记一封因为到了上限而没有发出的。 */
    async skip(day: string): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `INSERT INTO usage_daily (day, emails_skipped) VALUES (?1, 1)
                     ON CONFLICT (day) DO UPDATE SET emails_skipped = emails_skipped + 1`,
                )
                .bind(day),
        ]);
    }

    async counters(day: string): Promise<EmailCounters> {
        const row = await this.db.first<EmailCounters>(
            `SELECT emails_sent, emails_skipped FROM usage_daily WHERE day = ?1`,
            day,
        );
        return row ?? { emails_sent: 0, emails_skipped: 0 };
    }

    // ---------------------------------------------------------------- 标记

    marks(): Promise<NotifyMark[]> {
        return this.db.all<NotifyMark>(`SELECT key, value, updated_at FROM notify_marks`);
    }

    find(key: string): Promise<NotifyMark | null> {
        return this.db.first<NotifyMark>(`SELECT key, value, updated_at FROM notify_marks WHERE key = ?1`, key);
    }

    /** 写一个标记，已经有了就什么都不做。返回这一次是不是新写的：几个实例同时进入同一个状态时只有一个拿到 true。 */
    async enter(key: string, now: number): Promise<boolean> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `INSERT INTO notify_marks (key, value, updated_at) VALUES (?1, '1', ?2) ON CONFLICT (key) DO NOTHING`,
                )
                .bind(key, now),
        ]);
        return (result?.meta.changes ?? 0) === 1;
    }

    async remove(keys: string[]): Promise<void> {
        if (keys.length === 0) return;
        await this.db.batch(keys.map((key) => this.db.prepare(`DELETE FROM notify_marks WHERE key = ?1`).bind(key)));
    }

    /**
     * 给某个 id 的次数加 1，返回加完之后的次数。标记里存的是别的 id 时从 1 重新数。
     * value 的格式是「id:次数」。
     */
    async bump(key: string, id: string, now: number): Promise<number> {
        const row = await this.db.first<{ value: string }>(
            `INSERT INTO notify_marks (key, value, updated_at) VALUES (?1, ?2 || ':1', ?3)
             ON CONFLICT (key) DO UPDATE SET
               value = CASE
                   WHEN substr(value, 1, length(?2) + 1) = ?2 || ':'
                   THEN ?2 || ':' || (CAST(substr(value, length(?2) + 2) AS INTEGER) + 1)
                   ELSE excluded.value
               END,
               updated_at = excluded.updated_at
             RETURNING value`,
            key,
            id,
            now,
        );
        return Number(row?.value.slice(id.length + 1) ?? 0);
    }

    async set(key: string, value: string, now: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `INSERT INTO notify_marks (key, value, updated_at) VALUES (?1, ?2, ?3)
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
                )
                .bind(key, value, now),
        ]);
    }
}
