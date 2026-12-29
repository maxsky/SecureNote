// 实例信息：是否已认领、规范源、启用的能力（docs/14-web-client.md 第 5.5、8 节）。
import type { Capability, Meta } from '@securenote/api-contract';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { nextUtcMidnight } from '../../../utils/helper/duration';
import { api, unwrap } from './api';

export const useInstanceStore = defineStore('instance', () => {
    const meta = ref<Meta | null>(null);
    /** 启动失败时给用户看的说明。非空时界面只显示错误和重试按钮 */
    const bootError = ref<string | null>(null);
    /** 写保护到什么时候（本机时间的 Unix 毫秒）。null 表示没有处于写保护 */
    const writeProtectedUntil = ref<number | null>(null);
    /**
     * Cloudflare 的 D1 当日额度用完，到什么时候（本机时间的 Unix 毫秒）。null 表示没有用完。
     * 到点自动解除，等着的改动随之重新保存（docs/03-quota-budget.md 第 6 节）
     */
    const quotaExhaustedUntil = ref<number | null>(null);
    let quotaTimer: ReturnType<typeof setTimeout> | null = null;
    /** 接口请求被 Cloudflare Access 拦下了（它的验证过期了）。界面据此提示刷新页面重新验证 */
    const accessRequired = ref(false);

    const claimed = computed(() => meta.value?.claimed ?? false);
    const canonicalOrigin = computed(() => meta.value?.canonical_origin ?? null);

    /** 读取 /api/v1/meta。认领完成后也要再读一次，拿到规范源。 */
    async function load(): Promise<Meta> {
        meta.value = await unwrap(api.GET('/api/v1/meta'));
        // 实例信息里只有状态，没有恢复时间：每日预算在 UTC 零点重置
        if (meta.value.state !== 'write_protected') writeProtectedUntil.value = null;
        else writeProtectedUntil.value ??= nextUtcMidnight(Date.now());
        return meta.value;
    }

    /** 主人刚在设置里改了笔记本的标题：界面上立刻跟着变，不用重新读实例信息。 */
    function setTitle(title: string): void {
        if (meta.value) meta.value = { ...meta.value, title };
    }

    /** 实例是否具备某项能力。界面按它决定显示什么，不能假设任何一项一定存在。 */
    function hasCapability(capability: Capability): boolean {
        return meta.value?.capabilities.includes(capability) ?? false;
    }

    /** 某个写接口被写保护拒绝了。retryAfterSeconds 是服务端给的恢复时间，没有时按 UTC 零点算。 */
    function markWriteProtected(retryAfterSeconds: number | null, now = Date.now()): void {
        writeProtectedUntil.value = retryAfterSeconds === null ? nextUtcMidnight(now) : now + retryAfterSeconds * 1000;
    }

    /** 某个接口报 D1 的额度用完了。retryAfterSeconds 是服务端给的恢复时间，没有时按 UTC 零点算。 */
    function markQuotaExhausted(retryAfterSeconds: number | null, now = Date.now()): void {
        const until = retryAfterSeconds === null ? nextUtcMidnight(now) : now + retryAfterSeconds * 1000;
        quotaExhaustedUntil.value = until;
        if (quotaTimer) clearTimeout(quotaTimer);
        quotaTimer = setTimeout(() => {
            quotaTimer = null;
            quotaExhaustedUntil.value = null;
        }, until - now);
    }

    /** 此刻暂停保存的原因：D1 的额度用完优先于写保护（它连读取也可能停了）。没有暂停时为 null */
    function writesPaused(now = Date.now()): 'write_protected' | 'quota_exhausted' | null {
        if (quotaExhaustedUntil.value !== null && quotaExhaustedUntil.value > now) return 'quota_exhausted';
        if (writeProtectedUntil.value !== null && writeProtectedUntil.value > now) return 'write_protected';
        return null;
    }

    return {
        meta,
        bootError,
        writeProtectedUntil,
        quotaExhaustedUntil,
        accessRequired,
        claimed,
        canonicalOrigin,
        load,
        setTitle,
        hasCapability,
        markWriteProtected,
        markQuotaExhausted,
        writesPaused,
    };
});
