// 旧版本的工作树：把某个版本检出到系统临时目录，装依赖、构建网页。
// 升级测试（e2e/upgrade.mjs）和 App 的兼容测试用的旧实例（apps/mobile/tool/test-instance.ts --ref）共用。
// 准备好之后在工作树里留一个标记；调用方要求时（--keep-old、--keep-ref）跑完留着，下次同一个版本直接用。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const repoRoot = resolve(import.meta.dirname, '../../..');
/** 工作树准备好（依赖装好、网页构建完）的标记 */
const READY_MARK = '.securenote-ref-ready';

/**
 * 运行一条 git 命令，返回输出（去掉首尾空白）。失败时抛错。
 * @param {string[]} gitArgs
 */
export function git(gitArgs) {
    const result = spawnSync('git', gitArgs, { cwd: repoRoot, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${gitArgs.join(' ')} failed: ${result.stderr.trim()}`);
    return result.stdout.trim();
}

/**
 * 子进程的环境：去掉外层 yarn 设置的变量，免得在旧版本的工作树里运行 yarn 时认错项目。
 * @param {Record<string, string>} extra
 */
export function childEnv(extra = {}) {
    /** @type {Record<string, string>} */
    const env = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (value === undefined) continue;
        if (/^npm_/i.test(key) || ['PROJECT_CWD', 'INIT_CWD', 'BERRY_BIN_FOLDER'].includes(key)) continue;
        env[key] = value;
    }
    return { ...env, ...extra };
}

/**
 * 在一个目录下运行一条命令（通过 shell：Windows 上的 yarn 是 .cmd 文件），输出直接打印。失败时抛错。
 * @param {string} command
 * @param {string} cwd
 */
export function sh(command, cwd) {
    const result = spawnSync(command, { cwd, stdio: 'inherit', shell: true, env: childEnv() });
    if (result.status !== 0) throw new Error(`"${command}" failed in ${cwd}`);
}

/** @param {string} sha */
export const worktreeDir = (sha) => join(tmpdir(), `securenote-ref-${sha.slice(0, 12)}`);

/**
 * 检出一个版本、装依赖、构建网页。reuse 为真且上次留下了同一个版本准备好的工作树时直接用。
 * 构建网页的脚本：根目录的 build:web；更早的版本叫 build。
 * @param {string} sha
 * @param {{ reuse: boolean, log: (message: string) => void }} options
 * @returns {string} 工作树的目录
 */
export function prepareWorktree(sha, { reuse, log }) {
    const dir = worktreeDir(sha);
    if (reuse && existsSync(join(dir, READY_MARK))) {
        log(`reusing ${sha.slice(0, 12)} at ${dir}`);
        return dir;
    }
    removeWorktree(dir);
    log(`checking out ${sha.slice(0, 12)} into ${dir}`);
    git(['worktree', 'add', '--detach', dir, sha]);
    log(`installing ${sha.slice(0, 12)} (yarn install)`);
    sh('yarn install --immutable', dir);
    const scripts = /** @type {{ scripts?: Record<string, string> }} */ (
        JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    ).scripts;
    const build = scripts?.['build:web'] ? 'build:web' : 'build';
    log(`building the web app of ${sha.slice(0, 12)} (yarn ${build})`);
    sh(`yarn ${build}`, dir);
    writeFileSync(join(dir, READY_MARK), `${sha}\n`);
    return dir;
}

/**
 * 删掉一个工作树（连同 git 里的登记）。
 * @param {string} dir
 */
export function removeWorktree(dir) {
    if (!existsSync(dir)) return;
    spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: repoRoot, stdio: 'ignore' });
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    spawnSync('git', ['worktree', 'prune'], { cwd: repoRoot, stdio: 'ignore' });
}
