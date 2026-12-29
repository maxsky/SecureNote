// useConfirm() 的移动实现：包装 Vant 的对话框。
import { showConfirmDialog } from 'vant';
// 函数式调用不经过模板，组件的样式不会被自动引入，要在这里手动引入
import 'vant/es/dialog/style';
import { CONFIRM_DEFAULTS, type Confirmer } from '../core/confirm';

export function createVantConfirmer(): Confirmer {
    return (options) =>
        showConfirmDialog({
            title: options.title,
            message: options.message,
            confirmButtonText: options.confirmText ?? CONFIRM_DEFAULTS.confirmText,
            cancelButtonText: options.cancelText ?? CONFIRM_DEFAULTS.cancelText,
            confirmButtonColor: options.danger ? 'var(--van-danger-color)' : undefined,
        }).then(
            () => true,
            // 取消和关闭都会让这个 Promise 被拒绝
            () => false,
        );
}
