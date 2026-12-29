import type { Database } from '../infra/database';

/** instance 表里的那唯一一行。未认领时不存在。 */
export interface InstanceRow {
    instance_id: string;
    canonical_origin: string;
    claimed_at: number;
    sync_epoch: number;
    settings: string;
    r2_bytes_used: number;
    r2_bytes_reserved: number;
    r2_quota_bytes: number;
}

/** 主密码校验需要的字段。 */
export interface InstanceAuthRow {
    login_salt: string;
    login_kdf: string;
    login_verifier: string;
    settings: string;
}

export interface ClaimInput {
    instanceId: string;
    canonicalOrigin: string;
    claimedAt: number;
    loginSalt: string;
    loginKdf: string;
    loginVerifier: string;
    r2QuotaBytes: number;
    /** 实例设置的初始值（JSON），例如认领时选的语言 */
    settings: string;
}

export class InstanceRepository {
    constructor(private readonly db: Database) {}

    /** 读取实例信息。实例还没有被认领时返回 null。 */
    find(): Promise<InstanceRow | null> {
        return this.db.first<InstanceRow>(
            `SELECT instance_id, canonical_origin, claimed_at, sync_epoch, settings,
                    r2_bytes_used, r2_bytes_reserved, r2_quota_bytes
             FROM instance WHERE id = 1`,
        );
    }

    /**
     * 保存限额设置。附件总容量上限单独存在一列上，不传则不改。
     * 分享熔断的状态（share_breaker 这个键）不由这里改：它以数据库里此刻的值为准。
     * 调用方是「读出来、改几项、整个写回去」，中间如果正好触发了熔断，不能把刚记下的状态盖掉。
     */
    async updateSettings(settings: string, r2QuotaBytes?: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `UPDATE instance
                     SET settings = CASE
                             WHEN json_extract(settings, '$.share_breaker') IS NULL THEN json_remove(?1, '$.share_breaker')
                             ELSE json_set(?1, '$.share_breaker', json(json_extract(settings, '$.share_breaker')))
                         END,
                         r2_quota_bytes = COALESCE(?2, r2_quota_bytes)
                     WHERE id = 1`,
                )
                .bind(settings, r2QuotaBytes ?? null),
        ]);
    }

    /** 记下分享熔断的状态。只改设置里的这一个键，别的设置不动。传 null 表示清掉。 */
    async setShareBreaker(state: string | null): Promise<void> {
        const statement =
            state === null
                ? this.db.prepare(
                      `UPDATE instance SET settings = json_remove(settings, '$.share_breaker') WHERE id = 1`,
                  )
                : this.db
                      .prepare(
                          `UPDATE instance SET settings = json_set(settings, '$.share_breaker', json(?1)) WHERE id = 1`,
                      )
                      .bind(state);
        await this.db.batch([statement]);
    }

    /**
     * 换规范源。Passkey 是绑定在域名上的，换了之后一个也用不了，所以在同一批里全部删除，
     * 连同它们的密钥槽（docs/07-auth.md 第 5.2、11 节）。
     */
    async updateCanonicalOrigin(origin: string): Promise<void> {
        await this.db.batch([
            this.db.prepare(`UPDATE instance SET canonical_origin = ?1 WHERE id = 1`).bind(origin),
            ...this.deletePasskeysStatements(),
        ]);
    }

    /** 删除全部 Passkey 和它们的密钥槽。二级密码槽和恢复密钥槽不动。 */
    deletePasskeysStatements(): D1PreparedStatement[] {
        return [
            this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'passkey'`),
            this.db.prepare(`DELETE FROM passkeys`),
        ];
    }

    /** 替换主密码的盐、KDF 参数和校验值。 */
    updateLoginStatement(input: { salt: string; kdf: string; verifier: string; now: number }): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE instance SET login_salt = ?1, login_kdf = ?2, login_verifier = ?3, login_changed_at = ?4 WHERE id = 1`,
            )
            .bind(input.salt, input.kdf, input.verifier, input.now);
    }

    /** 断言：实例已认领，而且这个 RESET_TOKEN（的哈希）之前没用过。放在重置那一批语句的最前面。 */
    assertResetTokenUnusedStatement(tokenHash: string): D1PreparedStatement {
        return this.db.assertExists(
            `SELECT 1 FROM instance WHERE id = 1 AND (reset_token_used IS NULL OR reset_token_used <> ?1)`,
            tokenHash,
        );
    }

    /**
     * 用 RESET_TOKEN 重置主密码的语句。
     * 条件里带着「这个令牌之前没用过」：同一个令牌第二次使用时不会改动任何行。
     */
    resetLoginStatement(input: {
        salt: string;
        kdf: string;
        verifier: string;
        now: number;
        tokenHash: string;
    }): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE instance
                 SET login_salt = ?1, login_kdf = ?2, login_verifier = ?3, login_changed_at = ?4, reset_token_used = ?5
                 WHERE id = 1 AND (reset_token_used IS NULL OR reset_token_used <> ?5)`,
            )
            .bind(input.salt, input.kdf, input.verifier, input.now, input.tokenHash);
    }

    selectAuthStatement(): D1PreparedStatement {
        return this.db.prepare(`SELECT login_salt, login_kdf, login_verifier, settings FROM instance WHERE id = 1`);
    }

    findAuth(): Promise<InstanceAuthRow | null> {
        return this.db.first<InstanceAuthRow>(
            `SELECT login_salt, login_kdf, login_verifier, settings FROM instance WHERE id = 1`,
        );
    }

    /**
     * 认领用的语句：写入 instance 行，并初始化两条同步流的序号。
     * instance 行用「冲突则不写」：两个人同时认领时只有一个能写进去。
     * 调用方把它们和创建会话的语句放进同一个批次，并检查第一条语句是否真的写入了一行。
     */
    claimStatements(input: ClaimInput): D1PreparedStatement[] {
        return [
            this.db
                .prepare(
                    `INSERT INTO instance (id, instance_id, canonical_origin, claimed_at, login_salt, login_kdf, login_verifier, login_changed_at, r2_quota_bytes, settings)
           VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?3, ?7, ?8)
           ON CONFLICT (id) DO NOTHING`,
                )
                .bind(
                    input.instanceId,
                    input.canonicalOrigin,
                    input.claimedAt,
                    input.loginSalt,
                    input.loginKdf,
                    input.loginVerifier,
                    input.r2QuotaBytes,
                    input.settings,
                ),
            this.db.prepare(
                `INSERT OR IGNORE INTO sync_meta (scope, seq) VALUES ('normal', 0), ('vault', 0), ('otp', 0)`,
            ),
        ];
    }
}
