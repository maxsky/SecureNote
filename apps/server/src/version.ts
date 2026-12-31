// 版本与兼容性常量。含义见 docs/10-api.md 第 1.1 节。

/** 服务端版本，只在发版时改，怎么升见 docs/16-deployment.md 第 6.1 节。 */
export const SERVER_VERSION = '1.1.1';

// 部署时注入的构建号（scripts/build-id.mjs 经 wrangler deploy --define）。本机开发、测试里没有
declare const __SERVER_BUILD__: string | undefined;

/** 这次部署的提交（前 7 位）。没有时为 null */
export const SERVER_BUILD: string | null = typeof __SERVER_BUILD__ === 'string' ? __SERVER_BUILD__ : null;

/**
 * 对外报的版本：版本号加上构建号（语义化版本的构建元数据，例如 1.0.0+a1b2c3d），没有构建号时就是版本号。
 * meta 的 server_version、每个 API 响应的 X-App-Version 都是它，前端和自己构建时的比较，不同就提示刷新；
 * 比较版本高低时构建号不算（App 的 compareVersions 去掉 + 后面的部分）。
 */
export const REPORTED_VERSION = SERVER_BUILD ? `${SERVER_VERSION}+${SERVER_BUILD}` : SERVER_VERSION;

/**
 * 低于这个版本的客户端必须升级后才能同步。只有 App 会比较它（网页和服务端是同一个版本）；
 * 1.0 起是 1.0.0，1.0 之前的 App 都没有正式发布过（D44）。
 */
export const MIN_CLIENT_VERSION = '1.0.0';

/** 服务端认识的最高编辑器 schema 版本（docs/13-editor-spec.md 第 3 节）。 */
export const EDITOR_SCHEMA_VERSION = 3;
