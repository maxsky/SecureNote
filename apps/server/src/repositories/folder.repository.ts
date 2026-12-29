import { type Database, IN_JSON_LIST, jsonList } from '../infra/database';
import { CURRENT_SEQ, type Scope } from './sync.repository';

/**
 * 文件夹。字段含义见 docs/08-data-model.md 第 5 节。
 * 普通区的有 name；私密笔记本里的没有 name，名称加密在 meta_enc 里，wrapped_dek 是加密它用的密钥（本身也被加密过）。
 */
export interface FolderRow {
    id: string;
    parent_id: string | null;
    name: string | null;
    meta_enc: string | null;
    wrapped_dek: string | null;
    sort_key: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    change_seq: number;
    mutation_id: string | null;
}

/** 一个文件夹在往上走的链条里的一环。 */
export interface FolderLink {
    id: string;
    parent_id: string | null;
    deleted_at: number | null;
}

/** 可以单独修改的字段。没有出现的字段保持原样，这样两台设备各改一个字段时互不覆盖。 */
export interface FolderPatch {
    parent_id?: string | null;
    name?: string;
    meta_enc?: string;
    wrapped_dek?: string;
    sort_key?: string;
    updated_at?: number;
    deleted_at?: number | null;
}

const COLUMNS =
    'id, parent_id, name, meta_enc, wrapped_dek, sort_key, created_at, updated_at, deleted_at, change_seq, mutation_id';

/** 递归往上或往下走的层数上限。正常数据最多 16 层，这个上限只是为了在数据异常时不至于无限递归 */
const WALK_LIMIT = 64;

/** 从一个文件夹往上直到根。占两个绑定参数：id、scope */
const ANCESTRY = `
    WITH RECURSIVE up(id, parent_id, deleted_at, depth) AS (
        SELECT id, parent_id, deleted_at, 1 FROM folders WHERE id = ? AND scope = ?
        UNION ALL
        SELECT f.id, f.parent_id, f.deleted_at, up.depth + 1
        FROM folders f JOIN up ON f.id = up.parent_id
        WHERE up.depth < ${WALK_LIMIT}
    )`;

/** 一个文件夹和它下面所有的文件夹。占两个绑定参数：id、scope */
export const SUBTREE = `
    WITH RECURSIVE down(id, depth) AS (
        SELECT id, 1 FROM folders WHERE id = ? AND scope = ?
        UNION ALL
        SELECT f.id, down.depth + 1
        FROM folders f JOIN down ON f.parent_id = down.id
        WHERE down.depth < ${WALK_LIMIT}
    )`;

/**
 * 回收站里的文件夹，连同它们下面所有的文件夹。占一个绑定参数：scope。
 * 删除文件夹只改它自己那一行，所以「这个条目算不算已删除」要靠它推导：
 * 条目所在的文件夹在这个集合里，它就是已删除的。
 */
export const DEAD_FOLDERS = `
    WITH RECURSIVE dead(id) AS (
        SELECT id FROM folders WHERE scope = ? AND deleted_at IS NOT NULL
        UNION
        SELECT f.id FROM folders f JOIN dead ON f.parent_id = dead.id
    )`;

export class FolderRepository {
    constructor(private readonly db: Database) {}

    find(scope: Scope, id: string): Promise<FolderRow | null> {
        return this.db.first<FolderRow>(`SELECT ${COLUMNS} FROM folders WHERE id = ?1 AND scope = ?2`, id, scope);
    }

    /** 整棵树，包括回收站里的。文件夹的数量有限，一次取完。 */
    listAll(scope: Scope): Promise<FolderRow[]> {
        return this.db.all<FolderRow>(`SELECT ${COLUMNS} FROM folders WHERE scope = ?1 ORDER BY sort_key, id`, scope);
    }

    /** 直接被删除的文件夹（它的上级不在回收站里），最近删除的在前。回收站列表用。 */
    listTrashed(scope: Scope): Promise<FolderRow[]> {
        return this.db.all<FolderRow>(
            `${DEAD_FOLDERS}
             SELECT ${COLUMNS} FROM folders
             WHERE scope = ? AND deleted_at IS NOT NULL
               AND (parent_id IS NULL OR parent_id NOT IN (SELECT id FROM dead))
             ORDER BY deleted_at DESC, id`,
            scope,
            scope,
        );
    }

    /** 这个作用域里的若干个文件夹，不管在不在回收站里。重建私密笔记本时分批取。 */
    async idsInScope(scope: Scope, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `SELECT id FROM folders WHERE scope = ?1 ORDER BY id LIMIT ?2`,
            scope,
            limit,
        );
        return rows.map((row) => row.id);
    }

    /** 进回收站已经超过保留期的文件夹。 */
    async expiredIds(scope: Scope, before: number, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `SELECT id FROM folders WHERE scope = ?1 AND deleted_at IS NOT NULL AND deleted_at < ?2 ORDER BY deleted_at LIMIT ?3`,
            scope,
            before,
            limit,
        );
        return rows.map((row) => row.id);
    }

    /**
     * 从这个文件夹往上直到根的链条，自己排在第一个。文件夹不存在时是空数组。
     * 用它判断：是否存在、它或某个祖先是否在回收站里、有多深、另一个文件夹是不是它的祖先。
     */
    ancestry(scope: Scope, id: string): Promise<FolderLink[]> {
        return this.db.all<FolderLink>(
            `${ANCESTRY} SELECT id, parent_id, deleted_at FROM up ORDER BY depth`,
            id,
            scope,
        );
    }

    /** 以这个文件夹为根的子树有几层（只有它自己时是 1）。 */
    async subtreeHeight(scope: Scope, id: string): Promise<number> {
        const row = await this.db.first<{ height: number | null }>(
            `${SUBTREE} SELECT MAX(depth) AS height FROM down`,
            id,
            scope,
        );
        return row?.height ?? 0;
    }

    /** 这个文件夹下面的文件夹（不含它自己），最深的排在前面。物理删除时分批取。 */
    async descendantIds(scope: Scope, id: string, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `${SUBTREE} SELECT id FROM down WHERE id <> ? ORDER BY depth DESC, id LIMIT ?`,
            id,
            scope,
            id,
            limit,
        );
        return rows.map((row) => row.id);
    }

    /** 增量拉取：序号大于游标的行，按序号升序。 */
    listSinceStatement(scope: Scope, cursor: number, limit: number): D1PreparedStatement {
        return this.db
            .prepare(
                `SELECT ${COLUMNS} FROM folders WHERE scope = ?1 AND change_seq > ?2 ORDER BY change_seq, id LIMIT ?3`,
            )
            .bind(scope, cursor, limit);
    }

    // ---------------------------------------------------------------- 断言

    assertExistsStatement(scope: Scope, id: string): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 FROM folders WHERE id = ?1 AND scope = ?2`, id, scope);
    }

    /** 这个 id 还没有被任何文件夹占用。 */
    assertAbsentStatement(id: string): D1PreparedStatement {
        return this.db.assertNotExists(`SELECT 1 FROM folders WHERE id = ?1`, id);
    }

    /** 目标文件夹存在，而且它自己不在回收站里。 */
    assertUsableStatement(scope: Scope, id: string): D1PreparedStatement {
        return this.db.assertExists(
            `SELECT 1 FROM folders WHERE id = ?1 AND scope = ?2 AND deleted_at IS NULL`,
            id,
            scope,
        );
    }

    /** 把 id 移到 newParentId 下面不会成环：id 不是 newParentId 自己，也不是它的祖先。 */
    assertNoCycleStatement(scope: Scope, id: string, newParentId: string): D1PreparedStatement {
        return this.db.assertNotExists(`${ANCESTRY} SELECT 1 FROM up WHERE id = ?`, newParentId, scope, id);
    }

    // ---------------------------------------------------------------- 写入

    insertStatement(
        scope: Scope,
        row: Pick<
            FolderRow,
            'id' | 'parent_id' | 'name' | 'meta_enc' | 'wrapped_dek' | 'sort_key' | 'created_at' | 'updated_at'
        >,
        mutationId: string,
    ): D1PreparedStatement {
        return this.db
            .prepare(
                `INSERT INTO folders (id, scope, parent_id, name, meta_enc, wrapped_dek, sort_key, created_at, updated_at,
                                      change_seq, mutation_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${CURRENT_SEQ}, ?)`,
            )
            .bind(
                row.id,
                scope,
                row.parent_id,
                row.name,
                row.meta_enc,
                row.wrapped_dek,
                row.sort_key,
                row.created_at,
                row.updated_at,
                scope,
                mutationId,
            );
    }

    /** 只改 patch 里出现的字段，并写入新的序号。 */
    updateStatement(scope: Scope, id: string, patch: FolderPatch, mutationId: string): D1PreparedStatement {
        const sets: string[] = [];
        const params: unknown[] = [];
        for (const [column, value] of Object.entries(patch)) {
            if (value === undefined) continue;
            sets.push(`${column} = ?`);
            params.push(value);
        }
        sets.push(`change_seq = ${CURRENT_SEQ}`, 'mutation_id = ?');
        params.push(scope, mutationId, id, scope);
        return this.db.prepare(`UPDATE folders SET ${sets.join(', ')} WHERE id = ? AND scope = ?`).bind(...params);
    }

    /** 把还挂在这些文件夹下面、但不在这一批里的文件夹改放到根下。物理删除文件夹时用。 */
    detachFromParentsStatement(scope: Scope, folderIds: string[]): D1PreparedStatement {
        const list = jsonList(folderIds);
        return this.db
            .prepare(
                `UPDATE folders SET parent_id = NULL, change_seq = ${CURRENT_SEQ}
                 WHERE scope = ? AND parent_id IN ${IN_JSON_LIST} AND id NOT IN ${IN_JSON_LIST}`,
            )
            .bind(scope, scope, list, list);
    }

    /** 物理删除一批文件夹。 */
    deleteStatement(scope: Scope, ids: string[]): D1PreparedStatement {
        return this.db
            .prepare(`DELETE FROM folders WHERE scope = ? AND id IN ${IN_JSON_LIST}`)
            .bind(scope, jsonList(ids));
    }
}
