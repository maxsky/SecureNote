// 「要锁屏了」这件事的转接处（docs/07-auth.md 第 6.1 节）。
//
// 锁屏由 features/lock 发起；锁屏之前私密笔记本要先上锁（先保存、再丢掉钥匙），这是 features/vault 自己的事。
// 两头都只认识这里，外壳不用引用私密笔记本的代码。
type Listener = () => Promise<void>;

const listeners = new Set<Listener>();

/** 登记：锁屏之前要做什么。返回取消登记的函数。 */
export function onBeforeScreenLock(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** 锁屏之前调用。某一个出错不影响别的，也不阻止锁屏。 */
export async function runBeforeScreenLock(): Promise<void> {
    await Promise.all([...listeners].map((listener) => listener().catch(() => undefined)));
}
