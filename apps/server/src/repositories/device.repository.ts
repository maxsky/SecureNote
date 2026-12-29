import type { Database } from '../infra/database';

/** 登录过的设备。id 是设备令牌的 SHA-256（docs/07-auth.md 第 4.1 节）。 */
export class DeviceRepository {
    constructor(private readonly db: Database) {}

    selectStatement(id: string): D1PreparedStatement {
        return this.db.prepare(`SELECT id FROM known_devices WHERE id = ?1`).bind(id);
    }

    async exists(id: string): Promise<boolean> {
        return (await this.db.first(`SELECT id FROM known_devices WHERE id = ?1`, id)) !== null;
    }

    /**
     * 记下（或者刷新）一台设备。
     * 传入 onlyIfInstanceId 时，只有当 instance 行确实是这个 id 才写：认领时用它保证「认领没成功，就不会留下记录」。
     */
    rememberStatement(id: string, now: number, onlyIfInstanceId?: string): D1PreparedStatement {
        const guard =
            onlyIfInstanceId === undefined ? '' : ` WHERE EXISTS (SELECT 1 FROM instance WHERE instance_id = ?3)`;
        const statement = this.db.prepare(
            `INSERT INTO known_devices (id, created_at, last_seen_at) SELECT ?1, ?2, ?2${guard}
             ON CONFLICT (id) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
        );
        return onlyIfInstanceId === undefined ? statement.bind(id, now) : statement.bind(id, now, onlyIfInstanceId);
    }

    /** 忘掉某个会话是从哪台设备登录的那台。要放在删除会话之前 */
    forgetBySessionStatement(sessionId: string): D1PreparedStatement {
        return this.db
            .prepare(`DELETE FROM known_devices WHERE id = (SELECT device_id FROM sessions WHERE id = ?1)`)
            .bind(sessionId);
    }

    forgetAllStatement(): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM known_devices`);
    }

    /** 很久没用来登录、也没有会话还挂在它上面的设备 */
    purgeStatement(before: number): D1PreparedStatement {
        return this.db
            .prepare(
                `DELETE FROM known_devices WHERE last_seen_at < ?1
                 AND NOT EXISTS (SELECT 1 FROM sessions WHERE sessions.device_id = known_devices.id)`,
            )
            .bind(before);
    }
}
