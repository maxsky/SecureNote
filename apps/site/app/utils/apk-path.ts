// APK 在官网上的地址（app/utils/download.ts、scripts/lib/apk.mjs 共用；构建脚本在 Node 里直接导入这个 .ts 文件，
// 所以这里不能引用别的模块）。
/** _nuxt/ 下，文件名是 SHA-256 的 base64url 的前 8 个字符，和 postgenerate 放进去的别的资源一样（D32） */
export function apkPath(sha256: string): string {
    const bytes = sha256.match(/../g)!.map((pair) => Number.parseInt(pair, 16));
    const base64 = btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
    return `/_nuxt/${base64.slice(0, 8)}.apk`;
}
