// 测试用的假服务端：内存里的一份私密流和一道门。
//
// 它和真的服务端一样只见得到密文，行为照着 apps/server 的实现写（变更的结果状态、乐观并发、幂等、
// 墓碑、分批的物理删除、放错地方的明文被拒绝）。每个请求都记下来，测试据此检查发出去的内容里有没有明文。
import type { Mutation, MutationResult, SyncChanges, SyncHead } from '@securenote/api-contract';
import { ApiError, CLIENT_ERROR } from '../../app/features/shell/core/api';
import type {
    PasskeyUnlockOptions,
    SyncContents,
    VaultApi,
    VaultAttachment,
    VaultCreateRequest,
    VaultFolder,
    VaultKeyExport,
    VaultNote,
    VaultPasskeySlotRequest,
    VaultPasswordRequest,
    VaultRecoveryRequest,
    VaultResetProgress,
    VaultStatus,
    VaultStreamApi,
    VaultUnlock,
    VaultUnlockRequest,
} from '../../app/features/vault/core/vault.api';

type FolderRow = VaultFolder & { mutation_id: string };
type NoteRow = VaultNote & { content_enc: string; mutation_id: string };

const PLAIN_FIELDS = ['name', 'title', 'doc', 'markdown', 'excerpt'] as const;

/** 交给客户端的行：去掉服务端自己用的那几列。 */
function stripFolder(row: FolderRow): VaultFolder {
    const folder: Partial<FolderRow> = { ...row };
    delete folder.mutation_id;
    return folder as VaultFolder;
}

function stripNote(row: NoteRow): VaultNote {
    const note: Partial<NoteRow> = { ...row };
    delete note.mutation_id;
    delete note.content_enc;
    return note as VaultNote;
}

/** 私密流。 */
export class FakeVaultStream implements VaultStreamApi {
    seq = 0;
    epoch = 1;
    /** 服务端的解锁态没有了：探测时私密流的序号是 null，其它请求返回 423 */
    locked = false;
    /** 一页最多多少行。测试翻页时调小 */
    pageSize = 500;
    /** 物理删除文件夹时一次请求最多删多少篇笔记。测试「没删完接着发」时调小 */
    purgeBatch = Number.POSITIVE_INFINITY;
    readonly folders = new Map<string, FolderRow>();
    readonly notes = new Map<string, NoteRow>();
    /** 私密附件的密文元数据。测试用 putAttachment 往里放，就像上传完成了一个 */
    readonly attachments = new Map<string, VaultAttachment>();
    readonly tombstones: { type: 'folder' | 'note' | 'attachment'; id: string; seq: number }[] = [];
    /** 收到的每一个请求 */
    readonly requests: { op: string; body: unknown }[] = [];
    /** 下一次推送照常处理，但响应在路上丢了：客户端收到网络错误 */
    loseNextPushResponse = false;
    private clock = 1_790_000_000_000;

    /** 发出去的全部内容，拼成一个字符串：在里面找不到明文，就说明没有泄露 */
    get wire(): string {
        return JSON.stringify(this.requests);
    }

    /** 某一类请求发了几次 */
    count(op: string): number {
        return this.requests.filter((request) => request.op === op).length;
    }

    private now(): number {
        return ++this.clock;
    }

    private gate(): void {
        if (this.locked) throw new ApiError('vault_locked', 423, '私密笔记本未解锁');
    }

    async head(): Promise<SyncHead> {
        this.requests.push({ op: 'head', body: null });
        return { epoch: this.epoch, normal: 0, vault: this.locked ? null : this.seq };
    }

    async changes(cursor: number): Promise<SyncChanges> {
        this.requests.push({ op: 'changes', body: { cursor } });
        this.gate();
        const rows = [
            ...[...this.folders.values()].map((row) => ({ seq: row.change_seq, folder: row })),
            ...[...this.notes.values()].map((row) => ({ seq: row.change_seq, note: row })),
            ...[...this.attachments.values()].map((row) => ({ seq: row.change_seq, attachment: row })),
            ...this.tombstones.map((row) => ({ seq: row.seq, gone: row })),
        ]
            .filter((row) => row.seq > cursor)
            .sort((a, b) => a.seq - b.seq);
        const page = rows.slice(0, this.pageSize);
        const hasMore = rows.length > page.length;
        return {
            epoch: this.epoch,
            seq: this.seq,
            folders: [],
            notes: [],
            attachments: [],
            vault_folders: page.flatMap((row) => ('folder' in row && row.folder ? [stripFolder(row.folder)] : [])),
            vault_notes: page.flatMap((row) => ('note' in row && row.note ? [stripNote(row.note)] : [])),
            vault_attachments: page.flatMap((row) => ('attachment' in row && row.attachment ? [row.attachment] : [])),
            deleted: page.flatMap((row) =>
                'gone' in row && row.gone ? [{ type: row.gone.type, id: row.gone.id }] : [],
            ),
            next_cursor: hasMore ? page.at(-1)!.seq : this.seq,
            has_more: hasMore,
        };
    }

    /** 一个私密附件上传完成了：出现在私密流里。 */
    putAttachment(
        fields: Pick<VaultAttachment, 'id' | 'meta_enc' | 'wrapped_dek' | 'nonce_prefix'> & Partial<VaultAttachment>,
    ): VaultAttachment {
        const row: VaultAttachment = {
            status: 'committed',
            size: 0,
            sha256: null,
            has_thumb: false,
            created_at: this.now(),
            ...fields,
            change_seq: ++this.seq,
        };
        this.attachments.set(row.id, row);
        return row;
    }

    /** 一个私密附件被回收了：墓碑进私密流。 */
    dropAttachment(id: string): void {
        if (this.attachments.delete(id)) this.tombstones.push({ type: 'attachment', id, seq: ++this.seq });
    }

    async contents(ids: string[]): Promise<SyncContents> {
        this.requests.push({ op: 'contents', body: { ids } });
        this.gate();
        const found = ids.flatMap((id) => this.notes.get(id) ?? []);
        return {
            contents: [],
            vault_contents: found.map((row) => ({
                id: row.id,
                format: row.format,
                schema_version: row.schema_version,
                content_version: row.content_version,
                content_enc: row.content_enc,
            })),
            remaining_ids: [],
            missing_ids: ids.filter((id) => !this.notes.has(id)),
        };
    }

    async push(mutation: Mutation): Promise<MutationResult> {
        this.requests.push({ op: 'push', body: mutation });
        this.gate();
        const result = { ...this.apply(mutation), mutation_id: mutation.mutation_id };
        if (this.loseNextPushResponse) {
            this.loseNextPushResponse = false;
            throw new ApiError(CLIENT_ERROR.network, 0, 'response lost');
        }
        return result;
    }

    // ---------------------------------------------------------------- 变更

    private result(patch: Partial<MutationResult> = {}): Omit<MutationResult, 'mutation_id'> {
        return { status: 'ok', change_seq: null, content_version: null, has_more: false, ...patch };
    }

    private rejected(code: 'invalid_request' | 'too_large', details?: Record<string, unknown>) {
        return this.result({
            status: 'rejected',
            error: { code, message: 'rejected', ...(details ? { details } : {}) },
        });
    }

    private folderResult(row: FolderRow, status: MutationResult['status'] = 'ok') {
        return this.result({ status, change_seq: row.change_seq, vault_folder: stripFolder(row) });
    }

    private noteResult(row: NoteRow, status: MutationResult['status'] = 'ok') {
        return this.result({
            status,
            change_seq: row.change_seq,
            content_version: row.content_version,
            vault_note: stripNote(row),
        });
    }

    private folderUsable(id: string): boolean {
        for (let current = this.folders.get(id), depth = 0; depth < 64; depth++) {
            if (!current || current.deleted_at !== null) return false;
            if (current.parent_id === null) return true;
            current = this.folders.get(current.parent_id);
        }
        return false;
    }

    private apply(mutation: Mutation): Omit<MutationResult, 'mutation_id'> {
        // 私密流里没有明文：带了这些字段的变更被拒绝
        if (PLAIN_FIELDS.some((field) => mutation[field] !== undefined && mutation[field] !== null)) {
            return this.rejected('invalid_request', { reason: 'plaintext_in_vault' });
        }
        const { id } = mutation;
        switch (mutation.type) {
            case 'folder.put': {
                const existing = this.folders.get(id);
                if (!existing) {
                    if (this.tombstones.some((row) => row.id === id)) return this.result({ status: 'gone' });
                    if (!mutation.meta_enc || !mutation.wrapped_dek || !mutation.sort_key) {
                        return this.rejected('invalid_request');
                    }
                    let parent = mutation.parent_id ?? null;
                    const adjusted = parent !== null && !this.folderUsable(parent);
                    if (adjusted) parent = null;
                    const now = this.now();
                    const row: FolderRow = {
                        id,
                        parent_id: parent,
                        meta_enc: mutation.meta_enc,
                        wrapped_dek: mutation.wrapped_dek,
                        sort_key: mutation.sort_key,
                        // 导入、移动时客户端带着原来的时间
                        created_at: mutation.created_at ?? now,
                        updated_at: mutation.updated_at ?? now,
                        deleted_at: null,
                        change_seq: ++this.seq,
                        mutation_id: mutation.mutation_id,
                    };
                    this.folders.set(id, row);
                    return this.folderResult(row, adjusted ? 'adjusted' : 'ok');
                }
                const next: FolderRow = { ...existing, mutation_id: mutation.mutation_id };
                if (mutation.meta_enc !== undefined) next.meta_enc = mutation.meta_enc;
                if (mutation.wrapped_dek !== undefined) next.wrapped_dek = mutation.wrapped_dek;
                if (mutation.sort_key !== undefined) next.sort_key = mutation.sort_key;
                let adjusted = false;
                if (mutation.parent_id !== undefined) {
                    adjusted = mutation.parent_id !== null && !this.folderUsable(mutation.parent_id);
                    next.parent_id = adjusted ? null : mutation.parent_id;
                }
                next.change_seq = ++this.seq;
                this.folders.set(id, next);
                return this.folderResult(next, adjusted ? 'adjusted' : 'ok');
            }
            case 'folder.delete':
            case 'folder.restore': {
                const existing = this.folders.get(id);
                if (!existing) return this.result({ status: 'gone' });
                const next: FolderRow = {
                    ...existing,
                    deleted_at: mutation.type === 'folder.delete' ? this.now() : null,
                    change_seq: ++this.seq,
                    mutation_id: mutation.mutation_id,
                };
                this.folders.set(id, next);
                return this.folderResult(next);
            }
            case 'folder.purge': {
                if (!this.folders.has(id)) {
                    return this.result({ status: this.tombstones.some((row) => row.id === id) ? 'ok' : 'gone' });
                }
                const subtree = new Set([id]);
                for (let changed = true; changed;) {
                    changed = false;
                    for (const folder of this.folders.values()) {
                        if (folder.parent_id !== null && subtree.has(folder.parent_id) && !subtree.has(folder.id)) {
                            subtree.add(folder.id);
                            changed = true;
                        }
                    }
                }
                const inside = [...this.notes.values()].filter(
                    (note) => note.folder_id !== null && subtree.has(note.folder_id),
                );
                if (inside.length > 0) {
                    const seq = ++this.seq;
                    for (const note of inside.slice(0, this.purgeBatch)) {
                        this.notes.delete(note.id);
                        this.tombstones.push({ type: 'note', id: note.id, seq });
                    }
                    if (inside.length > this.purgeBatch) return this.result({ change_seq: seq, has_more: true });
                }
                const seq = ++this.seq;
                for (const folderId of subtree) {
                    this.folders.delete(folderId);
                    this.tombstones.push({ type: 'folder', id: folderId, seq });
                }
                return this.result({ change_seq: seq });
            }
            case 'note.create': {
                const existing = this.notes.get(id);
                if (existing) return this.noteResult(existing);
                if (this.tombstones.some((row) => row.id === id)) return this.result({ status: 'gone' });
                if (!mutation.meta_enc || !mutation.wrapped_dek || !mutation.content_enc || !mutation.format) {
                    return this.rejected('invalid_request');
                }
                let folderId = mutation.folder_id ?? null;
                const adjusted = folderId !== null && !this.folderUsable(folderId);
                if (adjusted) folderId = null;
                const now = this.now();
                const row: NoteRow = {
                    id,
                    folder_id: folderId,
                    meta_enc: mutation.meta_enc,
                    wrapped_dek: mutation.wrapped_dek,
                    format: mutation.format,
                    pinned: mutation.pinned ?? false,
                    schema_version: mutation.schema_version ?? 0,
                    content_version: 1,
                    content_size: mutation.content_enc.length,
                    created_at: mutation.created_at ?? now,
                    updated_at: mutation.updated_at ?? now,
                    deleted_at: null,
                    change_seq: ++this.seq,
                    content_enc: mutation.content_enc,
                    mutation_id: mutation.mutation_id,
                };
                this.notes.set(id, row);
                return this.noteResult(row, adjusted ? 'adjusted' : 'ok');
            }
            case 'note.put_meta': {
                const existing = this.notes.get(id);
                if (!existing) return this.result({ status: 'gone' });
                const next: NoteRow = { ...existing, mutation_id: mutation.mutation_id };
                if (mutation.meta_enc !== undefined) next.meta_enc = mutation.meta_enc;
                if (mutation.pinned !== undefined) next.pinned = mutation.pinned;
                if (mutation.updated_at !== undefined) next.updated_at = mutation.updated_at;
                let adjusted = false;
                if (mutation.folder_id !== undefined) {
                    adjusted = mutation.folder_id !== null && !this.folderUsable(mutation.folder_id);
                    next.folder_id = adjusted ? null : mutation.folder_id;
                }
                next.change_seq = ++this.seq;
                this.notes.set(id, next);
                return this.noteResult(next, adjusted ? 'adjusted' : 'ok');
            }
            case 'note.put_content': {
                const existing = this.notes.get(id);
                if (!existing) return this.result({ status: 'gone' });
                if (!mutation.content_enc || !mutation.format) return this.rejected('invalid_request');
                if (mutation.content_enc.length > 1_048_576) return this.rejected('too_large');
                if (existing.content_version !== mutation.base_content_version) {
                    // 同一个保存再来一次（上一次的响应丢了）：按成功处理
                    if (existing.mutation_id === mutation.mutation_id) return this.noteResult(existing);
                    return this.noteResult(existing, 'conflict');
                }
                const next: NoteRow = {
                    ...existing,
                    content_enc: mutation.content_enc,
                    meta_enc: mutation.meta_enc ?? existing.meta_enc,
                    format: mutation.format,
                    schema_version: mutation.schema_version ?? existing.schema_version,
                    content_version: existing.content_version + 1,
                    content_size: mutation.content_enc.length,
                    updated_at: mutation.updated_at ?? this.now(),
                    change_seq: ++this.seq,
                    mutation_id: mutation.mutation_id,
                };
                this.notes.set(id, next);
                // 保存正文成功时不带笔记，只有新的序号和版本号
                return this.result({ change_seq: next.change_seq, content_version: next.content_version });
            }
            case 'note.delete':
            case 'note.restore': {
                const existing = this.notes.get(id);
                if (!existing) return this.result({ status: 'gone' });
                const next: NoteRow = {
                    ...existing,
                    deleted_at: mutation.type === 'note.delete' ? this.now() : null,
                    change_seq: ++this.seq,
                    mutation_id: mutation.mutation_id,
                };
                let adjusted = false;
                if (mutation.type === 'note.restore' && next.folder_id !== null && !this.folderUsable(next.folder_id)) {
                    next.folder_id = null;
                    adjusted = true;
                }
                this.notes.set(id, next);
                return this.noteResult(next, adjusted ? 'adjusted' : 'ok');
            }
            case 'note.purge': {
                if (!this.notes.has(id)) {
                    return this.result({ status: this.tombstones.some((row) => row.id === id) ? 'ok' : 'gone' });
                }
                this.notes.delete(id);
                const seq = ++this.seq;
                this.tombstones.push({ type: 'note', id, seq });
                return this.result({ change_seq: seq });
            }
        }
    }
}

/** 门。服务端存的本来是认证值的 HMAC，这里直接存认证值：测试要看的是客户端发了什么。 */
export type FakeVaultRecord = VaultCreateRequest & { created_at: number; password_changed_at: number };

export class FakeVaultGate implements VaultApi {
    /**
     * @param shared 服务端存着的那一份。两个标签页（两个 FakeVaultGate）要看到同一个私密笔记本时，传同一个对象
     */
    constructor(readonly shared: { vault: FakeVaultRecord | null } = { vault: null }) {}

    get vault(): FakeVaultRecord | null {
        return this.shared.vault;
    }

    set vault(value: FakeVaultRecord | null) {
        this.shared.vault = value;
    }

    /** 这个会话在服务端是否处于解锁态 */
    unlocked = false;
    /** 最近是否再次验证过身份。创建要求它 */
    reauthed = true;
    /** 下一次解锁直接返回这个错误（模拟失败锁定） */
    unlockError: ApiError | null = null;
    readonly requests: { op: string; body: unknown }[] = [];
    private clock = 1_790_000_000_000;

    get wire(): string {
        return JSON.stringify(this.requests);
    }

    count(op: string): number {
        return this.requests.filter((request) => request.op === op).length;
    }

    private toStatus(): VaultStatus {
        if (!this.vault) {
            return {
                exists: false,
                unlocked: false,
                unlocked_until: null,
                passkey_unlock: false,
                device_unlock: false,
            };
        }
        return {
            exists: true,
            unlocked: this.unlocked,
            unlocked_until: this.unlocked ? this.clock + 900_000 : null,
            params: {
                vk_id: this.vault.vk_id,
                kdf_salt: this.vault.kdf_salt,
                kdf: this.vault.kdf,
                created_at: this.vault.created_at,
                password_changed_at: this.vault.password_changed_at,
            },
            passkey_unlock: this.passkeySlots.size > 0,
            device_unlock: false,
        };
    }

    async status(): Promise<VaultStatus> {
        this.requests.push({ op: 'status', body: null });
        return this.toStatus();
    }

    async create(body: VaultCreateRequest): Promise<VaultStatus> {
        this.requests.push({ op: 'create', body });
        if (!this.reauthed) throw new ApiError('reauth_required', 403, '需要再次验证身份');
        if (this.vault) throw new ApiError('conflict', 409, '私密笔记本已经创建过了');
        const now = ++this.clock;
        this.vault = { ...body, created_at: now, password_changed_at: now };
        this.unlocked = true;
        return this.toStatus();
    }

    async unlock(body: VaultUnlockRequest): Promise<VaultUnlock> {
        this.requests.push({ op: 'unlock', body });
        if (!this.vault) throw new ApiError('not_found', 404, '私密笔记本还没有创建');
        if (this.unlockError) throw this.unlockError;
        const expected = body.method === 'password' ? this.vault.password_auth : this.vault.recovery_auth;
        if (body.auth !== expected) throw new ApiError('invalid_credentials', 401, '不正确');
        this.unlocked = true;
        const slot = body.method === 'password' ? this.vault.password_slot : this.vault.recovery_slot;
        return {
            unlocked_until: this.clock + 900_000,
            vk_id: this.vault.vk_id,
            keyslot: { id: slot.id, kind: body.method, wrapped_vk: slot.wrapped_vk },
        };
    }

    async lock(): Promise<void> {
        this.requests.push({ op: 'lock', body: null });
        this.unlocked = false;
    }

    private requireCurrent(currentAuth: string, method: 'password' | 'recovery' = 'password'): FakeVaultRecord {
        if (!this.vault || !this.unlocked) throw new ApiError('vault_locked', 423, '私密笔记本未解锁');
        const expected = method === 'password' ? this.vault.password_auth : this.vault.recovery_auth;
        if (currentAuth !== expected) throw new ApiError('invalid_credentials', 401, '不正确');
        return this.vault;
    }

    async changePassword(body: VaultPasswordRequest): Promise<void> {
        this.requests.push({ op: 'password', body });
        const vault = this.requireCurrent(body.current_auth, body.current_method);
        this.vault = {
            ...vault,
            kdf_salt: body.kdf_salt,
            kdf: body.kdf,
            password_auth: body.password_auth,
            password_slot: body.password_slot,
            password_changed_at: ++this.clock,
        };
    }

    async regenerateRecovery(body: VaultRecoveryRequest): Promise<void> {
        this.requests.push({ op: 'recovery', body });
        const vault = this.requireCurrent(body.current_auth);
        this.vault = { ...vault, recovery_auth: body.recovery_auth, recovery_slot: body.recovery_slot };
    }

    // ---------------------------------------------------------------- 删除、重建

    /** 里面还有多少内容。测试自己设置；重建时每次请求清掉 resetBatch 条 */
    content = { notes: 0, folders: 0 };
    resetBatch = Number.POSITIVE_INFINITY;

    private drop(): void {
        this.vault = null;
        this.unlocked = false;
        this.passkeySlots.clear();
    }

    async remove(): Promise<void> {
        this.requests.push({ op: 'remove', body: null });
        if (!this.reauthed) throw new ApiError('reauth_required', 403, '需要再次验证身份');
        if (!this.vault) throw new ApiError('not_found', 404, '私密笔记本还没有创建');
        if (this.content.notes + this.content.folders > 0) {
            throw new ApiError('conflict', 409, '私密笔记本里还有内容，不能删除', {
                reason: 'vault_not_empty',
                ...this.content,
            });
        }
        this.drop();
    }

    async reset(): Promise<VaultResetProgress> {
        this.requests.push({ op: 'reset', body: null });
        if (!this.reauthed) throw new ApiError('reauth_required', 403, '需要再次验证身份');
        if (!this.vault) throw new ApiError('not_found', 404, '私密笔记本还没有创建');
        let budget = this.resetBatch;
        const notes = Math.min(this.content.notes, budget);
        budget -= notes;
        const folders = Math.min(this.content.folders, budget);
        this.content = { notes: this.content.notes - notes, folders: this.content.folders - folders };
        if (this.content.notes + this.content.folders > 0) return { done: false, ...this.content };
        this.drop();
        return { done: true, notes: 0, folders: 0 };
    }

    // ---------------------------------------------------------------- 导出用的密钥材料、Passkey

    /** 登记过的 Passkey：id → 凭据 id、是否确认过能给出 PRF 输出。测试自己往里放 */
    readonly passkeys = new Map<string, { credential_id: string; prf_capable: boolean }>();
    /** Passkey 的密钥槽，键是 Passkey 的 id */
    readonly passkeySlots = new Map<string, VaultPasskeySlotRequest>();

    async keyExport(): Promise<VaultKeyExport> {
        this.requests.push({ op: 'keyslots', body: null });
        if (!this.vault) throw new ApiError('not_found', 404, '私密笔记本还没有创建');
        if (!this.unlocked) throw new ApiError('vault_locked', 423, '私密笔记本未解锁');
        if (!this.reauthed) throw new ApiError('reauth_required', 403, '需要再次验证身份');
        return {
            params: this.toStatus().params!,
            // Passkey 的密钥槽不在其中
            keyslots: [
                { id: this.vault.password_slot.id, kind: 'password', wrapped_vk: this.vault.password_slot.wrapped_vk },
                { id: this.vault.recovery_slot.id, kind: 'recovery', wrapped_vk: this.vault.recovery_slot.wrapped_vk },
            ],
        };
    }

    async addPasskeySlot(body: VaultPasskeySlotRequest): Promise<void> {
        this.requests.push({ op: 'passkey-slot', body });
        if (!this.vault || !this.unlocked) throw new ApiError('vault_locked', 423, '私密笔记本未解锁');
        const passkey = this.passkeys.get(body.passkey_id);
        if (!passkey || !passkey.prf_capable)
            throw new ApiError('conflict', 409, '这个 Passkey 不存在，或者不支持 PRF');
        this.passkeySlots.set(body.passkey_id, body);
    }

    async passkeyUnlockOptions(): Promise<PasskeyUnlockOptions> {
        this.requests.push({ op: 'passkey-options', body: null });
        const usable = [...this.passkeySlots.values()].flatMap((slot) => {
            const passkey = this.passkeys.get(slot.passkey_id);
            return passkey ? [{ credential_id: passkey.credential_id, prf_salt: slot.prf_salt }] : [];
        });
        if (usable.length === 0) throw new ApiError('not_found', 404, '没有可以用来解锁的 Passkey');
        return {
            options: {
                challenge: 'ZmFrZS1jaGFsbGVuZ2U',
                rpId: 'note.example',
                userVerification: 'required',
                allowCredentials: usable.map((item) => ({ type: 'public-key', id: item.credential_id })),
            },
            expires_at: this.clock + 120_000,
            prf_salts: usable,
        };
    }

    async unlockWithPasskey(response: Record<string, unknown> & { id: string }): Promise<VaultUnlock> {
        this.requests.push({ op: 'unlock-passkey', body: response });
        if (!this.vault) throw new ApiError('not_found', 404, '私密笔记本还没有创建');
        const found = [...this.passkeys.entries()].find(([, passkey]) => passkey.credential_id === response.id);
        if (!found) throw new ApiError('invalid_credentials', 401, '验证没有通过');
        const slot = this.passkeySlots.get(found[0]);
        if (!slot) throw new ApiError('not_found', 404, '这个 Passkey 没有私密笔记本的密钥槽');
        this.unlocked = true;
        return {
            unlocked_until: this.clock + 900_000,
            vk_id: this.vault.vk_id,
            keyslot: { id: slot.id, kind: 'passkey', wrapped_vk: slot.wrapped_vk },
        };
    }
}
