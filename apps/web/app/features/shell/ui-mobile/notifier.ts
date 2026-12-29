// useNotify() 的移动实现：包装 Vant 的轻提示。
import { showToast } from 'vant';
// 函数式调用不经过模板，组件的样式不会被自动引入，要在这里手动引入
import 'vant/es/toast/style';
import type { Notifier } from '../core/notify';

export function createVantNotifier(): Notifier {
    // 只用纯文字的提示，不用带图标的类型：图标统一由 @nuxt/icon 提供，不用 Vant 自带的图标
    const show = (message: string, duration = 2000) => void showToast({ message, duration, wordBreak: 'break-word' });
    return {
        success: (text) => show(text),
        error: (text) => show(text, 4000),
        info: (text) => show(text),
    };
}
