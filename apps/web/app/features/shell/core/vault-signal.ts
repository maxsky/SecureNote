// 「服务端说私密笔记本没有解锁」这件事的转接处。
//
// 任何一个接口都可能返回 423 vault_locked（解锁态在服务端过期了），所以它由接口错误的统一处理发现
// （api-guard.ts）；而怎么上锁是私密笔记本自己的事（features/vault/core）。
// 两头都只认识这里：外壳不用引用私密笔记本的代码，首屏也就不会带上它。
type Listener = () => void;

const listeners = new Set<Listener>();

/** 私密笔记本登记：服务端已经上锁时要做什么。返回取消登记的函数。 */
export function onVaultLockedByServer(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** 由接口错误的统一处理调用。没有人登记时（还没进过私密笔记本）什么都不做。 */
export function signalVaultLocked(): void {
    for (const listener of listeners) listener();
}
