// 读 App 的 pubspec.lock（scripts/deps 下几个依赖检查共用）。只认 pub 生成的固定格式：`packages:` 下两格缩进的包名，
// 四格缩进的字段，description 是一个值（如 flutter）或者六格缩进的一组字段（hosted 的 name、url，git 的 url、resolved-ref）。

/**
 * @typedef {{ name: string, source: string, version: string, description: Record<string, string> }} LockedPackage
 */

/**
 * @param {string} text pubspec.lock 的内容
 * @returns {LockedPackage[]}
 */
export function lockedPackages(text) {
    /** @type {LockedPackage[]} */
    const packages = [];
    /** @type {LockedPackage | null} */
    let current = null;
    let inPackages = false;
    const flush = () => {
        if (current) packages.push(current);
        current = null;
    };
    for (const line of text.split(/\r?\n/)) {
        if (/^\S/.test(line)) {
            flush();
            inPackages = line.trim() === 'packages:';
            continue;
        }
        if (!inPackages) continue;
        const name = /^ {2}([A-Za-z0-9_]+):\s*$/.exec(line);
        if (name) {
            flush();
            current = { name: name[1], source: '', version: '', description: {} };
            continue;
        }
        if (!current) continue;
        const field = /^ {4}([a-z_-]+):\s*"?([^"]*?)"?\s*$/.exec(line);
        if (field) {
            if (field[1] === 'source') current.source = field[2];
            else if (field[1] === 'version') current.version = field[2];
            else if (field[1] === 'description' && field[2] !== '') current.description = { value: field[2] };
            continue;
        }
        const detail = /^ {6}([a-z_-]+):\s*"?([^"]*?)"?\s*$/.exec(line);
        if (detail) current.description[detail[1]] = detail[2];
    }
    flush();
    return packages;
}

/**
 * 从 pub.dev（或别的 pub 仓库）来的包
 * @param {string} text
 * @returns {{ name: string, version: string, url: string }[]}
 */
export function hostedPackages(text) {
    return lockedPackages(text)
        .filter((item) => item.source === 'hosted' && item.version !== '')
        .map((item) => ({ name: item.name, version: item.version, url: item.description.url ?? 'https://pub.dev' }));
}

/**
 * 从 git 来的一个包：仓库地址和锁定的提交
 * @param {string} text
 * @param {string} name
 * @returns {{ url: string, commit: string } | null}
 */
export function gitPackage(text, name) {
    const item = lockedPackages(text).find((entry) => entry.name === name && entry.source === 'git');
    const url = item?.description.url;
    const commit = item?.description['resolved-ref'];
    return url && commit ? { url, commit } : null;
}
