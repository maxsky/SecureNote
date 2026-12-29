// pub 的年龄门：新装、升级的 pub 包要在 pub.dev 上发布满 1 天（docs/17-testing.md 第 7 节；npm 由 Yarn 的 npmMinimalAgeGate
// 自动挡，pub 没有这种设置）。升级 App 的依赖后、提交之前手动跑一次；提交之后也能补查。
//
//   node scripts/deps/pub-age.mjs [--lock <pubspec.lock>] [--base <git 版本>] [--commit <git 版本>]
//
// 比的是 pubspec.lock 里 hosted 的包：新出现的包、换了版本的包要查。
// - 默认看工作区里的锁文件：还没提交时和 HEAD 比，「满 1 天」从现在算；已经提交了就查最近这次提交（和 HEAD~1 比），
//   从 HEAD 的提交时间算。
// - --commit 补查以前的某个提交：那个提交里的锁文件和它的上一个提交比，从那个提交的时间算。
// - --base 换掉比较的基准（例如一次查好几个提交：--base origin/master）。
// 发布时间取自 pub.dev 的接口（只发包名）；查不到的包打出提示、跳过，不算失败。有不满 1 天的包时以非零状态退出。
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { hostedPackages } from './pubspec-lock.mjs';

/** 发布之后至少要过这么久才装（和 .yarnrc.yml 的 npmMinimalAgeGate 一样是 1 天） */
export const MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * @typedef {{ name: string, version: string, url: string }} HostedPackage
 * @typedef {HostedPackage & { published: Date }} Dated
 */

/**
 * 新锁文件里新出现、或者换了版本的 hosted 包
 * @param {string} oldText 基准的 pubspec.lock（没有时是空字符串）
 * @param {string} newText
 * @returns {HostedPackage[]}
 */
export function changedPackages(oldText, newText) {
    const before = new Set(hostedPackages(oldText).map((item) => `${item.name}@${item.version}`));
    return hostedPackages(newText).filter((item) => !before.has(`${item.name}@${item.version}`));
}

/**
 * 一个版本在 pub 仓库上的发布时间。查不到（没有这个包、这个版本，接口出错）时返回 null
 * @param {HostedPackage} item
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<Date | null>}
 */
export async function publishedAt(item, fetchImpl = fetch) {
    const base = item.url.replace(/\/+$/, '');
    let response;
    try {
        response = await fetchImpl(`${base}/api/packages/${encodeURIComponent(item.name)}`, {
            headers: { Accept: 'application/vnd.pub.v2+json' },
        });
    } catch {
        return null;
    }
    if (!response.ok) return null;
    /** @type {{ versions?: { version: string, published?: string }[] }} */
    const body = await response.json();
    const published = body.versions?.find((entry) => entry.version === item.version)?.published;
    const date = published ? new Date(published) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
}

/**
 * 逐个查发布时间，分成不满 1 天的、查不到的、满了的
 * @param {HostedPackage[]} packages
 * @param {Date} reference 从什么时候往前算
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<{ tooNew: Dated[], unknown: HostedPackage[], ok: Dated[] }>}
 */
export async function checkAges(packages, reference, fetchImpl = fetch) {
    /** @type {{ tooNew: Dated[], unknown: HostedPackage[], ok: Dated[] }} */
    const result = { tooNew: [], unknown: [], ok: [] };
    for (const item of packages) {
        const published = await publishedAt(item, fetchImpl);
        if (!published) result.unknown.push(item);
        else if (reference.getTime() - published.getTime() < MIN_AGE_MS) result.tooNew.push({ ...item, published });
        else result.ok.push({ ...item, published });
    }
    return result;
}

/**
 * @param {string[]} args
 * @param {string} cwd
 * @returns {{ ok: boolean, out: string }}
 */
function git(args, cwd) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return { ok: result.status === 0, out: result.stdout ?? '' };
}

/** 发布之后过了多久，例如 23.5 h */
const hoursBetween = (/** @type {Date} */ from, /** @type {Date} */ to) =>
    `${((to.getTime() - from.getTime()) / 3_600_000).toFixed(1)} h`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const { values } = parseArgs({
        options: { lock: { type: 'string' }, base: { type: 'string' }, commit: { type: 'string' } },
    });
    const lock = resolve(values.lock ?? resolve(import.meta.dirname, '../../apps/mobile/pubspec.lock'));
    const root = git(['rev-parse', '--show-toplevel'], resolve(lock, '..')).out.trim();
    if (!root) {
        console.error(`${lock} is not in a git repository`);
        process.exit(1);
    }
    const path = relative(root, lock).replaceAll('\\', '/');
    /** 要查的锁文件、它和哪个版本比、从什么时候算、怎么称呼这个时间 */
    let current, base, reference, when;
    const commitTime = (/** @type {string} */ rev) =>
        new Date(git(['log', '-1', '--format=%cI', rev], root).out.trim());
    if (values.commit) {
        const shown = git(['show', `${values.commit}:${path}`], root);
        if (!shown.ok) {
            console.error(`No ${path} at ${values.commit}`);
            process.exit(1);
        }
        current = shown.out;
        base = values.base ?? `${values.commit}~1`;
        reference = commitTime(values.commit);
        when = `the commit ${values.commit} (${reference.toISOString()})`;
    } else {
        current = readFileSync(lock, 'utf8');
        const head = git(['show', `HEAD:${path}`], root);
        const committed = head.ok && head.out === current;
        base = values.base ?? (committed ? 'HEAD~1' : 'HEAD');
        reference = committed ? commitTime('HEAD') : new Date();
        when = committed ? `the HEAD commit (${reference.toISOString()})` : 'now';
    }
    const old = git(['show', `${base}:${path}`], root);
    const changed = changedPackages(old.ok ? old.out : '', current);
    const since = `${base}${old.ok ? '' : ' (no pubspec.lock there)'}`;
    if (changed.length === 0) {
        console.log(`No hosted pub packages added or changed since ${since}.`);
        process.exit(0);
    }
    console.log(
        `${changed.length} hosted pub packages added or changed since ${since}; checking ages against ${when}.`,
    );
    const { tooNew, unknown, ok } = await checkAges(changed, reference);
    for (const item of ok) {
        console.log(`  ok   ${item.name} ${item.version}: published ${hoursBetween(item.published, reference)} before`);
    }
    for (const item of unknown) {
        console.warn(`  skip ${item.name} ${item.version}: no publish date from ${item.url}`);
    }
    for (const item of tooNew) {
        console.error(
            `  FAIL ${item.name} ${item.version}: published ${hoursBetween(item.published, reference)} before (needs 24 h)`,
        );
    }
    if (tooNew.length > 0) {
        console.error(
            `${tooNew.length} pub packages were published less than a day before. Wait, or pin older versions.`,
        );
        process.exit(1);
    }
}
