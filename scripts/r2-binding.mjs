// 附件和定期备份用的 R2 存储桶绑定。
//
// wrangler.jsonc 里默认不写它：「Deploy to Cloudflare」按钮会照着配置文件建资源，
// 账号没开通 R2 时那一步可能直接失败，而按钮没有地方让人选「开通了没有」。
// 所以由部署脚本（scripts/deploy.mjs）在确认能用 R2 之后，生成一份加上它的配置来部署。
// 端到端测试里带附件的那个实例也用它（apps/web/e2e/run.mjs）。

/** 本地开发和端到端测试里（R2 是模拟的）用的桶名。部署时的桶名由部署脚本按区域定（scripts/location.mjs） */
export const LOCAL_BUCKET = 'securenote-files';

/**
 * 配置里自己写了 r2_buckets 吗（写了就照用，不再替它决定）
 * @param {{ r2_buckets?: unknown }} rawConfig
 */
export const declaresR2 = (rawConfig) => Array.isArray(rawConfig.r2_buckets) && rawConfig.r2_buckets.length > 0;

/**
 * 加上 R2 绑定之后的配置。不改动传入的对象
 * @template {object} T
 * @param {T} rawConfig
 * @param {string} [bucketName]
 */
export const withR2 = (rawConfig, bucketName = LOCAL_BUCKET) => ({
    ...rawConfig,
    r2_buckets: [{ binding: 'FILES', bucket_name: bucketName }],
});
