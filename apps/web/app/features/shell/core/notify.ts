// 统一的消息提示（docs/14-web-client.md 第 3.5 节）。
//
// core/ 里的代码只调用 useNotify()。它有两个实现，分别包装 Naive UI 和 Vant 的提示组件，
// 由各自界面的根组件在启动时注入。
import { inject, type InjectionKey, provide } from 'vue';

export interface Notifier {
    success(message: string): void;
    error(message: string): void;
    info(message: string): void;
}

const NOTIFIER_KEY: InjectionKey<Notifier> = Symbol('securenote:notifier');

/** 由界面的根组件调用，注入这套界面的提示实现。 */
export function provideNotifier(notifier: Notifier): void {
    provide(NOTIFIER_KEY, notifier);
}

export function useNotify(): Notifier {
    const notifier = inject(NOTIFIER_KEY, null);
    if (!notifier) throw new Error('useNotify() must be called inside the app root');
    return notifier;
}
