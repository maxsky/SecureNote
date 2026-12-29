// 私密笔记本的门：校验值和密钥槽（docs/08-data-model.md 第 4 节）。
// 私密的文件夹、笔记、附件和普通区共用那几张表，不在这里。
import type { Database } from '../infra/database';

export interface VaultRow {
    vk_id: string;
    kdf_salt: string;
    /** JSON：算法与参数 */
    kdf_params: string;
    password_verifier: string;
    recovery_verifier: string;
    created_at: number;
    password_changed_at: number;
}

export interface KeyslotRow {
    id: string;
    kind: string;
    passkey_id: string | null;
    prf_salt: string | null;
    wrapped_vk: string;
    created_at: number;
}

/** 客户端提交的一个密钥槽。 */
export interface NewKeyslot {
    id: string;
    wrappedVk: string;
}

const VAULT_COLUMNS =
    'vk_id, kdf_salt, kdf_params, password_verifier, recovery_verifier, created_at, password_changed_at';
const SLOT_COLUMNS = 'id, kind, passkey_id, prf_salt, wrapped_vk, created_at';

export class VaultRepository {
    constructor(private readonly db: Database) {}

    find(): Promise<VaultRow | null> {
        return this.db.first<VaultRow>(`SELECT ${VAULT_COLUMNS} FROM vault WHERE id = 1`);
    }

    selectStatement(): D1PreparedStatement {
        return this.db.prepare(`SELECT ${VAULT_COLUMNS} FROM vault WHERE id = 1`);
    }

    /** 二级密码槽或恢复密钥槽。各恰好一行。 */
    findSlot(kind: 'password' | 'recovery'): Promise<KeyslotRow | null> {
        return this.db.first<KeyslotRow>(`SELECT ${SLOT_COLUMNS} FROM vault_keyslots WHERE kind = ?1`, kind);
    }

    /** 两个必备的密钥槽：二级密码的和恢复密钥的。加密导出时原样带走。 */
    listRequiredSlots(): Promise<KeyslotRow[]> {
        return this.db.all<KeyslotRow>(
            `SELECT ${SLOT_COLUMNS} FROM vault_keyslots WHERE kind IN ('password', 'recovery') ORDER BY kind`,
        );
    }

    findPasskeySlot(passkeyId: string): Promise<KeyslotRow | null> {
        return this.db.first<KeyslotRow>(
            `SELECT ${SLOT_COLUMNS} FROM vault_keyslots WHERE kind = 'passkey' AND passkey_id = ?1`,
            passkeyId,
        );
    }

    /** 全部 Passkey 槽。用 Passkey 解锁之前，客户端要先知道每个凭据对应的 PRF 输入。 */
    listPasskeySlots(): Promise<Pick<KeyslotRow, 'id' | 'passkey_id' | 'prf_salt'>[]> {
        return this.db.all(`SELECT id, passkey_id, prf_salt FROM vault_keyslots WHERE kind = 'passkey' ORDER BY id`);
    }

    /**
     * 创建私密笔记本：一行校验值、两个必备的密钥槽。
     * 第一条是断言：还没有创建过。两个请求同时创建时只有一个成功。
     */
    createStatements(
        row: VaultRow,
        passwordSlot: NewKeyslot,
        recoverySlot: NewKeyslot,
        now: number,
    ): D1PreparedStatement[] {
        return [
            this.db.assertNotExists(`SELECT 1 FROM vault WHERE id = 1`),
            this.db
                .prepare(
                    `INSERT INTO vault (id, vk_id, kdf_salt, kdf_params, password_verifier, recovery_verifier,
                                        created_at, password_changed_at)
                     VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
                )
                .bind(
                    row.vk_id,
                    row.kdf_salt,
                    row.kdf_params,
                    row.password_verifier,
                    row.recovery_verifier,
                    row.created_at,
                ),
            this.insertSlotStatement('password', passwordSlot, now),
            this.insertSlotStatement('recovery', recoverySlot, now),
        ];
    }

    /**
     * 换二级密码：新的盐、参数、校验值，重写二级密码槽。Vault Key 不变。
     * 第一条是断言：校验值还是验证时读到的那个（两个改密码的请求同时到达时，后一个整批回滚）。
     */
    changePasswordStatements(
        expectedVerifier: string,
        next: { salt: string; kdf: string; verifier: string },
        slot: NewKeyslot,
        now: number,
    ): D1PreparedStatement[] {
        return [
            this.db.assertExists(`SELECT 1 FROM vault WHERE id = 1 AND password_verifier = ?1`, expectedVerifier),
            this.db
                .prepare(
                    `UPDATE vault SET kdf_salt = ?1, kdf_params = ?2, password_verifier = ?3, password_changed_at = ?4
                     WHERE id = 1`,
                )
                .bind(next.salt, next.kdf, next.verifier, now),
            this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'password'`),
            this.insertSlotStatement('password', slot, now),
        ];
    }

    /** 重新生成恢复密钥：新的校验值，重写恢复密钥槽。旧的恢复密钥从此作废。 */
    changeRecoveryStatements(
        expectedPasswordVerifier: string,
        verifier: string,
        slot: NewKeyslot,
        now: number,
    ): D1PreparedStatement[] {
        return [
            this.db.assertExists(
                `SELECT 1 FROM vault WHERE id = 1 AND password_verifier = ?1`,
                expectedPasswordVerifier,
            ),
            this.db.prepare(`UPDATE vault SET recovery_verifier = ?1 WHERE id = 1`).bind(verifier),
            this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'recovery'`),
            this.insertSlotStatement('recovery', slot, now),
        ];
    }

    /**
     * 给一个 Passkey 建立密钥槽，已有的换掉。
     * 第一条是断言：这个 Passkey 存在，而且确认过能给出 PRF 输出。
     */
    putPasskeySlotStatements(passkeyId: string, prfSalt: string, slot: NewKeyslot, now: number): D1PreparedStatement[] {
        return [
            this.db.assertExists(`SELECT 1 FROM passkeys WHERE id = ?1 AND prf_capable = 1`, passkeyId),
            this.db.assertExists(`SELECT 1 FROM vault WHERE id = 1`),
            this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'passkey' AND passkey_id = ?1`).bind(passkeyId),
            this.db
                .prepare(
                    `INSERT INTO vault_keyslots (id, kind, passkey_id, prf_salt, wrapped_vk, created_at)
                     VALUES (?1, 'passkey', ?2, ?3, ?4, ?5)`,
                )
                .bind(slot.id, passkeyId, prfSalt, slot.wrappedVk, now),
        ];
    }

    /** 私密笔记本里还有多少东西：文件夹和笔记，回收站里的也算。 */
    async contentCounts(): Promise<{ notes: number; folders: number }> {
        const row = await this.db.first<{ notes: number; folders: number }>(
            `SELECT (SELECT COUNT(*) FROM notes WHERE scope = 'vault') AS notes,
                    (SELECT COUNT(*) FROM folders WHERE scope = 'vault') AS folders`,
        );
        return { notes: row?.notes ?? 0, folders: row?.folders ?? 0 };
    }

    /**
     * 删除私密笔记本：校验值和全部密钥槽，所有会话的解锁态和 App 的设备解锁凭据，解锁的失败计数。
     * 第一条是断言：里面已经没有任何文件夹和笔记（回收站里的也算）。还有内容时整批回滚。
     * 之后可以重新创建，那会是一把新的 Vault Key。
     */
    deleteStatements(): D1PreparedStatement[] {
        return [
            this.db.assertNotExists(
                `SELECT 1 FROM notes WHERE scope = 'vault' UNION ALL SELECT 1 FROM folders WHERE scope = 'vault'`,
            ),
            this.db.prepare(`DELETE FROM vault_keyslots`),
            this.db.prepare(`DELETE FROM vault WHERE id = 1`),
            // 设备解锁凭据也清掉：手机上和它放在一起的是旧的 Vault Key，留着只会解开一把用不上的钥匙
            this.db.prepare(
                `UPDATE sessions SET vault_unlocked_until = NULL, vault_unlock_started = NULL, device_unlock_verifier = NULL
                 WHERE vault_unlocked_until IS NOT NULL OR device_unlock_verifier IS NOT NULL`,
            ),
            this.db.prepare(`DELETE FROM auth_throttle WHERE bucket LIKE 'unlock:%'`),
        ];
    }

    /** 删除某个 Passkey 的密钥槽（不给 id 时是全部 Passkey 的）。和删除 Passkey 的语句放在同一批里。 */
    deletePasskeySlotsStatement(passkeyId?: string): D1PreparedStatement {
        return passkeyId === undefined
            ? this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'passkey'`)
            : this.db.prepare(`DELETE FROM vault_keyslots WHERE kind = 'passkey' AND passkey_id = ?1`).bind(passkeyId);
    }

    private insertSlotStatement(kind: 'password' | 'recovery', slot: NewKeyslot, now: number): D1PreparedStatement {
        return this.db
            .prepare(`INSERT INTO vault_keyslots (id, kind, wrapped_vk, created_at) VALUES (?1, ?2, ?3, ?4)`)
            .bind(slot.id, kind, slot.wrappedVk, now);
    }
}
