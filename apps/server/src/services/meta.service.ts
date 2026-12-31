import { bucketRegion } from '../bucket-region';
import type { Env } from '../env';
import type { Database } from '../infra/database';
import type { InstanceRepository } from '../repositories/instance.repository';
import { EDITOR_SCHEMA_VERSION, MIN_CLIENT_VERSION, REPORTED_VERSION } from '../version';
import { APP_TITLE, resolvePreferences } from '../settings';
import { mailConfig } from './notify.service';
import type { ClientHints, InstanceService, InstanceState } from './instance.service';
import type { StorageService } from './storage.service';

/** 实例可能具备的能力。客户端不能假设任何一项一定存在。 */
export type Capability =
    | 'attachments'
    | 'vault'
    | 'vault_password_reset'
    | 'shares'
    | 'passkey'
    | 'email'
    | 'otp'
    | 'app_update'
    | 'external_image_proxy';

/** 数据库和附件各在哪个区域：大写的区域代码（例如 APAC），取不到时为 null */
export interface StorageRegions {
    database: string | null;
    /** 没有启用附件时也是 null，有没有启用看能力 attachments */
    attachments: string | null;
}

export interface InstanceMeta {
    claimed: boolean;
    /** 笔记本的标题。只给已登录的请求；没登录时一律是默认的 SecureNote，不让外人从登录页看出这是谁的笔记本 */
    title: string;
    instance_id: string | null;
    canonical_origin: string | null;
    server_version: string;
    min_client_version: string;
    editor_schema_version: number;
    capabilities: Capability[];
    state: InstanceState;
    client_hints: ClientHints;
    /** 只在还没认领时有：区域建好以后改不了，认领之前要让人看到。认领之后不给，这个接口谁都能读 */
    storage_regions?: StorageRegions;
}

export class MetaService {
    constructor(
        private readonly env: Env,
        private readonly db: Database,
        private readonly instances: InstanceRepository,
        private readonly instance: InstanceService,
        private readonly storage: StorageService,
    ) {}

    /** @param signedIn 请求带着有效的会话。只有这时才给出主人自定义的标题 */
    async getMeta(signedIn = false): Promise<InstanceMeta> {
        // 「是否已认领」不走缓存：认领一完成，任何地方读到的都必须是最新的
        const row = await this.instances.find();
        const status = await this.instance.budgetStatus();
        const attachments = await this.storage.enabled();
        return {
            claimed: row !== null,
            title: signedIn ? resolvePreferences(row?.settings).app_title : APP_TITLE.default,
            instance_id: row?.instance_id ?? null,
            canonical_origin: row?.canonical_origin ?? null,
            server_version: REPORTED_VERSION,
            min_client_version: MIN_CLIENT_VERSION,
            editor_schema_version: EDITOR_SCHEMA_VERSION,
            capabilities: this.capabilities(status.limits.daily_share_requests > 0, attachments),
            state: status.state,
            client_hints: status.clientHints,
            // 数据库的区域取自上面查实例的那次查询
            ...(row === null && {
                storage_regions: {
                    database: this.db.meter.databaseRegion,
                    attachments: attachments ? bucketRegion() : null,
                },
            }),
        };
    }

    /**
     * 能力由「有没有对应的绑定」决定，不设额外的开关。
     * 附件是例外：除了 R2 绑定，也可以在设置里填 R2 的访问密钥来启用。默认两者都没有，所以默认没有 attachments。
     * 分享是例外：它不需要额外的绑定，主人把「分享页每日请求预算」设为 0 就是停用它。
     * 私密笔记本不需要任何绑定，所以总是有：这一项说的是「这个服务端支持它」，主人有没有创建是另一回事。
     * Passkey 同样不需要绑定，总是有；浏览器支不支持由前端自己判断。
     */
    private capabilities(shares: boolean, attachments: boolean): Capability[] {
        const caps: Capability[] = [];
        if (attachments) caps.push('attachments');
        caps.push('vault');
        if (shares) caps.push('shares');
        caps.push('passkey');
        if (mailConfig(this.env)) caps.push('email');
        // 验证码器（M13）同样不需要绑定：这一项说的是「这个服务端有验证码器的接口」，旧的服务端没有它，App 据此决定显不显示入口
        caps.push('otp');
        // 能替 App 查更新、下载安装包。旧的服务端没有它，App 据此提示先升级实例
        caps.push('app_update');
        // 偏好里有「安全加载」。旧的服务端没有它，App 据此决定给不给这一项
        caps.push('external_image_proxy');
        // 忘了二级密码时能凭恢复密钥设新的。旧的服务端没有它，App 据此决定给不给这个入口
        caps.push('vault_password_reset');
        return caps;
    }
}
