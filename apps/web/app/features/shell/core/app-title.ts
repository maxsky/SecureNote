// 笔记本的标题：主人可以在设置里改，默认是 SecureNote。显示在界面顶部、登录页和浏览器的标签页上。
// 它在匿名可读的实例信息里，所以登录之前就拿得到。
import { computed, type ComputedRef } from 'vue';
import { useInstanceStore } from './instance.store';

export const DEFAULT_APP_TITLE = 'SecureNote';

export function useAppTitle(): ComputedRef<string> {
    const instance = useInstanceStore();
    return computed(() => instance.meta?.title || DEFAULT_APP_TITLE);
}
