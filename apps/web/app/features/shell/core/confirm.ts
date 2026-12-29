// 统一的确认框（docs/14-web-client.md 第 3.5 节）。
//
// 与 useNotify() 是同一种做法：core/ 里的代码只调用 useConfirm()，
// 两个实现分别包装 Naive UI 和 Vant 的对话框，由各自界面的根组件注入。
import { inject, type InjectionKey, provide } from 'vue';
import { pickLocale } from '../../../utils/helper/locale';

export interface ConfirmOptions {
    title: string;
    message: string;
    /** 确认按钮的文字，默认「确定」 */
    confirmText?: string;
    /** 取消按钮的文字，默认「取消」 */
    cancelText?: string;
    /** 这是一个不可撤销的操作（例如彻底删除），界面用警示的样式 */
    danger?: boolean;
}

/** 弹出确认框。用户确认返回 true；取消、关闭、点遮罩都返回 false。 */
export type Confirmer = (options: ConfirmOptions) => Promise<boolean>;

export const CONFIRM_DEFAULTS = pickLocale({
    'zh-CN': { confirmText: '确定', cancelText: '取消' },
    en: { confirmText: 'OK', cancelText: 'Cancel' },
});

const CONFIRMER_KEY: InjectionKey<Confirmer> = Symbol('securenote:confirmer');

/** 由界面的根组件调用，注入这套界面的确认框实现。 */
export function provideConfirmer(confirmer: Confirmer): void {
    provide(CONFIRMER_KEY, confirmer);
}

export function useConfirm(): Confirmer {
    const confirmer = inject(CONFIRMER_KEY, null);
    if (!confirmer) throw new Error('useConfirm() must be called inside the app root');
    return confirmer;
}
