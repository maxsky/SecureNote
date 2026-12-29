import { type Database, jsonList } from '../infra/database';
import { CURRENT_SEQ, type Scope, type SyncScope } from './sync.repository';

/** 验证码器的条目是 otp_item（M13），只出现在 otp 流里 */
export type EntityType = 'folder' | 'note' | 'attachment' | 'otp_item';

export interface TombstoneRow {
    entity_type: string;
    id: string;
    change_seq: number;
}

/**
 * 墓碑：物理删除的记录，只有 id 和序号（docs/08-data-model.md 第 9 节）。
 * 别的设备靠它得知「这个条目没有了」。
 */
export class TombstoneRepository {
    constructor(private readonly db: Database) {}

    find(type: EntityType, id: string): Promise<TombstoneRow | null> {
        return this.db.first<TombstoneRow>(
            `SELECT entity_type, id, change_seq FROM tombstones WHERE entity_type = ?1 AND id = ?2`,
            type,
            id,
        );
    }

    /** 增量拉取：序号大于游标的墓碑，按序号升序。 */
    listSinceStatement(scope: Scope, cursor: number, limit: number): D1PreparedStatement {
        return this.db
            .prepare(
                `SELECT entity_type, id, change_seq FROM tombstones
                 WHERE scope = ?1 AND change_seq > ?2 ORDER BY change_seq, id LIMIT ?3`,
            )
            .bind(scope, cursor, limit);
    }

    /** 这个 id 没有被物理删除过。用过的 id 不能复活，否则别的设备会把新建当成旧条目。 */
    assertAbsentStatement(type: EntityType, id: string): D1PreparedStatement {
        return this.db.assertNotExists(`SELECT 1 FROM tombstones WHERE entity_type = ?1 AND id = ?2`, type, id);
    }

    /** 给一批条目写墓碑，序号取这条流当前的值。它不读被删的表，放在删除语句之前或之后都可以。 */
    insertStatement(scope: SyncScope, type: EntityType, ids: string[], now: number): D1PreparedStatement {
        // 「INSERT … SELECT … ON CONFLICT」里的 SELECT 必须带 WHERE，否则 SQLite 会把 ON 当成连接条件
        return this.db
            .prepare(
                `INSERT INTO tombstones (scope, entity_type, id, change_seq, created_at)
                 SELECT ?, ?, value, ${CURRENT_SEQ}, ? FROM json_each(?) WHERE true
                 ON CONFLICT (entity_type, id) DO UPDATE
                 SET scope = excluded.scope, change_seq = excluded.change_seq, created_at = excluded.created_at`,
            )
            .bind(scope, type, scope, now, jsonList(ids));
    }
}
