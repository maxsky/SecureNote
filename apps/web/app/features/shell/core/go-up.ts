// 移动端导航栏的「返回」：回到上一级（docs/14-web-client.md 第 4.2 节）。
import type { RouteLocationRaw, Router } from 'vue-router';

/**
 * 浏览器历史里的上一个就是上一级时后退一步，和系统的返回手势一致；
 * 直接打开的链接（或者是从别处跳进来的）没有这样的上一个，就换成上一级的地址，不往历史里多加一条。
 */
export async function goUp(router: Router, parent: RouteLocationRaw): Promise<void> {
    const target = router.resolve(parent);
    const back = router.options.history.state.back;
    if (typeof back === 'string' && back === target.fullPath) router.back();
    else await router.replace(target);
}
