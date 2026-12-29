import type { Database } from '../infra/database';
import { CURRENT_SEQ, type SyncScope } from './sync.repository';

export interface AppliedMutationRow {
    scope: SyncScope;
    entity_type: AppliedEntityType;
    entity_id: string;
    status: 'ok' | 'adjusted';
    change_seq: number;
    content_version: number | null;
}

/** 记下来的变更是哪种数据的。验证码器的条目是 otp_item（M13） */
export type AppliedEntityType = 'folder' | 'note' | 'otp_item';

/** 写这张表的批次失败时，D1 报的错里带着它：同一个变更同时到了两次，另一次先写进去了 */
const DUPLICATE = 'applied_mutations.mutation_id';

/** 这次 batch 的失败是不是因为同一个变更已经被（同时到达的另一次）记下了。 */
export function isDuplicateMutation(err: unknown): boolean {
    return err instanceof Error && err.message.includes(DUPLICATE);
}

/**
 * 处理过的变更（D44，docs/09-sync-protocol.md 第 5.3 节）。
 * 按变更编号查只读 1 行；记下这一行和写入放在同一批里，要么都生效，要么都不生效。
 */
export class AppliedMutationRepository {
    constructor(private readonly db: Database) {}

    find(mutationId: string): Promise<AppliedMutationRow | null> {
        return this.db.first<AppliedMutationRow>(
            `SELECT scope, entity_type, entity_id, status, change_seq, content_version
             FROM applied_mutations WHERE mutation_id = ?1`,
            mutationId,
        );
    }

    /** 记下一个变更。放在同一批的 bumpStatement 之后：序号取这条流此刻的值，就是这次写入的序号。 */
    insertStatement(
        scope: SyncScope,
        mutationId: string,
        entity: { type: AppliedEntityType; id: string },
        status: 'ok' | 'adjusted',
        contentVersion: number | null,
        now: number,
    ): D1PreparedStatement {
        return this.db
            .prepare(
                `INSERT INTO applied_mutations
                 (mutation_id, scope, entity_type, entity_id, status, change_seq, content_version, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ${CURRENT_SEQ.replace('?', '?2')}, ?6, ?7)`,
            )
            .bind(mutationId, scope, entity.type, entity.id, status, contentVersion, now);
    }

    /**
     * 删掉早于 before 的，一次最多 limit 条，返回删了几条。
     * 没有按时间的索引（每次插入会多算 1 行写入），整张表扫一遍：每天只做一次，读的行数就是表里的行数。
     */
    async removeBefore(before: number, limit: number): Promise<number> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `DELETE FROM applied_mutations WHERE mutation_id IN
                     (SELECT mutation_id FROM applied_mutations WHERE created_at < ?1 LIMIT ?2)`,
                )
                .bind(before, limit),
        ]);
        return result?.meta.changes ?? 0;
    }
}
