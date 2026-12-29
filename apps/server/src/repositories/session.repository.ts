import type { Database } from '../infra/database';

export type SessionKind = 'web' | 'app';

export interface SessionRow {
    id: string;
    kind: SessionKind;
    device_name: string;
    created_at: number;
    last_seen_at: number;
    expires_at: number;
    reauth_at: number | null;
    /** 私密笔记本的解锁态到何时为止。空表示未解锁 */
    vault_unlocked_until: number | null;
    /** 这一次是什么时候解锁的，用来算绝对上限 */
    vault_unlock_started: number | null;
    /** 锁屏的时间。空表示没有锁屏 */
    locked_at: number | null;
    /** 最后一次真有操作的时间（网页报的，docs/07-auth.md 第 6.1 节）。空表示这一列加上之前登录的，按 last_seen_at 算 */
    active_at: number | null;
    /** App 的设备解锁凭据的 HMAC（指纹解锁私密笔记本，docs/06-crypto-spec.md 第 4.3 节）。空表示没有登记 */
    device_unlock_verifier: string | null;
    /** 验证码器的解锁态到何时为止（docs/07-auth.md 第 12 节）。空表示未解锁 */
    otp_unlocked_until: number | null;
    /** 验证码器这一次是什么时候解锁的，用来算 1 小时的绝对上限 */
    otp_unlock_started: number | null;
}

export interface NewSession {
    id: string;
    tokenHash: string;
    kind: SessionKind;
    deviceName: string;
    now: number;
    expiresAt: number;
    /** 认领和登录本身就验证过密码，所以新会话直接算作「刚刚再次验证过」 */
    reauthAt: number | null;
    /** 从哪台设备登录的：known_devices.id */
    deviceId: string | null;
}

const COLUMNS = `id, kind, device_name, created_at, last_seen_at, expires_at, reauth_at, vault_unlocked_until, vault_unlock_started, locked_at, active_at, device_unlock_verifier, otp_unlocked_until, otp_unlock_started`;

export class SessionRepository {
    constructor(private readonly db: Database) {}

    /**
     * 创建会话的语句。
     * 传入 onlyIfInstanceId 时，只有当 instance 行确实是这个 id 才会创建：
     * 认领时用它保证「认领没成功，就不会留下会话」。
     */
    insertStatement(s: NewSession, onlyIfInstanceId?: string): D1PreparedStatement {
        const guard =
            onlyIfInstanceId === undefined ? '' : ` WHERE EXISTS (SELECT 1 FROM instance WHERE instance_id = ?8)`;
        const statement = this.db.prepare(
            `INSERT INTO sessions (id, token_hash, kind, device_name, created_at, last_seen_at, active_at, expires_at, reauth_at, device_id)
       SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?5, ?6, ?7, ?9${guard}`,
        );
        const params: unknown[] = [s.id, s.tokenHash, s.kind, s.deviceName, s.now, s.expiresAt, s.reauthAt];
        // ?8 是认领时的实例 id，?9 是设备。没有守卫时 ?8 占位不用
        params.push(onlyIfInstanceId ?? null, s.deviceId);
        return statement.bind(...params);
    }

    findByTokenHash(tokenHash: string): Promise<SessionRow | null> {
        return this.db.first<SessionRow>(`SELECT ${COLUMNS} FROM sessions WHERE token_hash = ?1`, tokenHash);
    }

    findById(id: string): Promise<SessionRow | null> {
        return this.db.first<SessionRow>(`SELECT ${COLUMNS} FROM sessions WHERE id = ?1`, id);
    }

    list(): Promise<SessionRow[]> {
        return this.db.all<SessionRow>(`SELECT ${COLUMNS} FROM sessions ORDER BY last_seen_at DESC`);
    }

    /** 顺延会话。调用方负责控制频率，不要每个请求都调。 */
    async touch(id: string, lastSeenAt: number, expiresAt: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(`UPDATE sessions SET last_seen_at = ?2, expires_at = ?3 WHERE id = ?1`)
                .bind(id, lastSeenAt, expiresAt),
        ]);
    }

    /** 按新的闲置时长重算这一类会话的到期时间（最后一次请求加上闲置时长） */
    async retime(kind: SessionKind, idleMs: number): Promise<void> {
        await this.db.batch([
            this.db.prepare(`UPDATE sessions SET expires_at = last_seen_at + ?2 WHERE kind = ?1`).bind(kind, idleMs),
        ]);
    }

    /** 记下「刚刚再次验证过」。锁着屏的话同时解开：解锁就是一次再次验证。输入密码、用 Passkey 都算一次操作 */
    async markReauthenticated(id: string, at: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(`UPDATE sessions SET reauth_at = ?2, active_at = ?2, locked_at = NULL WHERE id = ?1`)
                .bind(id, at),
        ]);
    }

    /** 记下最后一次操作的时间。锁着的不记：解锁才算 */
    async markActive(id: string, at: number): Promise<void> {
        await this.db.batch([
            this.db.prepare(`UPDATE sessions SET active_at = ?2 WHERE id = ?1 AND locked_at IS NULL`).bind(id, at),
        ]);
    }

    /** 这一类没锁着的会话都从 at 起重新算闲置（自动锁屏的设置改了，之前没报过操作） */
    async resetActive(kind: SessionKind, at: number): Promise<void> {
        await this.db.batch([
            this.db.prepare(`UPDATE sessions SET active_at = ?2 WHERE kind = ?1 AND locked_at IS NULL`).bind(kind, at),
        ]);
    }

    /**
     * 锁屏。私密笔记本、验证码器随之上锁，「最近再次验证过」也作废：解锁之后才算。
     * 已经锁着的不改时间。
     */
    async lock(id: string, at: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `UPDATE sessions SET locked_at = COALESCE(locked_at, ?2), reauth_at = NULL,
                            vault_unlocked_until = NULL, vault_unlock_started = NULL,
                            otp_unlocked_until = NULL, otp_unlock_started = NULL
                     WHERE id = ?1`,
                )
                .bind(id, at),
        ]);
    }

    /**
     * 顺延私密笔记本的解锁态：只在这个会话还是同一次解锁（started 没变）、没有上锁也没有锁屏时才写。
     * 判断「解锁着」用的是请求开始时读到的会话行，这期间别处上了锁的，在途的请求不能把它重新解开。
     */
    vaultExtendStatement(id: string, until: number, started: number): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE sessions SET vault_unlocked_until = ?2
                 WHERE id = ?1 AND vault_unlock_started = ?3 AND vault_unlocked_until IS NOT NULL AND locked_at IS NULL`,
            )
            .bind(id, until, started);
    }

    /** 顺延验证码器的解锁态。条件同 vaultExtendStatement。 */
    otpExtendStatement(id: string, until: number, started: number): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE sessions SET otp_unlocked_until = ?2
                 WHERE id = ?1 AND otp_unlock_started = ?3 AND otp_unlocked_until IS NOT NULL AND locked_at IS NULL`,
            )
            .bind(id, until, started);
    }

    /** 记下私密笔记本的解锁态。until 为 null 表示上锁。 */
    vaultUnlockStatement(id: string, until: number | null, started: number | null): D1PreparedStatement {
        return this.db
            .prepare(`UPDATE sessions SET vault_unlocked_until = ?2, vault_unlock_started = ?3 WHERE id = ?1`)
            .bind(id, until, started);
    }

    /** 记下验证码器的解锁态。until 为 null 表示上锁。 */
    otpUnlockStatement(id: string, until: number | null, started: number | null): D1PreparedStatement {
        return this.db
            .prepare(`UPDATE sessions SET otp_unlocked_until = ?2, otp_unlock_started = ?3 WHERE id = ?1`)
            .bind(id, until, started);
    }

    /** 除了 keepId 这个会话，其余会话的验证码器都上锁（换密钥之后）。keepId 为 null 时全部上锁（停用、重置）。 */
    otpLockOthersStatement(keepId: string | null): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE sessions SET otp_unlocked_until = NULL, otp_unlock_started = NULL
                 WHERE otp_unlocked_until IS NOT NULL AND id IS NOT ?1`,
            )
            .bind(keepId);
    }

    /** 记下（或清掉）这个会话的设备解锁凭据的 HMAC。 */
    deviceUnlockStatement(id: string, verifier: string | null): D1PreparedStatement {
        return this.db.prepare(`UPDATE sessions SET device_unlock_verifier = ?2 WHERE id = ?1`).bind(id, verifier);
    }

    /** 删除全部会话的语句。传入 exceptId 时保留那一个。 */
    deleteAllStatement(exceptId?: string): D1PreparedStatement {
        return exceptId === undefined
            ? this.db.prepare(`DELETE FROM sessions`)
            : this.db.prepare(`DELETE FROM sessions WHERE id <> ?1`).bind(exceptId);
    }

    /** 删除一个会话。返回是否真的删掉了。before 是要和它一起、排在它前面执行的语句 */
    async delete(id: string, before: D1PreparedStatement[] = []): Promise<boolean> {
        const results = await this.db.batch([
            ...before,
            this.db.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(id),
        ]);
        return (results.at(-1)?.meta.changes ?? 0) > 0;
    }
}
