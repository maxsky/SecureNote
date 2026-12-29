import type { Database } from '../infra/database';

/**
 * 笔记的两条同步流：普通区和私密笔记本，序号互相独立（docs/09-sync-protocol.md 第 2 节）。
 * 文件夹、笔记、附件都只属于这两条之一。
 */
export type Scope = 'normal' | 'vault';

/**
 * 全部同步流：笔记的两条，加上验证码器的 otp（M13，docs/09-sync-protocol.md 第 12 节）。
 * 只有序号、墓碑、处理过的变更这几处是各条流共用的，它们收 SyncScope；笔记相关的代码只收 Scope，
 * 所以 otp 落不进「是私密笔记本，否则就是普通区」那样的二选一里。
 */
export type SyncScope = Scope | 'otp';

// 两份清单由类型推出来：类型里加了一条流而这里漏写，编译就不通过
const NOTE_SCOPE_SET = { normal: true, vault: true } as const satisfies Record<Scope, true>;
const SYNC_SCOPE_SET = { ...NOTE_SCOPE_SET, otp: true } as const satisfies Record<SyncScope, true>;

/** 笔记的流。按流遍历文件夹、笔记、附件时用它 */
export const NOTE_SCOPES = Object.keys(NOTE_SCOPE_SET) as Scope[];
/** 全部的流。按流遍历序号和墓碑时用它（比如回收墓碑、推进 min_valid_seq） */
export const SYNC_SCOPES = Object.keys(SYNC_SCOPE_SET) as SyncScope[];

/**
 * 「这条流当前的序号」，写在别的语句里用。占一个绑定参数：scope。
 * 一次写操作先用 bumpStatement 把序号加 1，同一批里后面的语句用它取到这个新值。
 */
export const CURRENT_SEQ = '(SELECT seq FROM sync_meta WHERE scope = ?)';

export interface SyncHead {
    epoch: number;
    normal: number;
    vault: number;
    otp: number;
    /** 低于这个值的游标必须全量重同步 */
    min_valid_normal: number;
    min_valid_vault: number;
    min_valid_otp: number;
}

export class SyncRepository {
    constructor(private readonly db: Database) {}

    /** 序号加 1，并返回新值。每次写操作的批次里都有它，一次写操作对应一个序号。 */
    bumpStatement(scope: SyncScope): D1PreparedStatement {
        return this.db.prepare(`UPDATE sync_meta SET seq = seq + 1 WHERE scope = ?1 RETURNING seq`).bind(scope);
    }

    /** 从 bumpStatement 的执行结果里取出新的序号。 */
    seqFrom(result: D1Result | undefined): number {
        const row = result?.results[0] as { seq?: number } | undefined;
        if (typeof row?.seq !== 'number')
            throw new Error('No sync sequence returned: the instance may not be claimed yet');
        return row.seq;
    }

    /** 读取各条流的状态的语句，可以和别的查询放进同一批，得到一致的快照。 */
    headStatement(): D1PreparedStatement {
        return this.db.prepare(
            `SELECT (SELECT sync_epoch FROM instance WHERE id = 1) AS epoch,
                    COALESCE((SELECT seq FROM sync_meta WHERE scope = 'normal'), 0) AS normal,
                    COALESCE((SELECT seq FROM sync_meta WHERE scope = 'vault'), 0) AS vault,
                    COALESCE((SELECT min_valid_seq FROM sync_meta WHERE scope = 'normal'), 0) AS min_valid_normal,
                    COALESCE((SELECT min_valid_seq FROM sync_meta WHERE scope = 'vault'), 0) AS min_valid_vault,
                    COALESCE((SELECT seq FROM sync_meta WHERE scope = 'otp'), 0) AS otp,
                    COALESCE((SELECT min_valid_seq FROM sync_meta WHERE scope = 'otp'), 0) AS min_valid_otp`,
        );
    }

    headFrom(result: D1Result | undefined): SyncHead {
        const row = result?.results[0] as Partial<SyncHead> | undefined;
        return {
            epoch: row?.epoch ?? 1,
            normal: row?.normal ?? 0,
            vault: row?.vault ?? 0,
            otp: row?.otp ?? 0,
            min_valid_normal: row?.min_valid_normal ?? 0,
            min_valid_vault: row?.min_valid_vault ?? 0,
            min_valid_otp: row?.min_valid_otp ?? 0,
        };
    }

    async head(): Promise<SyncHead> {
        const [result] = await this.db.batch([this.headStatement()]);
        return this.headFrom(result);
    }
}
