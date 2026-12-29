// 用 OSV 查 App 链进去的 Rust 包有没有已知的漏洞公告（每周的依赖扫描 .github/workflows/audit.yml，docs/17-testing.md 第 7 节）。
// OTPWard 是 App 从 git 取的依赖（apps/mobile/pubspec.lock 钉了提交），它的 Rust 库链进 App；OTPWard 平时不改，
// 它自己的 cargo audit 就不会再跑，所以这里按钉的那个提交取 Cargo.lock 查。有公告时列出包、版本和公告编号，以非零状态退出。
//
//   node scripts/deps/cargo-advisories.mjs [--lock <pubspec.lock>] [--dir <OTPWard 的目录>]
//
// Cargo.lock 和忽略清单（.cargo/audit.toml，和 OTPWard 的 deny.toml 同步）按顺序从这几处取：
//   1. --dir 给的目录（本机还没推送的 OTPWard 改动）；
//   2. pub 的缓存（flutter pub get 取过这个提交时就有：<PUB_CACHE>/git/OTPWard-<提交>/）；
//   3. GitHub 的接口。环境变量 GITHUB_TOKEN 可选：OTPWard 是公开仓库，令牌只是为了放宽请求次数的限制。
// 查的是 Cargo.lock 里全部 crates.io 来的包（和 cargo audit 一样，含只在构建、测试时用的），OSV 的生态是 crates.io。
// 只发包名和版本号；令牌只发给 GitHub，不打印。
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { findAdvisories, report, withoutIgnored } from './osv.mjs';
import { gitPackage } from './pubspec-lock.mjs';

/** pubspec.lock 里 OTPWard 的包名 */
const PACKAGE = 'otpward';
/** Cargo.lock 里 crates.io 来的包的 source */
const CRATES_IO = new Set(['registry+https://github.com/rust-lang/crates.io-index', 'sparse+https://index.crates.io/']);

/**
 * Cargo.lock 里从 crates.io 来的包（工作区自己的包没有 source，不算）
 * @param {string} text
 * @returns {{ name: string, version: string }[]}
 */
export function cratesIoPackages(text) {
    /** @type {{ name: string, version: string }[]} */
    const packages = [];
    for (const block of text.split(/^\[\[package\]\]\s*$/m).slice(1)) {
        const field = (/** @type {string} */ key) => new RegExp(`^${key} = "([^"]*)"`, 'm').exec(block)?.[1];
        const name = field('name');
        const version = field('version');
        const source = field('source');
        if (name && version && source && CRATES_IO.has(source)) packages.push({ name, version });
    }
    return packages;
}

/**
 * .cargo/audit.toml 里 [advisories] 的 ignore（公告编号的列表）
 * @param {string} text
 * @returns {string[]}
 */
export function ignoredAdvisories(text) {
    const code = text
        .split(/\r?\n/)
        .map((line) => line.replace(/#.*$/, ''))
        .join('\n');
    const section = /^\[advisories\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(code)?.[1] ?? '';
    const list = /^\s*ignore\s*=\s*\[([\s\S]*?)\]/m.exec(section)?.[1] ?? '';
    return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');
}

/**
 * pub 的缓存目录（PUB_CACHE，没设时用各系统的默认位置）
 * @param {NodeJS.ProcessEnv} env
 * @param {NodeJS.Platform} platform
 */
export function pubCacheDir(env = process.env, platform = process.platform) {
    if (env.PUB_CACHE) return env.PUB_CACHE;
    if (platform === 'win32') return join(env.LOCALAPPDATA ?? homedir(), 'Pub', 'Cache');
    return join(homedir(), '.pub-cache');
}

/**
 * GitHub 上的仓库（只认 https://github.com/<owner>/<repo>(.git)）
 * @param {string} url
 * @returns {{ owner: string, repo: string } | null}
 */
export function githubRepo(url) {
    const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url);
    return match ? { owner: match[1] ?? '', repo: match[2] ?? '' } : null;
}

/**
 * 从 GitHub 的接口取仓库里某个提交的一个文件。没有这个文件时返回 null
 * @param {{ owner: string, repo: string }} repo
 * @param {string} commit
 * @param {string} path
 * @param {string} token
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<string | null>}
 */
export async function fetchGitHubFile(repo, commit, path, token, fetchImpl = fetch) {
    /** @type {Record<string, string>} */
    const headers = {
        Accept: 'application/vnd.github.raw+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'deps-audit-script',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const url = `https://api.github.com/repos/${repo.owner}/${repo.repo}/contents/${path}?ref=${commit}`;
    const response = await fetchImpl(url, { headers });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path} at ${commit}`);
    return response.text();
}

/**
 * @typedef {{ cargoLock: string, auditToml: string, from: string }} OtpwardFiles
 */

/**
 * 取 OTPWard 那个提交的 Cargo.lock 和 .cargo/audit.toml（取法见文件开头）
 * @param {{ url: string, commit: string }} pinned
 * @param {{ dir?: string, pubCache?: string, token?: string, fetchImpl?: typeof fetch }} options
 * @returns {Promise<OtpwardFiles>}
 */
export async function loadOtpward(pinned, { dir, pubCache = pubCacheDir(), token = '', fetchImpl = fetch } = {}) {
    const repo = githubRepo(pinned.url);
    const readDir = (/** @type {string} */ root, /** @type {string} */ from) => {
        const audit = join(root, '.cargo/audit.toml');
        return {
            cargoLock: readFileSync(join(root, 'Cargo.lock'), 'utf8'),
            auditToml: existsSync(audit) ? readFileSync(audit, 'utf8') : '',
            from,
        };
    };
    if (dir) return readDir(resolve(dir), resolve(dir));

    const name =
        repo?.repo ??
        pinned.url
            .replace(/\.git$/, '')
            .split('/')
            .at(-1);
    const cached = join(pubCache, 'git', `${name}-${pinned.commit}`);
    if (existsSync(join(cached, 'Cargo.lock'))) return readDir(cached, 'the pub cache');

    if (!repo) throw new Error(`${pinned.url} is not a GitHub repository and is not in the pub cache`);
    const cargoLock = await fetchGitHubFile(repo, pinned.commit, 'Cargo.lock', token, fetchImpl);
    if (cargoLock === null) {
        throw new Error(`Cargo.lock not found in ${repo.owner}/${repo.repo} at ${pinned.commit}`);
    }
    const auditToml = (await fetchGitHubFile(repo, pinned.commit, '.cargo/audit.toml', token, fetchImpl)) ?? '';
    return { cargoLock, auditToml, from: 'GitHub' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const { values } = parseArgs({ options: { lock: { type: 'string' }, dir: { type: 'string' } } });
    const lock = resolve(values.lock ?? resolve(import.meta.dirname, '../../apps/mobile/pubspec.lock'));
    const pinned = gitPackage(readFileSync(lock, 'utf8'), PACKAGE);
    if (!pinned) {
        console.error(`No git package ${PACKAGE} found in ${lock}`);
        process.exit(1);
    }
    const files = await loadOtpward(pinned, { dir: values.dir, token: process.env.GITHUB_TOKEN ?? '' });
    const packages = cratesIoPackages(files.cargoLock);
    if (packages.length === 0) {
        console.error(`No crates.io packages found in Cargo.lock from ${files.from}`);
        process.exit(1);
    }
    // --dir 给的目录不一定是钉的那个提交
    const label = values.dir ? 'OTPWard' : `OTPWard ${pinned.commit.slice(0, 12)}`;
    console.log(`${label}: Cargo.lock from ${files.from}`);
    const ignored = ignoredAdvisories(files.auditToml);
    const found = await withoutIgnored(await findAdvisories('crates.io', packages), ignored);
    const note = ignored.length > 0 ? `Ignored as in .cargo/audit.toml: ${ignored.join(', ')}.` : '';
    process.exit(report('Rust', found, packages.length, note));
}
