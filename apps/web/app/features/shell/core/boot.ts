// 启动流程的前半段：读实例信息，再读当前会话（docs/14-web-client.md 第 8 节）。
import { useSessionStore } from '../../auth/core/session.store';
import { useInstanceStore } from './instance.store';
import { describeCommonError } from './texts';

let booting: Promise<void> | null = null;

async function boot(): Promise<void> {
    const instance = useInstanceStore();
    const session = useSessionStore();
    try {
        const meta = await instance.load();
        // 未认领时没有会话可查。从非规范源进来时也不查：服务端会拒绝，而且页面马上要跳走
        const onCanonicalOrigin = !meta.canonical_origin || meta.canonical_origin === window.location.origin;
        if (meta.claimed && (onCanonicalOrigin || import.meta.dev)) await session.load();
        instance.bootError = null;
    } catch (error) {
        instance.bootError = describeCommonError(error);
    }
}

/**
 * 保证启动流程已经跑完。整个应用只跑一次，之后的调用直接返回。
 * 它不会抛出异常：失败的原因记在实例信息的 bootError 里，由界面的根组件显示。
 */
export function ensureBooted(): Promise<void> {
    booting ??= boot();
    return booting;
}

/** 启动失败后重试：重新加载页面，从头再来。 */
export function retryBoot(): void {
    window.location.reload();
}
