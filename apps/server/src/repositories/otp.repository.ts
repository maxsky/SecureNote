// 验证码器的表（docs/08-data-model.md 第 13 节）：验证码器本身、条目、换手机的中转、换密钥的暂存。
// 这里只有语句；什么时候用、断言失败意味着什么，在 otp.service.ts 里。
import type { Database } from '../infra/database';

/** 验证码器的流当前的序号，写在别的语句里用。不占绑定参数 */
const OTP_SEQ = `(SELECT seq FROM sync_meta WHERE scope = 'otp')`;

/** 从备份写回途中，条目的 mutation_id 记的是这个：来自哪份备份。客户端的变更编号里没有冒号，撞不上 */
const restoreMark = (backupId: string) => `restore:${backupId}`;

/**
 * 拉取时「这一条已经拉过」的上界：id 都是小写的 UUID，`~`（0x7E）比其中任何字符都大，
 * 所以 (序号, '~') 表示「这个序号的全部」（docs/09-sync-protocol.md 第 12.1 节）。
 */
export const AFTER_ALL = '~';

export interface OtpRow {
    otp_id: string;
    sign_alg: string;
    root_public_key: string;
    recovery_public_key: string;
    recovery_slot: string;
    /** 根签名私钥对恢复密钥槽的签名（06 第 9.8 节的 otp-slot）。启用得早、还没补上的是 null */
    recovery_slot_signature: string | null;
    created_at: number;
    rekeyed_at: number | null;
}

export interface OtpItemRow {
    id: string;
    version: number;
    data: string;
    change_seq: number;
    mutation_id: string | null;
}

export interface OtpTransferRow {
    id: string;
    session_id: string;
    content: string | null;
    created_at: number;
    expires_at: number;
}

export interface OtpRekeyRow {
    id: string;
    session_id: string;
    expires_at: number;
}

export interface OtpRekeyEntry {
    id: string;
    version: number;
    /** 信封的 SHA-256，十六进制 */
    digest: string;
}

export interface NewOtp {
    otpId: string;
    signAlg: string;
    rootPublicKey: string;
    recoveryPublicKey: string;
    recoverySlot: string;
    /** 槽的签名：启用时核对过；从备份写回时核对不过的是 null */
    recoverySlotSignature: string | null;
    now: number;
}

export interface NewOtpItem {
    id: string;
    data: string;
    size: number;
}

export interface StagedOtpItem extends NewOtpItem {
    version: number;
    digest: string;
}

const ITEM_COLUMNS = 'id, version, data, change_seq, mutation_id';

export class OtpRepository {
    constructor(private readonly db: Database) {}

    // ---------------------------------------------------------------- 验证码器本身

    selectStatement(): D1PreparedStatement {
        return this.db.prepare(
            `SELECT otp_id, sign_alg, root_public_key, recovery_public_key, recovery_slot, recovery_slot_signature,
                    created_at, rekeyed_at
             FROM otp WHERE id = 1`,
        );
    }

    async find(): Promise<OtpRow | null> {
        const [result] = await this.db.batch([this.selectStatement()]);
        return (result?.results[0] as OtpRow | undefined) ?? null;
    }

    /** 启用。前面放一条断言：已经启用了的整批回滚。 */
    enableStatements(otp: NewOtp): D1PreparedStatement[] {
        return [
            this.db.assertNotExists(`SELECT 1 FROM otp`),
            // 上一次停用、重置之后不该留下任何东西；中途放弃的备份恢复可能留下条目，一并清掉
            ...this.contentWipeStatements(),
            this.db
                .prepare(
                    `INSERT INTO otp (id, otp_id, sign_alg, root_public_key, recovery_public_key, recovery_slot,
                                      recovery_slot_signature, created_at)
                     VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
                )
                .bind(
                    otp.otpId,
                    otp.signAlg,
                    otp.rootPublicKey,
                    otp.recoveryPublicKey,
                    otp.recoverySlot,
                    otp.recoverySlotSignature,
                    otp.now,
                ),
        ];
    }

    /** 断言验证码器还是这一个（没有在别处停用、重置后重新启用）。 */
    assertCurrentStatement(otpId: string): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 FROM otp WHERE otp_id = ?1`, otpId);
    }

    /** 断言验证码器没有启用。 */
    assertNotEnabledStatement(): D1PreparedStatement {
        return this.db.assertNotExists(`SELECT 1 FROM otp`);
    }

    /**
     * 断言验证码器和根公钥都还是 otp 这一份：除了上面那一条，还排除了别处换过密钥（换密钥不改 otp_id）。
     * 推送、放入中转的批次用它：解锁之后、写入之前别处提交了换密钥的，旧密钥下的新条目不会被写进去。
     */
    assertCurrentKeyStatement(otp: OtpRow): D1PreparedStatement {
        return this.db.assertExists(
            `SELECT 1 FROM otp WHERE otp_id = ?1 AND root_public_key = ?2`,
            otp.otp_id,
            otp.root_public_key,
        );
    }

    /**
     * 补上恢复密钥槽的签名（已有时覆盖）。断言验证码器、根公钥、槽都还是核对签名时读到的那一份：
     * 这期间别处换过密钥的，不会把旧槽的签名配到新槽上。
     */
    slotSignatureStatements(otp: OtpRow, signature: string): D1PreparedStatement[] {
        return [
            this.db.assertExists(
                `SELECT 1 FROM otp WHERE otp_id = ?1 AND root_public_key = ?2 AND recovery_slot = ?3`,
                otp.otp_id,
                otp.root_public_key,
                otp.recovery_slot,
            ),
            this.db.prepare(`UPDATE otp SET recovery_slot_signature = ?1 WHERE id = 1`).bind(signature),
        ];
    }

    /**
     * 停用、重置：删掉验证码器的全部数据和这条流的墓碑、处理过的变更，把这条流的 min_valid_seq 推到当前序号，
     * 旧游标一律失效。序号本身不归零。会话上的解锁态由调用方另外清掉。
     */
    wipeStatements(): D1PreparedStatement[] {
        return [
            this.db.prepare(`DELETE FROM otp`),
            ...this.contentWipeStatements(),
            this.db.prepare(`DELETE FROM tombstones WHERE scope = 'otp'`),
            this.db.prepare(`DELETE FROM applied_mutations WHERE scope = 'otp'`),
            this.db.prepare(`UPDATE sync_meta SET min_valid_seq = seq WHERE scope = 'otp'`),
        ];
    }

    private contentWipeStatements(): D1PreparedStatement[] {
        return [
            this.db.prepare(`DELETE FROM otp_items`),
            this.db.prepare(`DELETE FROM otp_transfers`),
            this.db.prepare(`DELETE FROM otp_rekey_items`),
            this.db.prepare(`DELETE FROM otp_rekeys`),
        ];
    }

    // ---------------------------------------------------------------- 条目

    findItem(id: string): Promise<OtpItemRow | null> {
        return this.db.first<OtpItemRow>(`SELECT ${ITEM_COLUMNS} FROM otp_items WHERE id = ?1`, id);
    }

    async itemCount(): Promise<number> {
        const row = await this.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM otp_items`);
        return row?.n ?? 0;
    }

    /**
     * 拉取：(change_seq, id) 排在 (cursor, after) 后面的条目和墓碑，各取 limit 条，由调用方合并后再截断。
     * 行值比较能用上 (change_seq, id) 的索引。after 是 AFTER_ALL 时就是序号大于 cursor 的。
     */
    changesStatements(cursor: number, after: string, limit: number): [D1PreparedStatement, D1PreparedStatement] {
        return [
            this.db
                .prepare(
                    `SELECT ${ITEM_COLUMNS} FROM otp_items
                     WHERE (change_seq, id) > (?1, ?2) ORDER BY change_seq, id LIMIT ?3`,
                )
                .bind(cursor, after, limit),
            this.db
                .prepare(
                    `SELECT id, change_seq FROM tombstones
                     WHERE scope = 'otp' AND (change_seq, id) > (?1, ?2) ORDER BY change_seq, id LIMIT ?3`,
                )
                .bind(cursor, after, limit),
        ];
    }

    /** 新建一条的语句（不含序号加 1 和处理过的变更），放在断言之后。 */
    insertItemStatement(item: NewOtpItem, mutationId: string, now: number): D1PreparedStatement {
        return this.db
            .prepare(
                `INSERT INTO otp_items (id, version, data, size, change_seq, mutation_id, created_at, updated_at)
                 VALUES (?1, 1, ?2, ?3, ${OTP_SEQ}, ?4, ?5, ?5)`,
            )
            .bind(item.id, item.data, item.size, mutationId, now);
    }

    /** 这一条现在的版本是 version（乐观并发的断言）。 */
    assertVersionStatement(id: string, version: number): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 FROM otp_items WHERE id = ?1 AND version = ?2`, id, version);
    }

    assertAbsentStatement(id: string): D1PreparedStatement {
        return this.db.assertNotExists(`SELECT 1 FROM otp_items WHERE id = ?1`, id);
    }

    /** 条目数还没到上限（新建前）。 */
    assertRoomStatement(max: number): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 WHERE (SELECT COUNT(*) FROM otp_items) < ?1`, max);
    }

    updateItemStatement(item: NewOtpItem, mutationId: string, now: number): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE otp_items SET version = version + 1, data = ?2, size = ?3, change_seq = ${OTP_SEQ},
                        mutation_id = ?4, updated_at = ?5
                 WHERE id = ?1`,
            )
            .bind(item.id, item.data, item.size, mutationId, now);
    }

    deleteItemStatement(id: string): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM otp_items WHERE id = ?1`).bind(id);
    }

    // ---------------------------------------------------------------- 换密钥

    findRekey(id: string): Promise<OtpRekeyRow | null> {
        return this.db.first<OtpRekeyRow>(`SELECT id, session_id, expires_at FROM otp_rekeys WHERE id = ?1`, id);
    }

    /** 开一份暂存。这个会话之前没提交的作废。 */
    beginRekeyStatements(id: string, sessionId: string, now: number, expiresAt: number): D1PreparedStatement[] {
        return [
            this.db
                .prepare(
                    `DELETE FROM otp_rekey_items WHERE rekey_id IN (SELECT id FROM otp_rekeys WHERE session_id = ?1)`,
                )
                .bind(sessionId),
            this.db.prepare(`DELETE FROM otp_rekeys WHERE session_id = ?1`).bind(sessionId),
            this.db
                .prepare(`INSERT INTO otp_rekeys (id, session_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`)
                .bind(id, sessionId, now, expiresAt),
        ];
    }

    /**
     * 上传一批。同一条再传覆盖前一次。暂存必须还在、还是这个会话的；写完之后这份暂存的条数不能超过
     * 条数上限和现在的条数里大的那个（正常的换密钥不会超过现在的条数，限额调低过时也不会被它挡住）。
     */
    stageRekeyItemsStatements(
        rekeyId: string,
        sessionId: string,
        items: StagedOtpItem[],
        now: number,
        maxItems: number,
    ): D1PreparedStatement[] {
        return [
            this.db.assertExists(
                `SELECT 1 FROM otp_rekeys WHERE id = ?1 AND session_id = ?2 AND expires_at > ?3`,
                rekeyId,
                sessionId,
                now,
            ),
            this.db
                .prepare(
                    `INSERT INTO otp_rekey_items (rekey_id, id, version, data, size, digest)
                     SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
                            json_extract(value, '$[3]'), json_extract(value, '$[4]')
                     FROM json_each(?2) WHERE true
                     ON CONFLICT (rekey_id, id) DO UPDATE SET version = excluded.version, data = excluded.data,
                            size = excluded.size, digest = excluded.digest`,
                )
                .bind(
                    rekeyId,
                    JSON.stringify(items.map((item) => [item.id, item.version, item.data, item.size, item.digest])),
                ),
            this.db.assertExists(
                `SELECT 1 WHERE (SELECT COUNT(*) FROM otp_rekey_items WHERE rekey_id = ?1)
                                <= MAX(?2, (SELECT COUNT(*) FROM otp_items))`,
                rekeyId,
                maxItems,
            ),
        ];
    }

    /** 暂存的全部条目的 id、版本和摘要（不读密文）。提交时用它算签名的内容。 */
    rekeyEntries(rekeyId: string): Promise<OtpRekeyEntry[]> {
        return this.db.all<OtpRekeyEntry>(
            `SELECT id, version, digest FROM otp_rekey_items WHERE rekey_id = ?1`,
            rekeyId,
        );
    }

    /**
     * 提交：断言暂存的条目和现在的一一对应、版本号各加 1，公钥还是签名时核对的那一把，然后一次换上。
     * 条目和公钥在同一个序号里换掉；其它会话的解锁态和没取走的中转由调用方加在后面。
     *
     * 读暂存的摘要和这一批之间，同一个会话还能再传（覆盖暂存）。不另外防：能传的会话本来就能直接推送任意的密文，
     * 换上去的东西 App 解不开、只是坏数据，和直接推送一样；签名防的是「截到签名的人拿它换上别的条目」。
     */
    commitRekeyStatements(input: {
        rekeyId: string;
        sessionId: string;
        oldRootPublicKey: string;
        rootPublicKey: string;
        recoveryPublicKey: string;
        recoverySlot: string;
        recoverySlotSignature: string;
        now: number;
    }): D1PreparedStatement[] {
        const { rekeyId, now } = input;
        return [
            this.db.assertExists(
                `SELECT 1 FROM otp_rekeys WHERE id = ?1 AND session_id = ?2 AND expires_at > ?3`,
                rekeyId,
                input.sessionId,
                now,
            ),
            this.db.assertExists(`SELECT 1 FROM otp WHERE root_public_key = ?1`, input.oldRootPublicKey),
            this.db.assertNotExists(
                `SELECT 1 FROM otp_items o WHERE NOT EXISTS (
                     SELECT 1 FROM otp_rekey_items r WHERE r.rekey_id = ?1 AND r.id = o.id AND r.version = o.version + 1)`,
                rekeyId,
            ),
            this.db.assertNotExists(
                `SELECT 1 FROM otp_rekey_items r WHERE r.rekey_id = ?1
                 AND NOT EXISTS (SELECT 1 FROM otp_items o WHERE o.id = r.id)`,
                rekeyId,
            ),
            this.db.prepare(`UPDATE sync_meta SET seq = seq + 1 WHERE scope = 'otp'`),
            this.db
                .prepare(
                    `UPDATE otp_items
                     SET data = (SELECT r.data FROM otp_rekey_items r WHERE r.rekey_id = ?1 AND r.id = otp_items.id),
                         size = (SELECT r.size FROM otp_rekey_items r WHERE r.rekey_id = ?1 AND r.id = otp_items.id),
                         version = version + 1, change_seq = ${OTP_SEQ}, mutation_id = NULL, updated_at = ?2`,
                )
                .bind(rekeyId, now),
            this.db
                .prepare(
                    `UPDATE otp SET root_public_key = ?1, recovery_public_key = ?2, recovery_slot = ?3,
                                    recovery_slot_signature = ?4, rekeyed_at = ?5
                     WHERE id = 1`,
                )
                .bind(
                    input.rootPublicKey,
                    input.recoveryPublicKey,
                    input.recoverySlot,
                    input.recoverySlotSignature,
                    now,
                ),
            ...this.dropRekeyStatements(rekeyId),
            this.db.prepare(`DELETE FROM otp_transfers`),
        ];
    }

    /** 这一份暂存对不上现在的条目：缺了几条、版本号不对的几条、多出来几条（409 的 details）。 */
    async rekeyMismatch(rekeyId: string): Promise<{ missing: number; stale: number; extra: number }> {
        const row = await this.db.first<{ missing: number; stale: number; extra: number }>(
            `SELECT
                 (SELECT COUNT(*) FROM otp_items o WHERE NOT EXISTS
                     (SELECT 1 FROM otp_rekey_items r WHERE r.rekey_id = ?1 AND r.id = o.id)) AS missing,
                 (SELECT COUNT(*) FROM otp_items o JOIN otp_rekey_items r ON r.rekey_id = ?1 AND r.id = o.id
                     WHERE r.version <> o.version + 1) AS stale,
                 (SELECT COUNT(*) FROM otp_rekey_items r WHERE r.rekey_id = ?1 AND NOT EXISTS
                     (SELECT 1 FROM otp_items o WHERE o.id = r.id)) AS extra`,
            rekeyId,
        );
        return row ?? { missing: 0, stale: 0, extra: 0 };
    }

    dropRekeyStatements(rekeyId: string): D1PreparedStatement[] {
        return [
            this.db.prepare(`DELETE FROM otp_rekey_items WHERE rekey_id = ?1`).bind(rekeyId),
            this.db.prepare(`DELETE FROM otp_rekeys WHERE id = ?1`).bind(rekeyId),
        ];
    }

    // ---------------------------------------------------------------- 换手机的中转

    findTransfer(id: string): Promise<OtpTransferRow | null> {
        return this.db.first<OtpTransferRow>(
            `SELECT id, session_id, content, created_at, expires_at FROM otp_transfers WHERE id = ?1`,
            id,
        );
    }

    /** 发起一条中转：先删掉这个会话之前的和已经过期的，再兜一层总数的底。 */
    createTransferStatements(
        id: string,
        sessionId: string,
        now: number,
        expiresAt: number,
        max: number,
    ): D1PreparedStatement[] {
        return [
            this.db.prepare(`DELETE FROM otp_transfers WHERE session_id = ?1 OR expires_at <= ?2`).bind(sessionId, now),
            this.db.assertExists(`SELECT 1 WHERE (SELECT COUNT(*) FROM otp_transfers) < ?1`, max),
            this.db
                .prepare(`INSERT INTO otp_transfers (id, session_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)`)
                .bind(id, sessionId, now, expiresAt),
        ];
    }

    /** 旧手机放入中转内容：只能放一次，过期的不能放。 */
    fillTransferStatements(id: string, content: string, now: number): D1PreparedStatement[] {
        return [
            this.db.assertExists(
                `SELECT 1 FROM otp_transfers WHERE id = ?1 AND content IS NULL AND expires_at > ?2`,
                id,
                now,
            ),
            this.db.prepare(`UPDATE otp_transfers SET content = ?2 WHERE id = ?1`).bind(id, content),
        ];
    }

    /** 新手机取走：删掉这一条，返回删掉之前的内容。还没放入的不删。 */
    async takeTransfer(id: string, sessionId: string, now: number): Promise<string | null> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `DELETE FROM otp_transfers
                     WHERE id = ?1 AND session_id = ?2 AND content IS NOT NULL AND expires_at > ?3
                     RETURNING content`,
                )
                .bind(id, sessionId, now),
        ]);
        return (result?.results[0] as { content?: string } | undefined)?.content ?? null;
    }

    deleteTransferStatement(id: string, sessionId: string): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM otp_transfers WHERE id = ?1 AND session_id = ?2`).bind(id, sessionId);
    }

    // ---------------------------------------------------------------- 从备份恢复（backup.service.ts 的 restoreOtp）

    /** 开始恢复：没有启用时，表里不该有东西，有的是上一次没做完的恢复留下的，清掉。 */
    async clearForRestore(): Promise<void> {
        await this.db.batch([this.db.assertNotExists(`SELECT 1 FROM otp`), ...this.contentWipeStatements()]);
    }

    /**
     * 写回一批条目，序号先记 0。验证码器那一行最后才写，在那之前谁都读不到它们（拉取要先解锁，解锁要那一行）。
     * 同一段再来一次时覆盖。
     *
     * 写回途中条目的 mutation_id 记着来自哪份备份（restoreMark），表里已有别的备份写进来的就不写：
     * 几次请求绑在同一份备份上，拼不出「这份的密钥 + 那份的条目」。最后一步清掉。
     */
    async restoreItems(
        backupId: string,
        items: { id: string; version: number; data: string; size: number }[],
        now: number,
    ) {
        const mark = restoreMark(backupId);
        await this.db.batch([
            this.db.assertNotExists(`SELECT 1 FROM otp`),
            this.db.assertNotExists(`SELECT 1 FROM otp_items WHERE mutation_id IS NOT ?1`, mark),
            this.db
                .prepare(
                    `INSERT INTO otp_items (id, version, data, size, change_seq, mutation_id, created_at, updated_at)
                     SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
                            json_extract(value, '$[3]'), 0, ?2, ?3, ?3
                     FROM json_each(?1) WHERE true
                     ON CONFLICT (id) DO UPDATE SET version = excluded.version, data = excluded.data, size = excluded.size`,
                )
                .bind(JSON.stringify(items.map((item) => [item.id, item.version, item.data, item.size])), mark, now),
        ]);
    }

    /**
     * 恢复的最后一步：条目都来自这份备份、条数对得上，写回验证码器那一行；全部条目记上同一个新序号，
     * 旧游标一律失效（从 0 重新拉）。
     */
    async finishRestore(backupId: string, otp: NewOtp & { rekeyedAt: number | null }, items: number): Promise<void> {
        await this.db.batch([
            this.db.assertNotExists(`SELECT 1 FROM otp`),
            this.db.assertNotExists(`SELECT 1 FROM otp_items WHERE mutation_id IS NOT ?1`, restoreMark(backupId)),
            this.db.assertExists(`SELECT 1 WHERE (SELECT COUNT(*) FROM otp_items) = ?1`, items),
            this.db
                .prepare(
                    `INSERT INTO otp (id, otp_id, sign_alg, root_public_key, recovery_public_key, recovery_slot,
                                      recovery_slot_signature, created_at, rekeyed_at)
                     VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
                )
                .bind(
                    otp.otpId,
                    otp.signAlg,
                    otp.rootPublicKey,
                    otp.recoveryPublicKey,
                    otp.recoverySlot,
                    otp.recoverySlotSignature,
                    otp.now,
                    otp.rekeyedAt,
                ),
            this.db.prepare(`UPDATE sync_meta SET seq = seq + 1 WHERE scope = 'otp'`),
            this.db.prepare(`UPDATE otp_items SET change_seq = ${OTP_SEQ}, mutation_id = NULL`),
            this.db.prepare(`UPDATE sync_meta SET min_valid_seq = seq WHERE scope = 'otp'`),
            this.db.prepare(`DELETE FROM tombstones WHERE scope = 'otp'`),
            this.db.prepare(`DELETE FROM applied_mutations WHERE scope = 'otp'`),
        ]);
    }

    // ---------------------------------------------------------------- 清理

    /** 过期的中转和换密钥的暂存（定时任务）。返回删掉的行数。 */
    async removeExpired(now: number): Promise<number> {
        const results = await this.db.batch([
            this.db.prepare(`DELETE FROM otp_transfers WHERE expires_at <= ?1`).bind(now),
            this.db
                .prepare(
                    `DELETE FROM otp_rekey_items WHERE rekey_id IN (SELECT id FROM otp_rekeys WHERE expires_at <= ?1)`,
                )
                .bind(now),
            this.db.prepare(`DELETE FROM otp_rekeys WHERE expires_at <= ?1`).bind(now),
        ]);
        return results.reduce((sum, result) => sum + (result.meta.changes ?? 0), 0);
    }
}
