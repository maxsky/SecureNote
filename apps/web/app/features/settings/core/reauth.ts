// 再次验证（docs/07-auth.md 第 6 节）。
//
// 吊销会话、改密码、改限额这类敏感操作，要求最近 5 分钟内验证过主密码。
// 做法是「先直接做，被服务端告知需要再次验证时才问」：刚登录不久的话，用户不会被多问一次。
import { inject, type InjectionKey, provide, reactive } from 'vue';
import { isApiError, isWrongSecret } from '../../shell/core/api';
import { SETTINGS_TEXT } from './texts';

/** 用户在再次验证的对话框里点了取消。 */
export class ReauthCancelledError extends Error {
    constructor() {
        super('Re-authentication cancelled');
        this.name = 'ReauthCancelledError';
    }
}

/**
 * 执行一个可能需要再次验证的操作：服务端要求再次验证时，调用 prompt（弹出对话框，验证成功后才返回），
 * 然后把操作重做一次。别的错误原样抛出；用户取消时抛出 ReauthCancelledError。
 */
export async function withReauth<T>(action: () => Promise<T>, prompt: () => Promise<void>): Promise<T> {
    try {
        return await action();
    } catch (error) {
        if (!isApiError(error) || error.code !== 'reauth_required') throw error;
    }
    await prompt();
    return action();
}

export type ReauthGuard = <T>(action: () => Promise<T>) => Promise<T>;

export interface ReauthDialogState {
    show: boolean;
    password: string;
    error: string | null;
    submitting: boolean;
    /** 除了主密码之外的另一种验证办法（Passkey）。没有时对话框里只有主密码 */
    alternative?: { label: string; run(): void } | null;
}

interface ReauthDeps {
    /** 用主密码向服务端再次验证。密码不对时抛出错误 */
    verify(password: string): Promise<void>;
    describeError(error: unknown): string;
}

/** 再次验证的对话框的状态，以及带着它的 guard。由设置页创建一次，各个分区共用。 */
export function createReauth(deps: ReauthDeps) {
    const dialog = reactive<ReauthDialogState>({ show: false, password: '', error: null, submitting: false });
    let pending: { resolve: () => void; reject: (error: Error) => void } | null = null;

    const prompt = (): Promise<void> =>
        new Promise<void>((resolve, reject) => {
            // 同时只有一个对话框。前一个还没结束时又来一个，前一个按取消处理
            pending?.reject(new ReauthCancelledError());
            pending = { resolve, reject };
            Object.assign(dialog, { show: true, password: '', error: null, submitting: false });
        });

    /**
     * 用给定的办法完成验证，成功后关掉对话框，让等着的操作继续。
     * 主密码走 submit；Passkey 把它自己的流程传进来。verify 返回 false 表示用户自己取消了，不算失败。
     */
    async function submitWith(verify: () => Promise<boolean | void>): Promise<void> {
        if (dialog.submitting || !pending) return;
        dialog.submitting = true;
        dialog.error = null;
        try {
            if ((await verify()) === false) return;
            const done = pending;
            pending = null;
            Object.assign(dialog, { show: false, password: '' });
            done.resolve();
        } catch (error) {
            dialog.error = deps.describeError(error);
            // 密码不对、被锁定时清空重新输；断网、服务器出错时留着
            if (isWrongSecret(error)) dialog.password = '';
        } finally {
            dialog.submitting = false;
        }
    }

    async function submit(): Promise<void> {
        // 和锁屏一样，空着不提交：空密码也要跑一次派生，服务端还会记一次失败（和锁屏解锁共用同一个计数）。口令不裁剪空白
        if (dialog.password === '') {
            dialog.error = SETTINGS_TEXT.reauth.passwordRequired;
            return;
        }
        await submitWith(() => deps.verify(dialog.password));
    }

    function cancel(): void {
        const cancelled = pending;
        pending = null;
        Object.assign(dialog, { show: false, password: '', error: null });
        cancelled?.reject(new ReauthCancelledError());
    }

    const guard: ReauthGuard = (action) => withReauth(action, prompt);
    /** 不管最近有没有验证过，都弹出对话框要求验证一次（打开调试模式时用）。取消时抛出 ReauthCancelledError */
    const ask = (): Promise<void> => prompt();
    return { dialog, submit, submitWith, cancel, guard, ask };
}

const REAUTH_KEY: InjectionKey<ReauthGuard> = Symbol('securenote:reauth');
const REAUTH_ASK_KEY: InjectionKey<() => Promise<void>> = Symbol('securenote:reauth-ask');

export function provideReauthGuard(guard: ReauthGuard, ask?: () => Promise<void>): void {
    provide(REAUTH_KEY, guard);
    if (ask) provide(REAUTH_ASK_KEY, ask);
}

/** 一定要验证一次（不看最近有没有验证过）。只能在设置页的后代里调用 */
export function useReauthAsk(): () => Promise<void> {
    const ask = inject(REAUTH_ASK_KEY, null);
    if (!ask) throw new Error('useReauthAsk() must be called inside the settings page');
    return ask;
}

export function useReauthGuard(): ReauthGuard {
    const guard = inject(REAUTH_KEY, null);
    if (!guard) throw new Error('useReauthGuard() must be called inside the settings page');
    return guard;
}
