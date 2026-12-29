// 端到端测试分成几条互不依赖的链，各用一个全新的实例，同时跑（docs/17-testing.md 第 6 节）。
// 每条链是一个 <链>.spec.ts，里面的用例按顺序走，后面的用前面留下的数据。
// e2e/run.mjs 按它起实例，playwright.config.ts 按它定义项目（视口 × 链）。
//
//   shell    认领、登录、登出；Passkey、锁屏、快捷键、导出导入等（account.steps.ts）；分享（share.steps.ts）；
//            邮件通知（notify.steps.ts，桌面的实例配了发信）；最后是响应头、伪造响应的几个界面、首屏体积
//   library  文件夹、笔记、编辑器、离线和草稿、设置、附件、备份（library.steps.ts）
//   vault    私密笔记本（vault.steps.ts、vault-more.steps.ts）；恢复演练另外导入到一个全新的实例
//
// 每条链最后都核对：这条链里没有内容安全策略违规、控制台错误、发往第三方的请求，加载的界面库是这个视口自己的。

/** @typedef {'desktop' | 'mobile'} Viewport */
/** @typedef {'shell' | 'library' | 'vault'} Chain */

/** @type {readonly Viewport[]} */
export const VIEWPORTS = ['desktop', 'mobile'];

/** @type {readonly Chain[]} */
export const CHAINS = ['shell', 'library', 'vault'];

/**
 * 把一条链的实例地址交给 Playwright 的环境变量名，例如 E2E_URL_DESKTOP_LIBRARY
 * @param {Viewport} viewport
 * @param {Chain} chain
 */
export function chainUrlVar(viewport, chain) {
    return `E2E_URL_${viewport.toUpperCase()}_${chain.toUpperCase()}`;
}
