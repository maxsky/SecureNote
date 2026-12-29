// 「现在有一件要做完的事，先别自动上锁」（app/features/vault/core/vault-session.ts），
// 以及它和自动上锁规则（auto-lock.ts）配合的方式：vault.store.ts 把「是不是解锁着」接成
// 「解锁着，而且没有正在做的事」，事情做完之后补上闲置期间错过的那一次上锁。
import { describe, expect, it } from 'vitest';
import { AutoLock, VAULT_HIDDEN_MS } from '../app/features/vault/core/auto-lock';
import type { LockReason } from '../app/features/vault/core/vault-controller';
import { keepVaultUnlocked, vaultSessionBusy, vaultSessionHolds } from '../app/features/vault/core/vault-session';

describe('要用到钥匙的长时间操作', () => {
    it('进行期间算「忙」，做完（或者失败）之后不算；可以同时有几件', async () => {
        expect(vaultSessionBusy()).toBe(false);
        let finishFirst!: () => void;
        let failSecond!: (error: Error) => void;
        const first = keepVaultUnlocked(() => new Promise<string>((resolve) => (finishFirst = () => resolve('好了'))));
        const second = keepVaultUnlocked(() => new Promise<void>((_resolve, reject) => (failSecond = reject)));
        expect(vaultSessionHolds.value).toBe(2);
        expect(vaultSessionBusy()).toBe(true);

        finishFirst();
        await expect(first).resolves.toBe('好了');
        expect(vaultSessionBusy()).toBe(true);

        failSecond(new Error('断网'));
        await expect(second).rejects.toThrow('断网');
        expect(vaultSessionHolds.value).toBe(0);
        expect(vaultSessionBusy()).toBe(false);
    });

    it('忙的时候闲置和后台都不上锁；做完之后还闲置着，补上这一次', async () => {
        const locks: LockReason[] = [];
        let now = 0;
        const timers: (() => void)[] = [];
        const autoLock = new AutoLock({
            hiddenMs: VAULT_HIDDEN_MS,
            now: () => now,
            setTimer: (callback) => timers.push(callback),
            clearTimer: () => undefined,
            // vault.store.ts 里就是这样接的
            isUnlocked: () => !vaultSessionBusy(),
            lock: (reason) => void locks.push(reason),
        });

        let finish!: () => void;
        const task = keepVaultUnlocked(() => new Promise<void>((resolve) => (finish = resolve)));
        // 传大文件的时候人走开了：闲置了，页面也到了后台很久
        autoLock.idleChanged(true);
        autoLock.visibilityChanged('hidden');
        now += VAULT_HIDDEN_MS + 1;
        timers.shift()?.();
        autoLock.visibilityChanged('visible');
        expect(locks).toEqual([]);

        finish();
        await task;
        // 做完的那一刻由 vault.store.ts 再问一次：还闲置着就上锁
        autoLock.idleChanged(true);
        expect(locks).toEqual(['idle']);
    });
});
