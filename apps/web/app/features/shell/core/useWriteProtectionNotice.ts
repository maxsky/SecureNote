// 暂停保存的提示：写保护（docs/03-quota-budget.md 第 7.3 节）和 Cloudflare 的 D1 额度用完（第 6 节）。
//
// 写保护：每日写入预算用完后，服务端拒绝数据写入，读取照常，次日 UTC 零点恢复，可以去设置里调高预算。
// D1 额度用完：Cloudflare 免费计划的数据库每日额度用完，查询都会失败，同样在 UTC 零点恢复，主人改不了。
// 两种情况下改动都先留在本机的草稿里。主界面据此显示一条提示，告诉主人还要等多久。
import { useIntervalFn, useNow } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { formatWaitDuration } from '../../../utils/helper/duration';
import { useInstanceStore } from './instance.store';
import { SHELL_TEXT } from './texts';

export function useWriteProtectionNotice() {
    const { writeProtectedUntil, quotaExhaustedUntil } = storeToRefs(useInstanceStore());
    // 剩余时间按分钟显示，半分钟更新一次足够
    const now = useNow({ scheduler: (update) => useIntervalFn(update, 30_000) });

    const secondsUntil = (until: number | null): number =>
        until === null ? 0 : Math.max(0, Math.ceil((until - now.value.getTime()) / 1000));

    /** D1 的额度用完优先：它连读取也可能停了，主人在设置里也改不了 */
    const reason = computed(() =>
        secondsUntil(quotaExhaustedUntil.value) > 0
            ? 'quota_exhausted'
            : secondsUntil(writeProtectedUntil.value) > 0
              ? 'write_protected'
              : null,
    );
    const active = computed(() => reason.value !== null);
    const texts = computed(() =>
        reason.value === 'quota_exhausted' ? SHELL_TEXT.quotaExhausted : SHELL_TEXT.writeProtection,
    );
    const label = computed(() => {
        const until = reason.value === 'quota_exhausted' ? quotaExhaustedUntil.value : writeProtectedUntil.value;
        return texts.value.label(formatWaitDuration(secondsUntil(until)));
    });
    const detail = computed(() => texts.value.detail);

    return { active, reason, label, detail };
}
