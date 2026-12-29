// 许可声明里要人工补的部分（collect.ts 用）：包里自带的许可文件之外，还要写明的、或者 package.json 没写对的。
// 依赖升级后，这里的说法要和新版本的包再核对一次（特别是 KaTeX 的字体：版权行取自字体文件里的 name 表）。
import { LUCIDE } from './texts/lucide';
import { OFL_1_1 } from './texts/ofl';
import { ISC, MIT } from './texts/standard';

/** package.json 里没写 license、或写法不规范的包：这里写的为准（都核对过包里的许可文件） */
export const LICENSE_OVERRIDES: Readonly<Record<string, string>> = {
    // package.json 没写 license，包里的 license 文件是 MIT
    khroma: 'MIT',
};

/** css-render 仓库的 LICENSE（github.com/07akioni/css-render），npm 上的几个包都没带 */
const CSS_RENDER = `MIT License

Copyright (c) 2020 07akioni

${MIT}`;

/** 包里没有许可文件的：用上游仓库的许可全文 */
export const LICENSE_TEXTS: Readonly<Record<string, string>> = {
    // 图标数据；package.json 没写 author，上游的许可文件还带着 Feather 部分的 MIT
    '@iconify-json/lucide': LUCIDE,
    // Naive UI 的样式运行时
    'css-render': CSS_RENDER,
    '@css-render/plugin-bem': CSS_RENDER,
    '@css-render/vue3-ssr': CSS_RENDER,
};

/** 包里没有许可文件、上面也没记的：按 license 补标准条款（前面加上 package.json 的 author 作版权人），别的许可证构建失败 */
export const STANDARD_TEXTS: Readonly<Record<string, string>> = { MIT, ISC };

/** KaTeX 的字体（离线包和网页都打进了 woff2）：按 SIL OFL 1.1 发布，KaTeX 的包里只有代码的 MIT 许可文件 */
const KATEX_FONTS = `KaTeX fonts (KaTeX_*.woff2)

Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),
with Reserved Font Names KaTeX_AMS, KaTeX_Caligraphic, KaTeX_Fraktur, KaTeX_Main,
KaTeX_Math, KaTeX_SansSerif, KaTeX_Script, KaTeX_Size1, KaTeX_Size2, KaTeX_Size3,
KaTeX_Size4 and KaTeX_Typewriter.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://openfontlicense.org

${OFL_1_1}`;

/**
 * elkjs 是 EPL-2.0 或 GPL-3.0-or-later 双许可，我们按 EPL-2.0 用（它的 EPL-2.0 附录 A 把 GPL-3.0-or-later
 * 列为次要许可证）。许可页里中英文各写一句
 */
const ELKJS_CHOICE = `SecureNote 按 EPL-2.0 使用 elkjs（elkjs 以 EPL-2.0 或 GPL-3.0-or-later 发布，任选其一）。
SecureNote uses elkjs under the EPL-2.0 (elkjs is available under the EPL-2.0 or the GPL-3.0-or-later, at your option).`;

/** 包里的许可文件之外要附上的文字，按包名 */
export const EXTRA_NOTICES: Readonly<Record<string, readonly string[]>> = {
    elkjs: [ELKJS_CHOICE],
    katex: [KATEX_FONTS],
};
