// 分享（docs/12-sharing.md）。
//
// 分两半：主人侧的创建、列表、撤销，和访客侧的读取。访客侧是实例上唯一对外人开放的入口，所以规矩最多：
// - 匿名请求不直接写数据库。访问次数和请求数先记在内存里，随用量统计一起落库（docs/03-quota-budget.md 第 4 节）。
// - 能在内存里拒绝的就不查数据库：全局预算、单个分享的每日上限都在查库之前判断。
// - 令牌和访问密码都只存哈希；通过校验后发一个签名的 cookie，图片和视频的请求靠它。
import { SHARES } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import { type Clock, utcDay } from '../infra/clock';
import { fromBase64Url, hmacSha256, randomBytes, sha256, timingSafeEqual, toBase64Url, utf8 } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import type { StoredObject } from '../infra/object-store';
import { INSTANCE_SECRET_MIN_LENGTH, isUsableSecret, ServerKeys } from '../infra/secrets';
import type { AttachmentRow } from '../repositories/attachment.repository';
import type { FolderRepository } from '../repositories/folder.repository';
import type { NoteRepository } from '../repositories/note.repository';
import type { ShareListRow, ShareRepository, ShareRow, SharedNoteRow } from '../repositories/share.repository';
import type { CachedInstance, Runtime } from '../runtime';
import { type Limits, resolveLimits } from '../settings';
import type { AttachmentService } from './attachment.service';
import type { InstanceService } from './instance.service';
import type { ShareBreakerService } from './share-breaker.service';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** 主人看到的一条分享。 */
export interface ShareView {
    id: string;
    noteId: string;
    noteTitle: string;
    hasPassword: boolean;
    expiresAt: number;
    maxViews: number | null;
    /** 近似的访问次数：已落库的加上这个实例里还没落库的 */
    viewCount: number;
    /** 今天的请求数，只是这个实例看到的那一部分 */
    requestsToday: number;
    /** 访问次数已经到了上限，正文不再提供 */
    exhausted: boolean;
    createdAt: number;
}

export interface CreateShareInput {
    expiresInHours: number;
    password?: string;
    maxViews?: number;
}

export interface CreatedShare {
    share: ShareView;
    /** 分享令牌。只在创建时返回这一次，服务端不保存原文 */
    token: string;
    /** 完整的分享链接 */
    url: string;
}

/** 分享访问 cookie 的值和有效期。 */
export interface AccessGrant {
    value: string;
    maxAgeSec: number;
}

export type ShareReadResult =
    /** 这条分享有访问密码，而访客还没有通过校验 */
    | { passwordRequired: true; expiresAt: number }
    | {
          passwordRequired: false;
          note: SharedNoteRow;
          expiresAt: number;
          /** 实例是否启用了附件。没启用时附件显示为占位 */
          attachments: boolean;
          /** 主人是否允许分享页提供视频和文件。不允许时只有图片能显示 */
          allowMedia: boolean;
          access: AccessGrant;
      };

const gone = (): AppError => new AppError(410, 'share_expired', 'This share is no longer valid');

export class ShareService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly runtime: Runtime,
        private readonly shares: ShareRepository,
        /** 落库访问次数用的那一份：走独立的数据库封装，读写行数单独记账 */
        private readonly counters: { db: Database; shares: ShareRepository },
        private readonly notes: NoteRepository,
        private readonly folders: FolderRepository,
        private readonly attachments: AttachmentService,
        private readonly instance: InstanceService,
        private readonly breaker: ShareBreakerService,
    ) {}

    // ---------------------------------------------------------------- 主人侧

    /** 给一篇普通笔记创建分享。令牌只在这里返回一次。 */
    async create(noteId: string, input: CreateShareInput): Promise<CreatedShare> {
        const { instance, limits } = await this.context();
        if (limits.daily_share_requests === 0) {
            throw new AppError(403, 'shares_disabled', 'Sharing is disabled (the daily share page budget is 0)');
        }
        if (input.expiresInHours > limits.share_max_ttl_hours) {
            throw new AppError(400, 'invalid_request', 'The expiry exceeds the maximum', {
                max_hours: limits.share_max_ttl_hours,
            });
        }

        // 只查普通区：私密笔记本里的笔记在这里就是「不存在」
        const note = await this.notes.find('normal', noteId);
        if (!note) throw new AppError(404, 'not_found', 'Note not found');
        const inTrash =
            note.deleted_at !== null ||
            (note.folder_id !== null && !isUsable(await this.folders.ancestry('normal', note.folder_id)));
        if (inTrash) throw new AppError(400, 'invalid_request', 'Notes in the trash cannot be shared');

        const now = this.clock.now();
        const tooMany = (): AppError =>
            new AppError(409, 'too_many_shares', 'The limit of active shares has been reached', {
                max: limits.max_active_shares,
            });
        if ((await this.shares.countActive(now)) >= limits.max_active_shares) throw tooMany();

        const keys = this.requireKeys();
        const id = toBase64Url(randomBytes(SHARES.idBytes));
        const token = randomBytes(SHARES.tokenBytes);
        const row: ShareRow = {
            id,
            note_id: noteId,
            token_hash: toBase64Url(await sha256(token)),
            password_verifier:
                input.password === undefined ? null : await this.passwordVerifier(keys, id, input.password),
            expires_at: now + input.expiresInHours * HOUR_MS,
            max_views: input.maxViews ?? null,
            view_count: 0,
            created_at: now,
        };
        try {
            await this.db.batch(this.shares.createStatements(row, now, limits.max_active_shares));
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            // 判断和写入之间现状变了：笔记被删了，或者别处同时创建了分享
            const current = await this.notes.find('normal', noteId);
            if (!current || current.deleted_at !== null) throw new AppError(404, 'not_found', 'Note not found');
            throw tooMany();
        }
        return {
            share: this.viewOf({ ...row, note_title: note.title }, now),
            token: toBase64Url(token),
            url: `${instance.canonical_origin}/s/${id}#${toBase64Url(token)}`,
        };
    }

    /** 还没到期的分享，快到期的在前。可以只看某一篇笔记的。 */
    async list(noteId: string | null): Promise<{ items: ShareView[]; active: number; maxActive: number }> {
        const { limits } = await this.context();
        const now = this.clock.now();
        const rows = await this.shares.list(now, noteId, SHARES.listMax);
        return {
            items: rows.map((row) => this.viewOf(row, now)),
            active: await this.shares.countActive(now),
            maxActive: limits.max_active_shares,
        };
    }

    /** 当前有效的分享数，用量面板用。 */
    activeCount(): Promise<number> {
        return this.shares.countActive(this.clock.now());
    }

    /** 撤销。立即生效：访客的下一个请求（包括图片和视频）就会被拒绝。重复撤销不报错。 */
    async revoke(id: string): Promise<void> {
        await this.shares.remove(id);
        this.runtime.shares.forget(id);
    }

    // ---------------------------------------------------------------- 访客侧

    /**
     * 每个访客请求最先经过这里：记一次分享请求，再看全局的预算。
     * 预算用完之后的请求在这里就被拒绝，不查数据库（实例信息和当日用量都有短时缓存）。
     * 「分享页每日请求预算」设为 0 时，所有请求都在这里被拒绝，等于停用分享。
     *
     * 请求数到达熔断的阈值时，在这里触发边缘的封禁（配置了的话）。那是一个后台操作，
     * 通过 defer 交给调用方，不拖慢这个请求。被预算拒绝的请求也照样计数、照样会触发它。
     */
    async admit(defer: (work: Promise<void>) => void): Promise<void> {
        const now = this.clock.now();
        this.runtime.usage.record(utcDay(now), { shareRequests: 1 });
        const instance = await this.instance.getCached();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        const status = await this.instance.budgetStatus();
        const tripping = this.breaker.tripIfDue(instance, status);
        if (tripping) defer(tripping);
        if (status.usage.share_requests > status.limits.daily_share_requests || status.requestsExhausted) {
            throw new AppError(503, 'budget_exhausted', "Today's share page budget is used up", {
                retry_after: Math.ceil((status.resetsAt - now) / 1000),
            });
        }
    }

    /**
     * 读取分享的内容。有访问密码而访客还没通过校验时，只告诉他需要密码。
     * 读到正文算一次访问。
     */
    async read(id: string, token: string | undefined, cookie: string | undefined): Promise<ShareReadResult> {
        const { limits } = await this.context();
        const row = await this.authorize(id, token, limits);
        if (row.password_verifier !== null && !(await this.hasAccess(id, cookie))) {
            return { passwordRequired: true, expiresAt: row.expires_at };
        }
        const note = await this.shares.findNote(row.note_id);
        if (!note) throw gone();
        this.runtime.shares.view(id);
        return {
            passwordRequired: false,
            note,
            expiresAt: row.expires_at,
            attachments: await this.attachments.enabled(),
            allowMedia: limits.share_allow_media,
            access: await this.grant(row),
        };
    }

    /**
     * 校验访问密码，通过后发分享访问 cookie。
     * 失败不记数：匿名请求不写数据库，暴力尝试只靠限流约束（每个分享每个 IP 每分钟 5 次）。
     */
    async verifyPassword(id: string, token: string | undefined, password: string): Promise<AccessGrant> {
        const { limits } = await this.context();
        const row = await this.authorize(id, token, limits);
        if (row.password_verifier !== null) {
            const given = await this.passwordVerifier(this.requireKeys(), id, password);
            if (!(await timingSafeEqual(utf8(given), utf8(row.password_verifier)))) {
                throw new AppError(401, 'invalid_credentials', 'Incorrect share password');
            }
        }
        return this.grant(row);
    }

    /**
     * 通过分享读附件。浏览器加载图片和视频时带不了令牌，凭的是分享访问 cookie。
     * 归属校验在查附件记录的那一条查询里：附件必须被这篇笔记引用着。
     */
    async openFile(
        id: string,
        attachmentId: string,
        variant: 'body' | 'thumb',
        cookie: string | undefined,
        headers: Headers,
    ): Promise<{ attachment: AttachmentRow; object: StoredObject }> {
        const { limits } = await this.context();
        const now = this.clock.now();
        const day = utcDay(now);
        this.assertUnderDailyCap(day, id, limits);
        if (!(await this.hasAccess(id, cookie))) {
            throw new AppError(401, 'unauthenticated', 'Open the share page first');
        }
        if (!(await this.attachments.enabled()))
            throw new AppError(404, 'attachments_disabled', 'Attachments are not enabled on this instance');
        const attachment = await this.shares.findAttachment(id, attachmentId, now);
        if (!attachment) throw new AppError(404, 'not_found', 'Attachment not found');
        this.runtime.shares.hit(day, id);
        // 缩略图本身是图片，不受这个开关限制
        if (variant === 'body' && attachment.kind !== 'image' && !limits.share_allow_media) {
            throw new AppError(
                403,
                'attachment_type_disabled',
                'The owner has not made videos and files available on shares',
            );
        }
        return this.attachments.openRow(attachment, variant, headers);
    }

    // ---------------------------------------------------------------- 计数与清理

    /**
     * 把内存里累计的访问次数写回数据库，一次最多若干个分享，其余的留到下一次。
     * 它消耗的读写行数单独记进当日用量：调用它的时候，当前请求的用量已经记过了。
     */
    async flushViews(): Promise<void> {
        const tracker = this.runtime.shares;
        if (!tracker.hasPendingViews()) return;
        const now = this.clock.now();
        const entries = tracker.takeViews(SHARES.viewFlushBatch);
        const { db, shares } = this.counters;
        const before = { read: db.meter.rowsRead, written: db.meter.rowsWritten };
        try {
            await db.batch(shares.addViewsStatements(entries, now + SHARES.exhaustedGraceMs));
        } catch (err) {
            tracker.putBackViews(entries);
            throw err;
        }
        this.runtime.usage.record(utcDay(now), {
            rowsRead: db.meter.rowsRead - before.read,
            rowsWritten: db.meter.rowsWritten - before.written,
        });
    }

    /** 定时任务调用：删除已经到期的分享。 */
    sweep(): Promise<number> {
        return this.shares.deleteExpired(this.clock.now(), SHARES.sweepBatch);
    }

    // ---------------------------------------------------------------- 内部

    private async context(): Promise<{ instance: CachedInstance; limits: Limits }> {
        const instance = await this.instance.getCached();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return { instance, limits: resolveLimits(instance.settings, this.env) };
    }

    /**
     * 访客拿着 id 和令牌来：找到这条分享，确认它可用。
     * 顺序是有意的：先在内存里看这个分享今天的请求数，超了就不查库；
     * 查到了才记数，不存在的 id 不占内存；令牌对了才看别的，不向没有令牌的人透露分享的状态。
     */
    private async authorize(id: string, token: string | undefined, limits: Limits): Promise<ShareRow> {
        const now = this.clock.now();
        const day = utcDay(now);
        this.assertUnderDailyCap(day, id, limits);
        const row = await this.shares.find(id);
        if (!row) throw gone();
        this.runtime.shares.hit(day, id);

        const bytes = token ? fromBase64Url(token) : null;
        const matches =
            bytes !== null &&
            bytes.length === SHARES.tokenBytes &&
            (await timingSafeEqual(utf8(toBase64Url(await sha256(bytes))), utf8(row.token_hash)));
        if (!matches) throw new AppError(404, 'not_found', 'Invalid share link');

        if (row.expires_at <= now) throw gone();
        // 访问次数到了上限：已落库的加上这个实例里还没落库的
        if (row.max_views !== null && row.view_count + this.runtime.shares.pendingViews(id) >= row.max_views) {
            throw gone();
        }
        return row;
    }

    private assertUnderDailyCap(day: string, id: string, limits: Limits): void {
        if (this.runtime.shares.requestsOf(day, id) >= limits.daily_requests_per_share) {
            const now = this.clock.now();
            throw new AppError(429, 'share_limit_reached', "This share has reached today's view limit", {
                retry_after: Math.ceil((Math.floor(now / DAY_MS) * DAY_MS + DAY_MS - now) / 1000),
            });
        }
    }

    /** 发一个分享访问 cookie：有效期一小时，且不超过分享本身的到期时间。 */
    private async grant(row: ShareRow): Promise<AccessGrant> {
        const now = this.clock.now();
        const until = Math.min(now + SHARES.accessTtlMs, row.expires_at);
        return {
            value: await this.signAccess(row.id, until),
            maxAgeSec: Math.max(1, Math.floor((until - now) / 1000)),
        };
    }

    /** cookie 的值：到期时间（36 进制）加上签名。无状态，不写数据库。 */
    private async signAccess(id: string, until: number): Promise<string> {
        const key = await this.requireKeys().signShare();
        const mac = await hmacSha256(key, utf8(`share-access\n${id}\n${until}`));
        return `${until.toString(36)}.${toBase64Url(mac)}`;
    }

    private async hasAccess(id: string, cookie: string | undefined): Promise<boolean> {
        if (!cookie) return false;
        const until = Number.parseInt(cookie.split('.')[0] ?? '', 36);
        if (!Number.isSafeInteger(until) || until <= this.clock.now()) return false;
        // 按同样的办法重新签一次再比较，写法不规范的值自然对不上
        return timingSafeEqual(utf8(cookie), utf8(await this.signAccess(id, until)));
    }

    /** 访问密码的校验值：HMAC(pepper-share, 分享 id ‖ 密码)。id 的长度固定，直接拼接没有歧义。 */
    private async passwordVerifier(keys: ServerKeys, id: string, password: string): Promise<string> {
        // 同一个密码在不同的输入法下可能有不同的编码形式，统一之后再算
        return toBase64Url(await hmacSha256(await keys.pepperShare(), utf8(id + password.normalize('NFKC'))));
    }

    private requireKeys(): ServerKeys {
        if (!isUsableSecret(this.env.INSTANCE_SECRET, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is missing or invalid');
        }
        return new ServerKeys(this.env.INSTANCE_SECRET);
    }

    private viewOf(row: ShareListRow, now: number): ShareView {
        const viewCount = row.view_count + this.runtime.shares.pendingViews(row.id);
        return {
            id: row.id,
            noteId: row.note_id,
            noteTitle: row.note_title ?? '',
            hasPassword: row.password_verifier !== null,
            expiresAt: row.expires_at,
            maxViews: row.max_views,
            viewCount,
            requestsToday: this.runtime.shares.requestsOf(utcDay(now), row.id),
            exhausted: row.max_views !== null && viewCount >= row.max_views,
            createdAt: row.created_at,
        };
    }
}

/** 文件夹可以放东西：它存在，而且它和它的祖先都不在回收站里。 */
const isUsable = (chain: { deleted_at: number | null }[]): boolean =>
    chain.length > 0 && chain.every((link) => link.deleted_at === null);
