// 设置 · 邮件通知（docs/16-deployment.md 第 5.3 节）：部署里配好了发信没有、通知哪些事、每天最多几封、发测试邮件。
// 发信的地址在部署配置里固定，这里只能看，不能改。改开关和上限要再次验证：偷到会话的人不能悄悄关掉提醒。
import type { NotificationPatch, NotificationStatus } from '@securenote/api-contract';
import { computed, onMounted, reactive, ref } from 'vue';
import { isApiError } from '../../shell/core/api';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { formatDateTime } from '../../../utils/helper/time';
import { ReauthCancelledError, useReauthGuard } from './reauth';
import { settingsGateway } from './settings.gateway';
import { SETTINGS_TEXT } from './texts';

type EventKey = keyof NotificationStatus['events'];

/** 设置里六类事件的顺序：先是要处理的（额度、存储、备份、熔断），再是安全相关的 */
const EVENT_KEYS: readonly EventKey[] = ['budget', 'storage', 'backup', 'share_breaker', 'new_device', 'security'];

export function useNotificationsSection() {
    const text = SETTINGS_TEXT.notifications;
    const notify = useNotify();
    const guard = useReauthGuard();

    const status = ref<NotificationStatus | null>(null);
    const loadError = ref<string | null>(null);
    const form = reactive<{ events: Record<EventKey, boolean>; dailyMax: number | null }>({
        events: Object.fromEntries(EVENT_KEYS.map((key) => [key, true])) as Record<EventKey, boolean>,
        dailyMax: null,
    });
    const saving = ref(false);
    const testing = ref(false);

    function fill(next: NotificationStatus): void {
        status.value = next;
        Object.assign(form.events, next.events);
        form.dailyMax = next.daily_max;
    }

    async function load(): Promise<void> {
        loadError.value = null;
        try {
            fill(await settingsGateway.getNotifications());
        } catch (cause) {
            loadError.value = describeCommonError(cause);
        }
    }
    onMounted(() => void load());

    const events = EVENT_KEYS.map((key) => ({ key, label: text.labels[key], hint: text.hints[key] }));

    /** 今天发了几封；有没发出的也说一句 */
    const today = computed(() => {
        const current = status.value;
        if (!current) return '';
        const sent = text.today(current.today.sent, current.daily_max);
        return current.today.skipped > 0 ? `${sent}${text.skipped(current.today.skipped)}` : sent;
    });

    /** 最近一次没发出去：什么时候、Cloudflare 给的原因（英文） */
    const failure = computed(() => {
        const last = status.value?.last_failure;
        return last ? text.failureDetail(formatDateTime(last.at), last.error) : null;
    });

    async function save(): Promise<void> {
        const current = status.value;
        if (saving.value || !current || form.dailyMax === null) return;
        const patch: NotificationPatch = {};
        const changed = EVENT_KEYS.filter((key) => form.events[key] !== current.events[key]);
        if (changed.length > 0) patch.events = Object.fromEntries(changed.map((key) => [key, form.events[key]]));
        if (form.dailyMax !== current.daily_max) patch.daily_max = form.dailyMax;
        if (Object.keys(patch).length === 0) {
            notify.info(SETTINGS_TEXT.limits.unchanged);
            return;
        }
        saving.value = true;
        try {
            fill(await guard(() => settingsGateway.patchNotifications(patch)));
            notify.success(SETTINGS_TEXT.saved);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) notify.error(describeCommonError(cause));
        } finally {
            saving.value = false;
        }
    }

    async function sendTest(): Promise<void> {
        const to = status.value?.to;
        if (testing.value || !to) return;
        testing.value = true;
        try {
            await settingsGateway.sendTestEmail();
            notify.success(text.testSent(to));
        } catch (cause) {
            if (isApiError(cause) && cause.code === 'email_limit_reached') notify.error(text.testLimited);
            else if (isApiError(cause) && cause.code === 'email_failed') notify.error(text.testFailed(cause.message));
            else notify.error(describeCommonError(cause));
        } finally {
            testing.value = false;
            // 封数和最近一次失败都可能变了
            await load();
        }
    }

    return {
        text,
        status,
        loadError,
        reload: load,
        form,
        events,
        today,
        failure,
        saving,
        save,
        testing,
        sendTest,
    };
}
