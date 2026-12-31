// 附件的存储桶在哪个区域。Worker 里问不到，由部署脚本核对过存储桶之后注入
//（scripts/location.mjs 的 bucketRegionArgs，经 wrangler deploy --define）。本机开发、测试里没有
declare const __BUCKET_REGION__: string | undefined;

/** 大写的区域代码，例如 APAC。没有注入时为 null */
export const bucketRegion = (): string | null => (typeof __BUCKET_REGION__ === 'string' ? __BUCKET_REGION__ : null);
