// 自动上锁的规则（docs/07-auth.md 第 7.4 节）：闲置 5 分钟，或者标签页在后台超过 5 分钟。
//
// 这里只有规则本身：「闲置了」「页面到后台了、回来了」由调用方告诉它（vault.store.ts 里接的是
// VueUse 的 useIdle 和 useDocumentVisibility），计时器和时钟也由调用方传入，所以可以单独测试。
import type { LockReason } from './vault-controller';

/** 闲置多久之后上锁，毫秒 */
export const VAULT_IDLE_MS = 5 * 60_000;
/** 标签页在后台多久之后上锁，毫秒 */
export const VAULT_HIDDEN_MS = 5 * 60_000;

export interface AutoLockDeps {
    hiddenMs: number;
    now(): number;
    setTimer(callback: () => void, ms: number): unknown;
    clearTimer(timer: unknown): void;
    /** 现在是不是解锁着。上着锁的时候没有什么可做的 */
    isUnlocked(): boolean;
    lock(reason: LockReason): void;
}

export class AutoLock {
    private hiddenAt: number | null = null;
    private timer: unknown = null;

    constructor(private readonly deps: AutoLockDeps) {}

    /** 有一段时间没有任何键盘、鼠标、触摸操作了（或者又有了）。 */
    idleChanged(idle: boolean): void {
        if (idle && this.deps.isUnlocked()) this.deps.lock('idle');
    }

    /** 标签页到了后台，或者回到了前台。 */
    visibilityChanged(state: 'visible' | 'hidden'): void {
        if (state === 'hidden') {
            if (this.hiddenAt !== null) return;
            this.hiddenAt = this.deps.now();
            this.timer = this.deps.setTimer(() => this.hiddenTooLong(), this.deps.hiddenMs);
            return;
        }
        // 后台标签页的计时器会被浏览器推迟甚至冻结，所以回到前台时按实际过去的时间再判断一次
        const hiddenAt = this.hiddenAt;
        this.clear();
        if (hiddenAt !== null && this.deps.now() - hiddenAt >= this.deps.hiddenMs) this.lockIfUnlocked();
    }

    /** 不再计时（上锁之后，或者不再需要时）。 */
    stop(): void {
        this.clear();
    }

    private hiddenTooLong(): void {
        this.clear();
        this.lockIfUnlocked();
    }

    private lockIfUnlocked(): void {
        if (this.deps.isUnlocked()) this.deps.lock('hidden');
    }

    private clear(): void {
        if (this.timer !== null) this.deps.clearTimer(this.timer);
        this.timer = null;
        this.hiddenAt = null;
    }
}

// ---------------------------------------------------------------- 多标签页联动

/** 标签页之间互相通知用的频道名。 */
export const VAULT_CHANNEL = 'securenote-vault';

/** 只有上锁要联动：一个标签页上锁，其它的同时上锁。解锁不联动，每个标签页各自解锁。 */
export interface VaultBroadcast {
    type: 'lock';
    /** 发出的时间。只为了让每条消息都不一样 */
    at: number;
}

export const isLockBroadcast = (message: unknown): message is VaultBroadcast =>
    typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'lock';
