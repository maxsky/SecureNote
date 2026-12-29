// Passkey 的记录（docs/08-data-model.md 第 3 节）。
import type { Database } from '../infra/database';

export interface PasskeyRow {
    id: string;
    /** 认证器给出的凭据 id，Base64URL */
    credential_id: string;
    /** COSE 公钥，Base64URL */
    public_key: string;
    sign_count: number;
    /** JSON 数组 */
    transports: string | null;
    name: string;
    prf_capable: number;
    created_at: number;
    last_used_at: number | null;
}

/** 列表里的一行：多一项「有没有给它建过私密笔记本的密钥槽」。 */
export interface PasskeyListRow extends PasskeyRow {
    has_keyslot: number;
}

const COLUMNS = 'id, credential_id, public_key, sign_count, transports, name, prf_capable, created_at, last_used_at';

export class PasskeyRepository {
    constructor(private readonly db: Database) {}

    find(id: string): Promise<PasskeyRow | null> {
        return this.db.first<PasskeyRow>(`SELECT ${COLUMNS} FROM passkeys WHERE id = ?1`, id);
    }

    findByCredentialId(credentialId: string): Promise<PasskeyRow | null> {
        return this.db.first<PasskeyRow>(`SELECT ${COLUMNS} FROM passkeys WHERE credential_id = ?1`, credentialId);
    }

    list(): Promise<PasskeyListRow[]> {
        return this.db.all<PasskeyListRow>(
            `SELECT ${COLUMNS},
                    EXISTS (SELECT 1 FROM vault_keyslots s WHERE s.kind = 'passkey' AND s.passkey_id = passkeys.id) AS has_keyslot
             FROM passkeys ORDER BY created_at, id`,
        );
    }

    /** 可以用来解锁私密笔记本的 Passkey：有密钥槽的那些，连同各自的 PRF 输入。 */
    listUnlockable(): Promise<(PasskeyRow & { prf_salt: string })[]> {
        return this.db.all(
            `SELECT ${COLUMNS.split(', ')
                .map((column) => `p.${column}`)
                .join(', ')}, s.prf_salt
             FROM passkeys p JOIN vault_keyslots s ON s.kind = 'passkey' AND s.passkey_id = p.id
             WHERE s.prf_salt IS NOT NULL ORDER BY p.created_at, p.id`,
        );
    }

    /**
     * 登记一个新的 Passkey。第一条是断言：总数还没到上限。
     * 凭据 id 已经登记过时，插入会因为唯一约束失败。
     */
    insertStatements(row: PasskeyRow, max: number): D1PreparedStatement[] {
        return [
            this.db.assertExists(`SELECT 1 WHERE (SELECT COUNT(*) FROM passkeys) < ?1`, max),
            this.db
                .prepare(
                    `INSERT INTO passkeys (id, credential_id, public_key, sign_count, transports, name, prf_capable,
                                           created_at, last_used_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
                )
                .bind(
                    row.id,
                    row.credential_id,
                    row.public_key,
                    row.sign_count,
                    row.transports,
                    row.name,
                    row.prf_capable,
                    row.created_at,
                    row.last_used_at,
                ),
        ];
    }

    /** 改名，或者标记「确认过能给出 PRF 输出」。没有出现的项保持原样。返回是否有这一行。 */
    async update(id: string, patch: { name?: string; prfCapable?: boolean }): Promise<boolean> {
        const sets: string[] = [];
        const params: unknown[] = [];
        if (patch.name !== undefined) {
            sets.push('name = ?');
            params.push(patch.name);
        }
        if (patch.prfCapable !== undefined) {
            sets.push('prf_capable = ?');
            params.push(patch.prfCapable ? 1 : 0);
        }
        if (sets.length === 0) return (await this.find(id)) !== null;
        const [result] = await this.db.batch([
            this.db.prepare(`UPDATE passkeys SET ${sets.join(', ')} WHERE id = ?`).bind(...params, id),
        ]);
        return (result?.meta.changes ?? 0) > 0;
    }

    /** 用过一次：记下新的签名计数和时间。 */
    usedStatement(id: string, signCount: number, now: number): D1PreparedStatement {
        return this.db
            .prepare(`UPDATE passkeys SET sign_count = ?2, last_used_at = ?3 WHERE id = ?1`)
            .bind(id, signCount, now);
    }

    deleteStatement(id: string): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM passkeys WHERE id = ?1`).bind(id);
    }
}
