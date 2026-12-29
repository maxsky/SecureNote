// 普通区里去私密笔记本的入口：桌面在左栏下方，移动端在笔记首页导航栏的左边（带钥匙孔的盾牌）。
//
// 这里只判断实例有没有这项能力、负责跳转，不引用私密笔记本的任何代码：
// 它的状态、加密包都是进了那个页面之后才加载的，普通区的首屏不用为它多下载东西。
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useInstanceStore } from './instance.store';
import { ROUTE } from './navigation';
import { SHELL_TEXT } from './texts';

export function useVaultEntry() {
    const instance = useInstanceStore();
    const router = useRouter();
    return {
        text: SHELL_TEXT.vault,
        /** 实例的能力里没有 vault 时，整个入口都不显示 */
        available: computed(() => instance.hasCapability('vault')),
        open: () => router.push({ name: ROUTE.vault }),
    };
}
