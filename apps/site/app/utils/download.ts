// Android App 的下载（M12 阶段 7，docs/16-deployment.md「发布 App」）。
//
// 清单 app/data/android.json 由 apps/mobile/tool/release.py 写，还没发布过时是 null。APK 本身不进仓库：
// 官网在 Workers Builds 里构建时，scripts/postgenerate.mjs 按清单从 GitHub 的发布页取下来、核对 SHA-256，
// 放进 _nuxt/，文件名和其它产物一样只有 hash 和后缀（D32）；下载时的文件名由链接的 download 属性和响应头给出。
// 页面和构建脚本都用 apk-path.ts 的 apkPath 算地址，两边一致。
import manifest from '../data/android.json';
import { prereleaseOf } from './version';

export { apkPath } from './apk-path';

export interface AndroidApk {
    /** 目前只有 arm64-v8a */
    abi: string;
    /** 下载后的文件名，例如 securenote-1.0.0-arm64-v8a.apk */
    name: string;
    /** 字节数 */
    size: number;
    /** 文件的 SHA-256（小写十六进制） */
    sha256: string;
}

export interface AndroidRelease {
    version: string;
    /** pubspec.yaml 里 + 后面的构建号 */
    build: number;
    /** GitHub 发布页的标签，例如 v1.0.0 */
    tag: string;
    commit: string;
    /** 发布日期，YYYY-MM-DD */
    date: string;
    minSdk: number;
    /** 最低的 Android 版本，例如 10 */
    minAndroid: string;
    /** 签名证书的 SHA-256 指纹，keytool 的写法（B9:E5:…） */
    certSha256: string;
    files: AndroidApk[];
}

/** 当前发布的版本；还没发布时是 null */
export const ANDROID_RELEASE = manifest as AndroidRelease | null;

/** 当前发布的版本带不带预发布后缀（例如 1.1.0-beta.1 是测试版）；正式版、还没发布时是 null */
export const ANDROID_PRERELEASE = ANDROID_RELEASE ? prereleaseOf(ANDROID_RELEASE.version) : null;
