// 软件的协议和源代码的地址：设置 · 关于、分享页底部用。
//
// SecureNote 用 GNU AGPL 第 3 版或更新版本（AGPL-3.0-or-later）发布。AGPL 要求：改过之后通过网络给别人用，
// 要让这些用户（包括打开分享页的访客）能拿到改过的源代码。所以界面上始终给出源代码的链接。
// 地址取自仓库根目录 package.json 的 repository，构建时注入（nuxt.config.ts 的 vite.define、build/source-url.ts）；
// 改过的人把 repository 换成自己的仓库地址，链接就跟着变。
import { pickLocale } from '../../../utils/helper/locale';

// 单元测试不经过构建，所以它可能不存在
declare const __SOURCE_URL__: string | null | undefined;

/** 源代码的地址。取不到时为 null，界面上不显示链接。 */
export const SOURCE_URL: string | null =
    typeof __SOURCE_URL__ === 'string' && __SOURCE_URL__ !== '' ? __SOURCE_URL__ : null;

export const LICENSE = {
    /** SPDX 标识 */
    id: 'AGPL-3.0-or-later',
    name: pickLocale({
        'zh-CN': 'GNU Affero 通用公共许可证第 3 版或更新版本',
        en: 'GNU Affero General Public License v3.0 or later',
    }),
    url: 'https://www.gnu.org/licenses/agpl-3.0.html',
} as const;

/** 官网的帮助，按界面语言 */
export const HELP_URL = pickLocale({
    'zh-CN': 'https://securenote.maxsky.cc/zh/help/',
    en: 'https://securenote.maxsky.cc/help/',
});

/** 帮助里的一篇，slug 见 apps/site/app/utils/help.ts。anchor 是其中一节的锚点，中英文不同 */
export const helpArticle = (slug: string, anchor?: string): string =>
    `${HELP_URL}${slug}/${anchor ? `#${anchor}` : ''}`;
