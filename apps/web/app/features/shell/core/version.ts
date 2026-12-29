// 前端构建版本与服务端版本的比较（docs/14-web-client.md 第 8 节）。
//
// 页面不做长期缓存，正常情况下两者一致。不一致通常是：部署新版本时这个标签页还开着，
// 或者部署正进行到一半。这时提示刷新一次即可。

// 构建时由 Vite 注入（nuxt.config.ts 的 vite.define），取自仓库根目录 package.json 的版本号。
// 单元测试不经过这一步，所以它可能不存在。
declare const __APP_VERSION__: string | undefined;

/** 这份前端代码的构建版本。取不到时为 null，此时不做版本比较。 */
export const CLIENT_VERSION: string | null = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : null;

/**
 * 是否应该提示刷新。
 * `acknowledged` 是用户上一次为它刷新过（或点了「稍后」）的那个服务端版本：
 * 刷新之后仍然不一致时不再重复提示，避免陷入「提示 → 刷新 → 又提示」的循环。
 */
export function shouldPromptReload(
    serverVersion: string | null | undefined,
    clientVersion: string | null,
    acknowledged: string | null,
): boolean {
    if (!serverVersion || !clientVersion) return false;
    return serverVersion !== clientVersion && serverVersion !== acknowledged;
}
