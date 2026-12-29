// 把 Android App 的 APK 放进官网的产物（M12 阶段 7，docs/16-deployment.md「发布 App」）。scripts/postgenerate.mjs 调用。
//
// 清单是 app/data/android.json（apps/mobile/tool/release.py 写的；还没发布时是 null，什么都不做）。每个文件：
// - 在 Workers Builds 里（环境变量 WORKERS_CI=1）：用只读令牌 GITHUB_RELEASE_TOKEN（构建变量和机密里设）从 GitHub 的
//   发布页（清单的 tag）取下来。缺令牌、取不到、SHA-256 对不上都让构建失败：部署不会进行，线上留着上一版。
// - 别的地方（本机、GitHub 的 CI）：apps/mobile/build/release/<版本>/ 里有、SHA-256 对得上就复制（本机预览能点下载），
//   没有就跳过，页面上的下载链接在本机打不开。
// 放的位置是 apkPath（app/utils/apk-path.ts）算出的 _nuxt/<hash>.apk，和页面上的链接一致。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { apkPath } from '../../app/utils/apk-path.ts';

const siteDir = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(siteDir, '../..');

/** @param {Uint8Array} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** 根目录 package.json 的 repository 里的 GitHub 仓库，例如 maxsky/SecureNote */
function githubRepo() {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    const raw = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository?.url ?? '');
    const match = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(raw);
    if (!match?.[1]) throw new Error(`cannot find a GitHub repository in the repository field of package.json: ${raw}`);
    return match[1];
}

/**
 * 从 GitHub 的发布页取一个附件
 * @param {string} repo
 * @param {string} tag
 * @param {string} name
 * @param {string} token
 */
async function download(repo, tag, name, token) {
    const headers = { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };
    const release = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, {
        headers: { ...headers, Accept: 'application/vnd.github+json' },
    });
    if (!release.ok) throw new Error(`GitHub release ${tag}: HTTP ${release.status}`);
    const asset = /** @type {{ assets: { name: string, url: string }[] }} */ (await release.json()).assets.find(
        (item) => item.name === name,
    );
    if (!asset) throw new Error(`GitHub release ${tag} has no asset ${name}`);
    // 附件的地址会跳转到 GitHub 的存储；跨站跳转时 fetch 不带 Authorization
    const response = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' } });
    if (!response.ok) throw new Error(`asset ${name}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

/**
 * 放好 APK，返回给 _headers 用的规则（下载时的文件名）
 * @param {string} publicDir 官网产物的目录
 * @param {(message: string) => never} fail
 * @returns {Promise<{ path: string, name: string }[]>}
 */
export async function placeApks(publicDir, fail) {
    /** @type {import('../../app/utils/download.ts').AndroidRelease | null} */
    const manifest = JSON.parse(readFileSync(join(siteDir, 'app/data/android.json'), 'utf8'));
    if (manifest === null) {
        console.log('[postgenerate] no Android release yet (app/data/android.json is null)');
        return [];
    }
    const inWorkersBuilds = process.env.WORKERS_CI === '1';
    const token = process.env.GITHUB_RELEASE_TOKEN;
    if (inWorkersBuilds && !token) fail('GITHUB_RELEASE_TOKEN is not set in the build variables of Workers Builds');
    const placed = [];
    for (const file of manifest.files) {
        let bytes;
        if (inWorkersBuilds) {
            try {
                bytes = await download(githubRepo(), manifest.tag, file.name, /** @type {string} */ (token));
            } catch (error) {
                fail(`cannot download ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        } else {
            const local = join(repoRoot, 'apps/mobile/build/release', manifest.version, file.name);
            if (!existsSync(local)) {
                console.log(`[postgenerate] skipped ${file.name} (not in Workers Builds and no local build)`);
                continue;
            }
            bytes = readFileSync(local);
        }
        if (bytes.length !== file.size || sha256(bytes) !== file.sha256) {
            fail(`${file.name} does not match app/data/android.json (size or SHA-256)`);
        }
        const path = apkPath(file.sha256);
        mkdirSync(dirname(join(publicDir, path)), { recursive: true });
        writeFileSync(join(publicDir, path), bytes);
        placed.push({ path, name: file.name });
        console.log(`[postgenerate] placed ${file.name} at ${path}`);
    }
    return placed;
}
