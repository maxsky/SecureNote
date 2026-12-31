// 附件存储从哪里来（docs/11-attachments.md 第 0 节）：
// 1. 部署配置里有 R2 绑定（FILES）就用它，设置里填的密钥不起作用；
// 2. 否则看设置里有没有填 R2 的访问密钥，有就走 S3 兼容接口；
// 3. 都没有就是没启用附件。
// 另有一个总开关（设置里的 attachments.enabled，默认开），对两种来源都生效。
//
// 每个请求只判断一次。设置走实例信息的短时缓存，所以大多数请求不用为此读数据库。
import { bucketRegion } from '../bucket-region';
import type { Env } from '../env';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { type ObjectStore, R2BindingStore } from '../infra/object-store';
import { probe, type S3Config, S3Error, S3Store } from '../infra/s3-store';
import { INSTANCE_SECRET_MIN_LENGTH, isUsableSecret, openCredential, sealCredential } from '../infra/secrets';
import type { InstanceRepository } from '../repositories/instance.repository';
import type { Runtime } from '../runtime';
import {
    mergeAttachmentsEnabled,
    mergeStorageConfig,
    resolveAttachmentsEnabled,
    resolveStorageConfig,
    type StoredStorageConfig,
} from '../settings';

export type StorageSource = 'binding' | 's3' | 'none';

export interface StorageStatus {
    /** 存储从哪里来。总开关关着时也照实给出 */
    source: StorageSource;
    /** 总开关 */
    enabled: boolean;
    /** 附件现在能不能用：有来源而且总开关开着 */
    active: boolean;
    /** 设置里填的那套密钥（不含机密）。没填时为 null */
    s3: { account_id: string; bucket: string; access_key_id: string; enabled_at: number } | null;
    /** 存储桶所在的区域。只有部署时绑定的桶知道（部署脚本核对过注入的），别的为 null */
    region: string | null;
    /** 设置里填了密钥，但机密解不开（INSTANCE_SECRET 换过）：要重新填一次 */
    s3_unreadable: boolean;
}

export interface S3Credentials {
    account_id: string;
    bucket: string;
    access_key_id: string;
    secret_access_key: string;
}

interface Resolved {
    source: StorageSource;
    enabled: boolean;
    store: ObjectStore | null;
    unreadable: boolean;
    config: StoredStorageConfig | null;
}

/** 凭据加密时的附加数据：把机密和它所属的账号、存储桶、Access Key ID 绑在一起 */
export const credentialContext = (config: Pick<StoredStorageConfig, 'account_id' | 'bucket' | 'access_key_id'>) =>
    `r2:${config.account_id}/${config.bucket}/${config.access_key_id}`;

/**
 * 探测失败的原因，给设置页显示具体的提示。连真实的 R2 核对过：
 * 机密不对是 403 SignatureDoesNotMatch，Access Key ID 不对是 401 Unauthorized；
 * 令牌只能访问指定的存储桶时，桶名写错返回的是 403 AccessDenied，不是 NoSuchBucket（所以提示里要提到桶名）。
 */
function probeFailure(error: unknown): AppError {
    if (!(error instanceof S3Error)) {
        return new AppError(503, 'storage_unreachable', 'R2 is unreachable right now; try again later');
    }
    const reason =
        error.code === 'InvalidAccessKeyId' || error.code === 'SignatureDoesNotMatch' || error.status === 401
            ? 'credentials'
            : error.code === 'NoSuchBucket'
              ? 'bucket'
              : error.code === 'AccessDenied' || error.status === 403
                ? 'permission'
                : 'other';
    return new AppError(400, 'storage_check_failed', 'Reading and writing the bucket with these keys failed', {
        reason,
        code: error.code,
        status: error.status,
    });
}

export class StorageService {
    private resolved: Promise<Resolved> | null = null;
    /** 走 S3 接口时的存储，用来数这次调用里发了多少个对外请求 */
    private s3: S3Store | null = null;

    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly runtime: Runtime,
        private readonly instances: InstanceRepository,
        /** 走 S3 接口时发请求用的函数 */
        private readonly outbound: typeof fetch,
    ) {}

    // ---------------------------------------------------------------- 给附件和备份用的

    /** 当前可用的存储。没有启用附件时为 null。 */
    async current(): Promise<ObjectStore | null> {
        return (await this.resolve()).store;
    }

    /** 当前可用的存储；没有启用附件时直接拒绝请求。 */
    async require(): Promise<ObjectStore> {
        const store = await this.current();
        if (!store) throw new AppError(404, 'attachments_disabled', 'Attachments are not enabled on this instance');
        return store;
    }

    async enabled(): Promise<boolean> {
        return (await this.current()) !== null;
    }

    async source(): Promise<StorageSource> {
        return (await this.resolve()).source;
    }

    /** 这次调用里存储已经发了多少个对外请求。用 R2 绑定时是 0：绑定的操作不算对外请求 */
    externalRequests(): number {
        return this.s3?.requests ?? 0;
    }

    // ---------------------------------------------------------------- 设置页用的

    async status(): Promise<StorageStatus> {
        const { source, enabled, store, unreadable, config } = await this.resolve();
        return {
            source,
            enabled,
            active: store !== null,
            s3: config
                ? {
                      account_id: config.account_id,
                      bucket: config.bucket,
                      access_key_id: config.access_key_id,
                      enabled_at: config.enabled_at,
                  }
                : null,
            region: source === 'binding' ? bucketRegion() : null,
            s3_unreadable: unreadable,
        };
    }

    /**
     * 填一套 R2 的访问密钥（或换一套）。当场写一个探测对象、读回来、删掉，都成功才保存，并打开总开关。
     * 部署配置里已经有 R2 绑定时拒绝：那时设置里的密钥不会被用到，存下来只会让人以为在用它。
     */
    async enableS3(input: S3Credentials): Promise<StorageStatus> {
        if (this.env.FILES) {
            throw new AppError(
                409,
                'conflict',
                'The deployment already has an R2 binding for attachments; no access keys are needed',
                {
                    reason: 'binding_present',
                },
            );
        }
        const instanceSecret = this.env.INSTANCE_SECRET;
        if (!isUsableSecret(instanceSecret, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is not configured, so the keys cannot be saved');
        }
        const credentials: S3Config = {
            accountId: input.account_id,
            bucket: input.bucket,
            accessKeyId: input.access_key_id,
            secretAccessKey: input.secret_access_key,
        };
        try {
            await probe(new S3Store(credentials, this.outbound));
        } catch (error) {
            throw probeFailure(error);
        }
        const config: StoredStorageConfig = {
            account_id: input.account_id,
            bucket: input.bucket,
            access_key_id: input.access_key_id,
            sealed_secret: '',
            enabled_at: this.clock.now(),
        };
        config.sealed_secret = await sealCredential(instanceSecret, input.secret_access_key, credentialContext(config));
        await this.updateSettings((settings) => mergeAttachmentsEnabled(mergeStorageConfig(settings, config), true));
        return this.status();
    }

    /** 删掉设置里的密钥。文件和记录都留着，重新填同一个存储桶的密钥后一切照旧。 */
    async removeS3(): Promise<void> {
        await this.updateSettings((settings) => mergeStorageConfig(settings, null));
    }

    /** 总开关。关掉之后附件和定期备份暂停，文件和记录都留着。 */
    async setEnabled(enabled: boolean): Promise<StorageStatus> {
        await this.updateSettings((settings) => mergeAttachmentsEnabled(settings, enabled));
        return this.status();
    }

    // ---------------------------------------------------------------- 内部

    private async updateSettings(change: (settings: string) => string): Promise<void> {
        const instance = await this.instances.find();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        const next = change(instance.settings);
        if (next !== instance.settings) await this.instances.updateSettings(next);
        this.runtime.invalidateInstance();
        this.resolved = null;
    }

    private resolve(): Promise<Resolved> {
        this.resolved ??= this.load();
        return this.resolved;
    }

    private async load(): Promise<Resolved> {
        const instance = await this.runtime.getInstance(() => this.instances.find(), this.clock.now());
        const enabled = resolveAttachmentsEnabled(instance?.settings);
        const config = resolveStorageConfig(instance?.settings);
        if (this.env.FILES) {
            const store = enabled ? new R2BindingStore(this.env.FILES) : null;
            return { source: 'binding', enabled, store, unreadable: false, config };
        }
        if (!config) return { source: 'none', enabled, store: null, unreadable: false, config: null };
        const instanceSecret = this.env.INSTANCE_SECRET;
        const secret = isUsableSecret(instanceSecret, INSTANCE_SECRET_MIN_LENGTH)
            ? await openCredential(instanceSecret, config.sealed_secret, credentialContext(config))
            : null;
        if (!secret) return { source: 'none', enabled, store: null, unreadable: true, config };
        const store = enabled
            ? new S3Store(
                  {
                      accountId: config.account_id,
                      bucket: config.bucket,
                      accessKeyId: config.access_key_id,
                      secretAccessKey: secret,
                  },
                  this.outbound,
              )
            : null;
        this.s3 = store;
        return { source: 's3', enabled, store, unreadable: false, config };
    }
}
