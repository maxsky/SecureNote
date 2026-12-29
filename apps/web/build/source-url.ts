// 「源代码」链接的地址：取自仓库根目录 package.json 的 repository 字段，构建时注入前端（nuxt.config.ts）。
//
// SecureNote 用 AGPL-3.0-or-later 发布：改过之后部署给别人用，要让这些用户能拿到改过的源代码。
// 设置 · 关于和分享页底部的链接都用这个地址，所以改过的人只要把 repository 换成自己的仓库地址就行。

/** 把 package.json 的 repository（字符串或 { url }）换成能在浏览器里打开的 https 地址。认不出来时是 null。 */
export function sourceUrlOf(repository: unknown): string | null {
    const raw =
        typeof repository === 'string'
            ? repository
            : typeof repository === 'object' && repository !== null && 'url' in repository
              ? String((repository as { url: unknown }).url)
              : '';
    let value = raw.trim();
    if (value === '') return null;
    // 简写：github:user/repo、gitlab:user/repo、bitbucket:user/repo，以及 npm 约定的 user/repo（GitHub）
    const short = /^(?:(github|gitlab|bitbucket):)?([\w.-]+\/[\w.-]+)$/.exec(value);
    if (short) {
        const host = { github: 'github.com', gitlab: 'gitlab.com', bitbucket: 'bitbucket.org' }[short[1] ?? 'github'];
        value = `https://${host}/${short[2]}`;
    }
    // git+https://…、git://…、git@host:user/repo
    value = value.replace(/^git\+/, '').replace(/^git:\/\//, 'https://');
    const ssh = /^git@([^:]+):(.+)$/.exec(value);
    if (ssh) value = `https://${ssh[1]}/${ssh[2]}`;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.pathname = url.pathname.replace(/\.git$/, '').replace(/\/$/, '');
    url.username = '';
    url.password = '';
    url.hash = '';
    return url.toString();
}
