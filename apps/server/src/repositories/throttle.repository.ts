import type { Database } from '../infra/database';

export interface ThrottleRow {
    fail_count: number;
    locked_until: number | null;
}

/** 失败锁定的计数。bucket 的命名见 docs/08-data-model.md 第 3 节。 */
export class ThrottleRepository {
    constructor(private readonly db: Database) {}

    selectStatement(bucket: string): D1PreparedStatement {
        return this.db.prepare(`SELECT fail_count, locked_until FROM auth_throttle WHERE bucket = ?1`).bind(bucket);
    }

    find(bucket: string): Promise<ThrottleRow | null> {
        return this.db.first<ThrottleRow>(
            `SELECT fail_count, locked_until FROM auth_throttle WHERE bucket = ?1`,
            bucket,
        );
    }

    /** 记一次失败。失败次数和锁定到何时由调用方算好传入。 */
    recordFailureStatement(
        bucket: string,
        failCount: number,
        lockedUntil: number | null,
        now: number,
    ): D1PreparedStatement {
        return this.db
            .prepare(
                `INSERT INTO auth_throttle (bucket, fail_count, locked_until, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (bucket) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
            )
            .bind(bucket, failCount, lockedUntil, now);
    }

    /**
     * 清掉全部与主密码有关的失败计数（登录和再次验证）。重置主密码时用：旧密码的失败记录不再有意义。
     * 私密笔记本解锁的失败计数不在其中，那是另一个密码。
     */
    clearLoginStatement(): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM auth_throttle WHERE bucket LIKE 'login:%' OR bucket LIKE 'reauth:%'`);
    }

    /** 验证成功后清零。 */
    clearStatement(bucket: string): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM auth_throttle WHERE bucket = ?1`).bind(bucket);
    }
}
