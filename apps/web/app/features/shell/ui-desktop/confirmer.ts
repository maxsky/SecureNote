// useConfirm() 的桌面实现：包装 Naive UI 的对话框。
import type { DialogApi } from 'naive-ui';
import { h } from 'vue';
import { CONFIRM_DEFAULTS, type Confirmer } from '../core/confirm';

export function createNaiveConfirmer(dialog: DialogApi): Confirmer {
    return (options) =>
        new Promise<boolean>((resolve) => {
            dialog.create({
                type: options.danger ? 'error' : 'warning',
                title: options.title,
                // 消息里的换行（几句话一句一行）照样换行；Vant 的对话框本来就保留换行
                content: () => h('div', { style: 'white-space: pre-line' }, options.message),
                positiveText: options.confirmText ?? CONFIRM_DEFAULTS.confirmText,
                negativeText: options.cancelText ?? CONFIRM_DEFAULTS.cancelText,
                onPositiveClick: () => resolve(true),
                onNegativeClick: () => resolve(false),
                // 点右上角的关闭、点遮罩、按 Esc 都算取消
                onClose: () => resolve(false),
                onMaskClick: () => resolve(false),
                onEsc: () => resolve(false),
            });
        });
}
