// 私密笔记本的状态（docs/14-web-client.md 第 6 节）。
//
// 这里把几样东西接在一起：门的状态机（vault-controller.ts）、解锁之后内存里的数据源（vault-library.ts）、
// 这个空间的文件夹和笔记的状态（vault-space.ts），以及自动上锁（auto-lock.ts）。
//
// Vault Key 在状态机对象里，不是响应式的状态，也不写进任何存储；界面看到的只有「现在是哪个阶段」。
// 这个 store 第一次被用到（进入私密笔记本或设置里它的分区）时才创建，之后一直在：
// 离开私密笔记本去了普通区，闲置计时、多标签页联动仍然有效。
import { useBroadcastChannel, useDocumentVisibility, useIdle } from '@vueuse/core';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { downloadFile } from '../../attachments/core/attachments.gateway';
import { stopVaultFileWorker } from '../../attachments/core/vault-file-worker';
import { deriveLoginAuthInWorker, deriveVaultKeysInWorker } from '../../auth/core/kdf.client';
import { isMasterPassword } from '../../auth/core/master-password-check';
import { registerZonePort } from '../../notes/core/zone-crossing';
import { passkeysGateway } from '../../passkeys/core/passkeys.gateway';
import { getCredential, isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { useInstanceStore } from '../../shell/core/instance.store';
import { onBeforeScreenLock } from '../../shell/core/lock-signal';
import { onVaultLockedByServer } from '../../shell/core/vault-signal';
import { uuidv7 } from '../../../utils/helper/id';
import {
    AutoLock,
    isLockBroadcast,
    VAULT_CHANNEL,
    VAULT_HIDDEN_MS,
    VAULT_IDLE_MS,
    type VaultBroadcast,
} from './auto-lock';
import { loadVaultCrypto } from './crypto';
import {
    type ActionGuard,
    type CurrentSecret,
    type LockReason,
    type UnlockStage,
    VaultController,
    type VaultPhase,
    type VaultSessionHost,
} from './vault-controller';
import { vaultDraftTable } from './vault-drafts';
import { VaultFiles } from './vault-files';
import { type BrokenItem, VaultLibrary } from './vault-library';
import type { PasskeyTarget } from './vault-passkey';
import {
    currentVaultFiles,
    loadVaultFileCodec,
    setVaultFiles,
    vaultSessionBusy,
    vaultSessionHolds,
} from './vault-session';
import { onVaultSessionEnd, vaultOpenNotes } from './vault-session-end';
import type { PreparedRecovery, PreparedVault } from './vault-setup';
import {
    currentVaultLibrary,
    forgetVaultUiState,
    setVaultLibrary,
    useVaultFoldersStore,
    useVaultLibraryStore,
    useVaultNotesStore,
    vaultSpace,
} from './vault-space';
import { vaultApi, type VaultParams, vaultStreamApi } from './vault.api';

export const useVaultStore = defineStore('vault', () => {
    const instance = useInstanceStore();

    const phase = ref<VaultPhase>('unknown');
    const params = shallowRef<VaultParams | null>(null);
    const lockReason = ref<LockReason | null>(null);
    /** 有没有可以用来解锁的 Passkey */
    const passkeyUnlock = ref(false);
    /** 从解锁界面过来设新的二级密码：设置里那张表单一开始就用恢复密钥 */
    const resetWithRecovery = ref(false);
    /** 解不开的条目 */
    const broken = shallowRef<BrokenItem[]>([]);

    /** 实例有没有私密笔记本这项能力。没有时整个入口都不显示 */
    const capable = computed(() => instance.hasCapability('vault'));

    // 多标签页联动：一个标签页上锁，其它的同时上锁。解锁不联动
    const channel = useBroadcastChannel<VaultBroadcast, VaultBroadcast>({ name: VAULT_CHANNEL });

    const host: VaultSessionHost = {
        async open(keys, crypto) {
            setVaultLibrary(
                new VaultLibrary({
                    api: vaultStreamApi,
                    crypto,
                    keys,
                    onServerLocked: () => void controller.lock('server'),
                    onBrokenChange: (items) => {
                        broken.value = items;
                    },
                }),
            );
            // 私密附件：显示时才下载、解密，解出来的 Blob URL 留到上锁为止
            setVaultFiles(
                new VaultFiles({
                    context: keys,
                    sealed: (id) => currentVaultLibrary()?.sealedAttachment(id) ?? null,
                    refresh: () => vaultSpace.sync.engine().poll(),
                    download: downloadFile,
                    codec: loadVaultFileCodec,
                    createUrl: (blob) => URL.createObjectURL(blob),
                    revokeUrl: (url) => URL.revokeObjectURL(url),
                    setTimer: (callback, ms) => setTimeout(callback, ms),
                    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
                }),
            );
            // 从游标 0 拉取私密流的全部元数据，在内存里解密。拉不下来就不算解锁
            await vaultSpace.sync.engine().start();
        },
        settle: (save) => vaultOpenNotes.closeAll(save),
        close() {
            const library = currentVaultLibrary();
            setVaultLibrary(null);
            library?.close();
            // 解密出来的附件一并丢掉：Blob URL 全部失效
            const files = currentVaultFiles();
            setVaultFiles(null);
            files?.close();
            // 做附件加解密的 Worker 也结束：复制过去的密钥跟着没了，没做完的按「未解锁」失败
            stopVaultFileWorker();
            void vaultSpace.sync.engine().reset();
            useVaultNotesStore().reset();
            useVaultFoldersStore().reset();
            useVaultLibraryStore().reset();
            forgetVaultUiState();
            broken.value = [];
        },
    };

    const controller = new VaultController({
        api: vaultApi,
        loadCrypto: loadVaultCrypto,
        deriveVaultKeys: deriveVaultKeysInWorker,
        instanceId: () => instance.meta?.instance_id ?? null,
        host,
        // 实例和浏览器都支持 Passkey 时才接上。断言用的 challenge 借登录的那个接口
        ...(instance.hasCapability('passkey') && isWebAuthnAvailable()
            ? {
                  passkeys: {
                      assertionOptions: async () => (await passkeysGateway.loginOptions()).options,
                      authenticate: (options, prf) => getCredential(options, prf),
                      markPrf: async (id, capable) => {
                          await passkeysGateway.update(id, { prf_capable: capable });
                      },
                  },
                  newId: uuidv7,
              }
            : {}),
        announceLock: () => channel.post({ type: 'lock', at: Date.now() }),
        onState: (state) => {
            phase.value = state.phase;
            params.value = state.params;
            lockReason.value = state.lockReason;
            passkeyUnlock.value = state.passkeyUnlock;
        },
    });

    // ---------------------------------------------------------------- 自动上锁

    const autoLock = new AutoLock({
        hiddenMs: VAULT_HIDDEN_MS,
        now: () => Date.now(),
        setTimer: (callback, ms) => setTimeout(callback, ms),
        clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
        // 正在做一件中途上锁就会失败的事（传大文件、移动、导出）时，闲置和后台都先不算
        isUnlocked: () => controller.unlocked && !vaultSessionBusy(),
        lock: (reason) => void controller.lock(reason),
    });
    const { idle } = useIdle(VAULT_IDLE_MS);
    watch(idle, (now) => autoLock.idleChanged(now));
    const visibility = useDocumentVisibility();
    watch(visibility, (state) => autoLock.visibilityChanged(state === 'hidden' ? 'hidden' : 'visible'));
    // 那件事做完了：还闲置着就补上这一次上锁；页面还在后台就从现在重新计时
    watch(vaultSessionHolds, (holds) => {
        if (holds > 0) return;
        if (idle.value) autoLock.idleChanged(true);
        else if (visibility.value === 'hidden') {
            autoLock.visibilityChanged('visible');
            autoLock.visibilityChanged('hidden');
        }
    });
    watch(channel.data, (message) => {
        if (!isLockBroadcast(message)) return;
        // 上锁之后再读一次状态：那边也可能是把私密笔记本删除或重建了
        void controller
            .lock('broadcast')
            .then(() => controller.refresh())
            .catch(() => undefined);
    });
    // 服务端返回 423 vault_locked（解锁态在服务端过期了）：本机也回到上锁状态
    onVaultLockedByServer(() => void controller.lock('server'));
    // 登出或会话失效：上锁
    onVaultSessionEnd(() => controller.lock('session'));
    // 锁屏之前先上锁：趁会话还能用，把打开的私密笔记存上
    onBeforeScreenLock(() => controller.lock('manual'));
    // 普通区的「移入私密笔记本」要用到这里的钥匙：把那一半登记过去。接线带着上传和同步，用到时才加载
    registerZonePort({
        // 读 phase（响应式的）而不是 controller.unlocked：界面要跟着解锁、上锁变
        ready: () => phase.value === 'unlocked',
        moveNote: async (id, onProgress) =>
            (await import('./vault-zone-side')).createZonePort(() => controller.unlocked).moveNote(id, onProgress),
        moveFolder: async (id, onProgress) =>
            (await import('./vault-zone-side')).createZonePort(() => controller.unlocked).moveFolder(id, onProgress),
        pending: async () => (await import('./vault-zone-side')).createZonePort(() => controller.unlocked).pending(),
        resume: async (onProgress) =>
            (await import('./vault-zone-side')).createZonePort(() => controller.unlocked).resume(onProgress),
        discard: async () => (await import('./vault-zone-side')).createZonePort(() => controller.unlocked).discard(),
    });

    return {
        phase,
        params,
        lockReason,
        passkeyUnlock,
        broken,
        capable,
        refresh: () => controller.refresh(),
        unlockWithPassword: (password: string, onStage?: (stage: UnlockStage) => void) =>
            controller.unlockWithPassword(password, onStage),
        unlockWithRecoveryKey: (text: string, onStage?: (stage: UnlockStage) => void) =>
            controller.unlockWithRecoveryKey(text, onStage),
        unlockWithPasskey: (onStage?: (stage: UnlockStage) => void) => controller.unlockWithPasskey(onStage),
        addPasskeySlot: (passkey: PasskeyTarget) => controller.addPasskeySlot(passkey),
        lock: (reason: LockReason = 'manual') => controller.lock(reason),
        prepareCreation: (password: string) => controller.prepareCreation(password),
        commitCreation: (prepared: PreparedVault, guard?: ActionGuard) => controller.commitCreation(prepared, guard),
        changePassword: (current: CurrentSecret, newPassword: string) =>
            controller.changePassword(current, newPassword),
        /** 新的二级密码是不是和主密码相同（刷新过页面、用 Passkey 登录的无从比较，算不同） */
        sameAsMaster: (password: string) => isMasterPassword(password, deriveLoginAuthInWorker),
        resetWithRecovery,
        verifyPassword: (password: string) => controller.verifyPassword(password),
        prepareRecovery: () => controller.prepareRecovery(),
        commitRecovery: (currentAuth: string, prepared: PreparedRecovery) =>
            controller.commitRecovery(currentAuth, prepared),
        /** 删除空的私密笔记本。里面还有内容时服务端返回 409 */
        remove: async (guard?: ActionGuard) => {
            await controller.remove(guard);
            await vaultDraftTable.clear().catch(() => undefined);
        },
        /** 重建：清空里面的全部内容，删掉私密笔记本本身。之后可以重新创建 */
        reset: async (guard?: ActionGuard, onProgress?: (left: { notes: number; folders: number }) => void) => {
            await controller.reset(guard, onProgress);
            // 旧的草稿是用旧的钥匙加密的，以后再也解不开
            await vaultDraftTable.clear().catch(() => undefined);
        },
        /** 彻底删除一篇解不开的笔记 */
        purgeBroken: async (id: string) => {
            await currentVaultLibrary()?.purgeBroken(id);
        },
    };
});
