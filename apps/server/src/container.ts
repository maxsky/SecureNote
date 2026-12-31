import type { Env } from './env';
import { type Clock, systemClock } from './infra/clock';
import { Database } from './infra/database';
import { EdgeFirewall } from './infra/edge-firewall';
import { toBase64Url } from './infra/crypto';
import { EdgeImageCache, type ImageCache } from './infra/image-cache';
import { EdgeJsonCache, type JsonCache } from './infra/json-cache';
import { ReleaseUpstream } from './infra/release-upstream';
import { internalCallToken } from './infra/secrets';
import { AppliedMutationRepository } from './repositories/applied-mutation.repository';
import { AttachmentRepository } from './repositories/attachment.repository';
import { BackupRepository } from './repositories/backup.repository';
import { DeviceRepository } from './repositories/device.repository';
import { FolderRepository } from './repositories/folder.repository';
import { InstanceRepository } from './repositories/instance.repository';
import { NoteRepository } from './repositories/note.repository';
import { NotifyRepository } from './repositories/notify.repository';
import { OtpRepository } from './repositories/otp.repository';
import { PasskeyRepository } from './repositories/passkey.repository';
import { SessionRepository } from './repositories/session.repository';
import { ShareRepository } from './repositories/share.repository';
import { SyncRepository } from './repositories/sync.repository';
import { ThrottleRepository } from './repositories/throttle.repository';
import { TombstoneRepository } from './repositories/tombstone.repository';
import { UsageRepository } from './repositories/usage.repository';
import { VaultRepository } from './repositories/vault.repository';
import { BACKUP_STEP_PATH, INTERNAL_TOKEN_HEADER } from './routes/backups';
import { PUBLIC_PREFIX } from './routes/shares';
import type { Runtime, UsageStore } from './runtime';
import { AppUpdateService } from './services/app-update.service';
import { ExternalImageService } from './services/external-image.service';
import { AttachmentService } from './services/attachment.service';
import { AuthService } from './services/auth.service';
import { BackupService, type StepCaller } from './services/backup.service';
import { InstanceService } from './services/instance.service';
import { LibraryService } from './services/library.service';
import { MaintenanceService } from './services/maintenance.service';
import { MetaService } from './services/meta.service';
import { MutationService } from './services/mutation.service';
import { NotifyService } from './services/notify.service';
import { PasskeyService } from './services/passkey.service';
import { ShareService } from './services/share.service';
import { ShareBreakerService } from './services/share-breaker.service';
import { StorageService } from './services/storage.service';
import { SyncService } from './services/sync.service';
import { HumanCheckService } from './services/human-check.service';
import { OtpService } from './services/otp.service';
import { OtpIconService } from './services/otp-icon.service';
import { VaultService } from './services/vault.service';
import { VaultResetService } from './services/vault-reset.service';

/** 路由层能用到的全部服务。路由不直接接触仓储和数据库。 */
export interface Services {
    clock: Clock;
    db: Database;
    meta: MetaService;
    auth: AuthService;
    instance: InstanceService;
    /** 私密笔记本的门：创建、解锁、上锁、换二级密码 */
    vault: VaultService;
    otp: OtpService;
    /** 验证码器的图标包：按钉住的版本从上游整包转发 */
    otpIcons: OtpIconService;
    /** App 检查更新：看官方的发布页、转发安装包 */
    appUpdate: AppUpdateService;
    /** 代取普通笔记里的外部图片 */
    externalImages: ExternalImageService;
    /** 重建私密笔记本：清空里面的全部内容 */
    vaultReset: VaultResetService;
    /** Passkey：登记、登录、再次验证、解锁私密笔记本 */
    passkeys: PasskeyService;
    /** 人机验证（Turnstile）：登录和重置主密码之前 */
    humanCheck: HumanCheckService;
    /** 文件夹和笔记所有写入的唯一入口，普通区和私密笔记本共用 */
    mutations: MutationService;
    sync: SyncService;
    /** 普通区的读取 */
    library: LibraryService;
    /** 附件存储从哪里来：R2 绑定，或者设置里填的 R2 访问密钥 */
    storage: StorageService;
    /** 附件。没有可用的存储时它的接口都返回「未启用」 */
    attachments: AttachmentService;
    /** 定期备份到 R2 */
    backups: BackupService;
    /** 分享：主人侧的管理和访客侧的读取 */
    shares: ShareService;
    /** 分享熔断：分享流量超限时在 Cloudflare 的边缘封禁访客接口。可选 */
    breaker: ShareBreakerService;
    /** 定时清理 */
    maintenance: MaintenanceService;
    /** 邮件通知。没有配置发信时什么都不做 */
    notify: NotifyService;
    /** 用量统计落库用。它走一个独立的数据库封装，统计自己的写入不计入当前请求 */
    usageStore: UsageStore;
}

/**
 * 调用自己的入口：`ctx.exports.default`，相当于一个绑定到自己的服务绑定，但不用写任何配置
 * （兼容日期 2025-11-17 起默认提供）。拿不到时返回 null，比如测试里直接调用应用、没有执行上下文的时候。
 */
export function loopbackOf(ctx: { readonly exports?: unknown } | undefined): Fetcher | null {
    const self = (ctx?.exports as { default?: Fetcher } | undefined)?.default;
    return self && typeof self.fetch === 'function' ? self : null;
}

/**
 * 定期备份的每一段是对自己发起的一次调用（每次调用有自己独立的 CPU 额度）。
 * 没有办法调用自己时返回 null，备份就在定时任务自己的调用里慢慢做。
 */
function stepCaller(env: Env, loopback: Fetcher | null): StepCaller | null {
    if (!loopback) return null;
    return async (origin) => {
        const token = await internalCallToken(env.INSTANCE_SECRET);
        if (!token) throw new Error('INSTANCE_SECRET is not configured, so internal calls cannot be made');
        const response = await loopback.fetch(origin + BACKUP_STEP_PATH, {
            method: 'POST',
            headers: { [INTERNAL_TOKEN_HEADER]: toBase64Url(token) },
        });
        if (!response.ok) throw new Error(`A backup step failed: ${response.status}`);
        return (await response.json()) as { done: boolean };
    };
}

/**
 * 为一次请求组装依赖。分层是 routes → services → repositories → infra，
 * 上层只依赖相邻的下一层（docs/04-architecture.md 第 3 节）。
 */
export function createServices(
    env: Env,
    runtime: Runtime,
    clock: Clock = systemClock,
    /** 向外发请求用的函数：分享熔断调用 Cloudflare 的接口、人机验证调用 siteverify 时用到；测试里换成假的 */
    outbound: typeof fetch = fetch,
    /** 调用自己的入口，定期备份分段推进时用。见 loopbackOf */
    loopback: Fetcher | null = null,
    /** 跨 Worker 实例的缓存，检查更新的结果放在里面 */
    cache: JsonCache = new EdgeJsonCache(clock),
    /** 代取的外部图片的缓存 */
    images: ImageCache = new EdgeImageCache(),
): Services {
    const db = new Database(env.DB);
    const instances = new InstanceRepository(db);
    const sessions = new SessionRepository(db);
    const throttle = new ThrottleRepository(db);
    const usage = new UsageRepository(db);
    const storage = new StorageService(env, clock, runtime, instances, outbound);
    const instance = new InstanceService(env, db, clock, runtime, instances, usage, storage);
    const notify = new NotifyService(env, clock, runtime, instances, instance, storage, new NotifyRepository(db));
    const syncMeta = new SyncRepository(db);
    const folders = new FolderRepository(db);
    const notes = new NoteRepository(db);
    const tombstones = new TombstoneRepository(db);
    const attachmentRows = new AttachmentRepository(db);
    const shareRows = new ShareRepository(db);
    const attachments = new AttachmentService(env, clock, db, storage, attachmentRows, syncMeta, tombstones, instance);
    const mutations = new MutationService(
        clock,
        db,
        syncMeta,
        folders,
        notes,
        tombstones,
        attachmentRows,
        shareRows,
        new AppliedMutationRepository(db),
        instance,
        (keys) => attachments.shred(keys),
    );

    const vaultRows = new VaultRepository(db);
    const otpRows = new OtpRepository(db);
    const backups = new BackupService(
        env,
        clock,
        storage,
        new BackupRepository(db),
        instances,
        vaultRows,
        otpRows,
        syncMeta,
        instance,
        notify,
        stepCaller(env, loopback),
    );

    const breaker = new ShareBreakerService(
        env,
        clock,
        runtime,
        instances,
        instance,
        env.CF_API_TOKEN ? new EdgeFirewall(env.CF_API_TOKEN, outbound) : null,
        PUBLIC_PREFIX,
        notify,
    );
    // 访问次数的落库发生在请求的用量已经记完之后，所以走一份独立的数据库封装，读写行数由它自己补记
    const counterDb = new Database(env.DB);
    const shares = new ShareService(
        env,
        clock,
        db,
        runtime,
        shareRows,
        { db: counterDb, shares: new ShareRepository(counterDb) },
        notes,
        folders,
        attachments,
        instance,
        breaker,
    );

    const auth = new AuthService(
        env,
        clock,
        db,
        instances,
        sessions,
        throttle,
        usage,
        runtime,
        notify,
        new DeviceRepository(db),
    );
    const vault = new VaultService(env, clock, db, vaultRows, sessions, throttle);

    const meteringUsage = new UsageRepository(new Database(env.DB));
    return {
        clock,
        db,
        meta: new MetaService(env, db, instances, instance, storage),
        auth,
        vault,
        otp: new OtpService(
            env,
            clock,
            db,
            otpRows,
            sessions,
            throttle,
            syncMeta,
            tombstones,
            new AppliedMutationRepository(db),
            instance,
        ),
        otpIcons: new OtpIconService(outbound),
        appUpdate: new AppUpdateService(new ReleaseUpstream(env.APP_UPDATE_UPSTREAM, outbound), cache),
        externalImages: new ExternalImageService(outbound, images, cache, env.EXTERNAL_IMAGE_STUB),
        vaultReset: new VaultResetService(
            clock,
            db,
            vaultRows,
            syncMeta,
            notes,
            folders,
            tombstones,
            attachmentRows,
            mutations,
        ),
        humanCheck: new HumanCheckService(instance, outbound),
        passkeys: new PasskeyService(
            env,
            clock,
            db,
            new PasskeyRepository(db),
            vaultRows,
            instance,
            auth,
            vault,
            notify,
        ),
        instance,
        mutations,
        sync: new SyncService(db, syncMeta, folders, notes, tombstones, attachmentRows, mutations),
        library: new LibraryService(folders, notes),
        storage,
        attachments,
        backups,
        shares,
        breaker,
        maintenance: new MaintenanceService(
            env,
            clock,
            db,
            folders,
            notes,
            mutations,
            instance,
            attachments,
            backups,
            shares,
        ),
        notify,
        usageStore: { read: (day) => meteringUsage.find(day), add: (day, delta) => meteringUsage.add(day, delta) },
    };
}
