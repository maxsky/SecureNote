// 部署时的构建号：这次部署的提交，取前 7 位。网页和 Worker 用同一个，接在版本号后面（语义化版本的构建元数据，
// 例如 1.0.0+a1b2c3d）：版本号只在发正式版时改，平时部署靠它看出线上跑的是哪个提交，部署之后打开着的网页也会提示刷新一次
// （docs/16-deployment.md 第 6.1 节，docs/14-web-client.md 第 8 节）。
import { spawnSync } from 'node:child_process';

/** 部署脚本把构建号放进这个环境变量，网页构建时读（apps/web/nuxt.config.ts） */
export const BUILD_ENV = 'SECURENOTE_BUILD';

/** 规范成 7 位小写的提交号。不像提交号的是 null */
export function normalizeBuild(value) {
    const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return /^[0-9a-f]{7,40}$/.test(text) ? text.slice(0, 7) : null;
}

/**
 * 这次部署的提交：先问 git，拿不到时用 Workers Builds 给的 WORKERS_CI_COMMIT_SHA。都拿不到时是 null，
 * 这时不带构建号部署（版本号还是原来的样子）
 */
export function currentBuild(root, env = process.env) {
    const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
    return normalizeBuild(git.status === 0 ? git.stdout : '') ?? normalizeBuild(env.WORKERS_CI_COMMIT_SHA);
}

/** 交给 wrangler deploy 的参数：把构建号注入 Worker 的代码（apps/server/src/version.ts 的 __SERVER_BUILD__） */
export function defineArgs(build) {
    return build ? [`--define __SERVER_BUILD__:'"${build}"'`] : [];
}
