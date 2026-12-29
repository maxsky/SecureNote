// 用 OSV（https://osv.dev）查依赖有没有已知的漏洞公告（pub-advisories.mjs、cargo-advisories.mjs 共用）。
// 只发生态、包名和版本号（都是公开的信息）。

const OSV_API = 'https://api.osv.dev/v1';

/**
 * @typedef {{ name: string, version: string }} Dependency
 * @typedef {{ name: string, version: string, ids: string[] }} Finding
 */

/**
 * 一次查一批，返回有公告的包和公告编号（顺序和传进来的一样）
 * @param {string} ecosystem OSV 的生态名（Pub、crates.io）
 * @param {Dependency[]} packages
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Finding[]>}
 */
export async function findAdvisories(ecosystem, packages, fetchImpl = fetch) {
    if (packages.length === 0) return [];
    const response = await fetchImpl(`${OSV_API}/querybatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            queries: packages.map((item) => ({ package: { name: item.name, ecosystem }, version: item.version })),
        }),
    });
    if (!response.ok) throw new Error(`OSV returned HTTP ${response.status}`);
    /** @type {{ results: { vulns?: { id: string }[] }[] }} */
    const body = await response.json();
    if (body.results.length !== packages.length) throw new Error('OSV returned a different number of results');
    return packages
        .map((item, index) => ({ ...item, ids: (body.results[index]?.vulns ?? []).map((vuln) => vuln.id) }))
        .filter((item) => item.ids.length > 0);
}

/**
 * 一条公告的编号和它的别名（同一个漏洞在 RustSec、GitHub 等处的编号）。批量查询的结果里没有别名，要单独取
 * @param {string} id
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<string[]>}
 */
export async function advisoryNames(id, fetchImpl = fetch) {
    const response = await fetchImpl(`${OSV_API}/vulns/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(`OSV returned HTTP ${response.status} for ${id}`);
    /** @type {{ id: string, aliases?: string[] }} */
    const body = await response.json();
    return [body.id, ...(body.aliases ?? [])];
}

/**
 * 去掉忽略清单里的公告（按编号和别名比），只剩下忽略后还有公告的包
 * @param {Finding[]} findings
 * @param {readonly string[]} ignored
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Finding[]>}
 */
export async function withoutIgnored(findings, ignored, fetchImpl = fetch) {
    if (ignored.length === 0) return findings;
    const skip = new Set(ignored);
    /** @type {Finding[]} */
    const left = [];
    for (const item of findings) {
        /** @type {string[]} */
        const ids = [];
        for (const id of item.ids) {
            if (skip.has(id)) continue;
            const names = await advisoryNames(id, fetchImpl);
            if (!names.some((name) => skip.has(name))) ids.push(id);
        }
        if (ids.length > 0) left.push({ ...item, ids });
    }
    return left;
}

/**
 * 打印找到的公告，返回进程的退出状态（有公告时 1）
 * @param {string} kind 例如 pub、Rust
 * @param {Finding[]} found
 * @param {number} total
 * @param {string} [note] 结尾附加的一句（例如忽略了哪几条）
 */
export function report(kind, found, total, note = '') {
    const suffix = note ? ` ${note}` : '';
    if (found.length > 0) {
        for (const item of found) console.error(`${item.name} ${item.version}: ${item.ids.join(', ')}`);
        console.error(`${found.length} of ${total} ${kind} packages have known advisories.${suffix}`);
        return 1;
    }
    console.log(`No known advisories for ${total} ${kind} packages.${suffix}`);
    return 0;
}
