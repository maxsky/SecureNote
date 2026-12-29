// 验证码器的图标包（M13 阶段 7，docs/20-otp-authenticator-plan.md 第 7 节、D45）。
// 实例只按这里钉住的版本从上游整包转发，从不按网站单个取；App 下载后按这里的 SHA-256 核对，对不上不用。
// 这个文件由 scripts/update-otp-icon-packs.mjs 生成，随发布更新（docs/16-deployment.md）。不要手改。

/** 包的格式，App 按它解析。App 不认识的格式跳过 */
export type OtpIconPackFormat = 'aegis' | 'simple-icons';

export interface OtpIconPack {
    /** 在接口地址和条目的图标字段（`<图标包>:<名字>`）里用 */
    readonly id: string;
    /** 给人看的名字 */
    readonly name: string;
    readonly version: string;
    readonly format: OtpIconPackFormat;
    /** 上游的地址，带着版本。GitHub 发布页的附件能被删掉重传，换了内容 App 按哈希拒收 */
    readonly url: string;
    /** 字节数 */
    readonly size: number;
    /** 整个文件的 SHA-256，十六进制小写 */
    readonly sha256: string;
}

/** 按匹配的先后排：aegis-icons 是给验证码器画的彩色图标，先用它；没有的再用 Simple Icons */
export const OTP_ICON_PACKS: readonly OtpIconPack[] = [
    {
        id: 'aegis-icons',
        name: 'aegis-icons',
        version: '2026-07-01',
        format: 'aegis',
        url: 'https://github.com/aegis-icons/aegis-icons/releases/download/2026-07-01/aegis-icons.zip',
        size: 1053485,
        sha256: 'b48028973d8c8b22c941f0bbb5f95d769b9913a40952c0f60a1bbec892346013',
    },
    {
        id: 'simple-icons',
        name: 'Simple Icons',
        version: '16.42.0',
        format: 'simple-icons',
        url: 'https://registry.npmjs.org/simple-icons/-/simple-icons-16.42.0.tgz',
        size: 6531919,
        sha256: '8f67a6ef3e7917bdc9cc72e8552eec07ffb5aeb3403e54e27134d17167301171',
    },
];
