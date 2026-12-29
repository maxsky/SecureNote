// 重建私密笔记本：把里面的内容全部清空，再删掉私密笔记本本身（docs/07-auth.md 第 9.2 节）。
//
// 这是和「删除」不同的另一条路：删除只允许对空的私密笔记本做，内容要主人自己先删；
// 重建是给「二级密码和恢复密钥都丢了」准备的——里面的内容反正已经读不出来了，不解锁也删不了，只能整个清掉重来。
// 所以它不要求解锁态，只要求最近再次验证过身份；界面上要让主人明确确认。
//
// 内容可能很多，分批清：每批写墓碑（别的设备靠它得知这些条目没了），一次请求做若干批，
// 没做完时告诉客户端再来一次。最后一步才删校验值和密钥槽，所以中途断了可以接着做。
//
// 私密附件的文件和平时删除的附件一样，按待删除的清单回收（7 天，开着「附件随备份保留」时等到旧的备份轮换掉），
// 不立刻删：备份里带着当时的密钥槽，主人以后想起了当时的二级密码或恢复密钥，还能从备份把私密笔记连同图片恢复回来
//（docs/19-decisions.md 的 D42）。
import { ATTACHMENTS, SYNC } from '../config';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { type Database, isCasFailure } from '../infra/database';
import type { AttachmentRepository } from '../repositories/attachment.repository';
import type { FolderRepository } from '../repositories/folder.repository';
import type { NoteRepository } from '../repositories/note.repository';
import type { SessionRow } from '../repositories/session.repository';
import type { SyncRepository } from '../repositories/sync.repository';
import type { TombstoneRepository } from '../repositories/tombstone.repository';
import type { VaultRepository } from '../repositories/vault.repository';
import type { MutationService } from './mutation.service';

const SCOPE = 'vault' as const;

export interface VaultResetProgress {
    /** 已经全部清完，私密笔记本不存在了 */
    done: boolean;
    /** 还剩多少没清 */
    notes: number;
    folders: number;
}

export class VaultResetService {
    constructor(
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly vaults: VaultRepository,
        private readonly sync: SyncRepository,
        private readonly notes: NoteRepository,
        private readonly folders: FolderRepository,
        private readonly tombstones: TombstoneRepository,
        private readonly attachments: AttachmentRepository,
        private readonly mutations: MutationService,
    ) {}

    /**
     * 清一段。返回是否已经全部清完；没清完时客户端用同样的请求再来一次。
     */
    async step(session: SessionRow): Promise<VaultResetProgress> {
        if (!(await this.vaults.find())) throw new AppError(404, 'not_found', 'The vault has not been created');

        for (let batch = 0; batch < SYNC.purgeBatchesPerRequest; batch++) {
            // 先清笔记：它们放开对附件的引用，附件随后才能回收
            const noteIds = await this.notes.idsInScope(SCOPE, SYNC.purgeBatchSize);
            if (noteIds.length > 0) {
                await this.mutations.purgeNotes(SCOPE, noteIds);
                continue;
            }
            const folderIds = await this.folders.idsInScope(SCOPE, SYNC.purgeBatchSize);
            if (folderIds.length > 0) {
                await this.db.batch([
                    this.sync.bumpStatement(SCOPE),
                    this.tombstones.insertStatement(SCOPE, 'folder', folderIds, this.clock.now()),
                    this.folders.deleteStatement(SCOPE, folderIds),
                ]);
                continue;
            }
            // 附件：已经没有笔记引用它们了。记录删掉、写墓碑，文件记进待删除的清单，由定时任务按平时的规则删
            const now = this.clock.now();
            const stale = await this.attachments.unreferenced(SCOPE, now + 1, ATTACHMENTS.sweepBatch);
            if (stale.length > 0) {
                await this.db.batch([
                    this.sync.bumpStatement(SCOPE),
                    ...this.attachments.retireStatements(
                        SCOPE,
                        stale.map((row) => row.id),
                        now + 1,
                        now,
                    ),
                ]);
                continue;
            }

            // 都清空了：删掉私密笔记本本身
            try {
                await this.db.batch(this.vaults.deleteStatements());
            } catch (err) {
                // 清的过程中别的会话又写进了东西：再来一轮
                if (isCasFailure(err)) continue;
                throw err;
            }
            session.vault_unlocked_until = null;
            session.vault_unlock_started = null;
            session.device_unlock_verifier = null;
            return { done: true, notes: 0, folders: 0 };
        }
        return { done: false, ...(await this.vaults.contentCounts()) };
    }
}
