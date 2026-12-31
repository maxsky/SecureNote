// 设置 · 附件存储的上半部分：存储从哪里来、总开关、在这里填 R2 的访问密钥（docs/11-attachments.md 第 0 节）。
//
// 存储有两种来源：部署配置里的 R2 绑定（部署时账号开通了 R2 就自动带上），或者在这里填的一套 R2 访问密钥。
// 填密钥时服务端当场写入、读回、删除一个测试文件，都成功才保存。开关、填密钥、删除密钥都要求最近再次验证过身份。
import type { StorageStatus } from '@securenote/api-contract';
import { computed, onMounted, reactive, ref } from 'vue';
import { api, isApiError, unwrap } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { regionName } from '../../shell/core/region';
import { describeCommonError } from '../../shell/core/texts';
import { ReauthCancelledError, useReauthGuard } from './reauth';
import { SETTINGS_TEXT } from './texts';

const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** 账号 ID 一栏也接受整个 S3 API 地址（R2 的设置页上显示的就是它），从里面取出账号 ID */
export function normalizeAccountId(input: string): string {
    const value = input.trim().toLowerCase();
    const fromUrl = /^(?:https?:\/\/)?([0-9a-f]{32})(?:\.[a-z]+)?\.r2\.cloudflarestorage\.com/.exec(value);
    return fromUrl ? fromUrl[1]! : value;
}

/** @param onChange 来源或开关变了之后调用：用量和限额要跟着重新加载 */
export function useStorageSource(onChange: () => void | Promise<void>) {
    const text = SETTINGS_TEXT.storage;
    const guard = useReauthGuard();
    const notify = useNotify();
    const confirm = useConfirm();
    const instance = useInstanceStore();

    const status = ref<StorageStatus | null>(null);
    const loadError = ref<string | null>(null);
    const form = reactive({ accountId: '', bucket: '', accessKeyId: '', secretAccessKey: '' });
    const busy = ref(false);
    const switching = ref(false);
    const error = ref<string | null>(null);
    /** 已经填过密钥时，点了「换一套密钥」才显示表单 */
    const editing = ref(false);

    async function load(): Promise<void> {
        loadError.value = null;
        try {
            status.value = await unwrap(api.GET('/api/v1/instance/storage'));
        } catch (cause) {
            loadError.value = describeCommonError(cause);
        }
    }
    onMounted(() => void load());

    /** 状态变了：能力（上传入口、备份）跟着变，用量也要重新加载 */
    async function changed(next: StorageStatus | null): Promise<void> {
        if (next) status.value = next;
        else await load();
        await Promise.all([instance.load().catch(() => undefined), onChange()]);
    }

    function describe(cause: unknown): string {
        if (isApiError(cause)) {
            if (cause.code === 'invalid_request') return text.badFormat;
            if (cause.code === 'storage_check_failed') {
                const reason = cause.details.reason;
                if (reason === 'credentials' || reason === 'bucket' || reason === 'permission') {
                    return text.failed[reason];
                }
                return text.failed.other(String(cause.details.code ?? cause.details.status ?? ''));
            }
            if (cause.code === 'storage_unreachable') return text.unreachable;
            if (cause.code === 'conflict') return text.bindingPresent;
        }
        return describeCommonError(cause);
    }

    async function submit(): Promise<void> {
        if (busy.value) return;
        error.value = null;
        const body = {
            account_id: normalizeAccountId(form.accountId),
            bucket: form.bucket.trim(),
            access_key_id: form.accessKeyId.trim(),
            secret_access_key: form.secretAccessKey.trim(),
        };
        if (Object.values(body).some((value) => value === '')) {
            error.value = text.required;
            return;
        }
        if (!ACCOUNT_ID.test(body.account_id)) {
            error.value = text.badAccountId;
            return;
        }
        if (!BUCKET.test(body.bucket)) {
            error.value = text.badBucket;
            return;
        }
        busy.value = true;
        try {
            const next = await guard(() => unwrap(api.PUT('/api/v1/instance/storage/s3', { body })));
            Object.assign(form, { accountId: '', bucket: '', accessKeyId: '', secretAccessKey: '' });
            editing.value = false;
            notify.success(text.enabled);
            await changed(next);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) error.value = describe(cause);
        } finally {
            busy.value = false;
        }
    }

    async function setEnabled(enabled: boolean): Promise<void> {
        if (switching.value) return;
        if (!enabled) {
            const agreed = await confirm({
                title: text.source.pauseTitle,
                message: text.source.pauseMessage,
                confirmText: text.source.pause,
                danger: true,
            });
            if (!agreed) return;
        }
        switching.value = true;
        try {
            const next = await guard(() => unwrap(api.PATCH('/api/v1/instance/storage', { body: { enabled } })));
            notify.success(enabled ? text.source.resumed : text.source.paused);
            await changed(next);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) notify.error(describeCommonError(cause));
        } finally {
            switching.value = false;
        }
    }

    async function remove(): Promise<void> {
        const agreed = await confirm({
            title: text.source.removeTitle,
            message: text.source.removeMessage,
            confirmText: text.source.remove,
            danger: true,
        });
        if (!agreed) return;
        try {
            await guard(() => unwrap(api.DELETE('/api/v1/instance/storage/s3')));
            notify.success(text.source.removed);
            await changed(null);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) notify.error(describeCommonError(cause));
        }
    }

    function startEditing(): void {
        const s3 = status.value?.s3;
        // 换一套密钥时，账号和存储桶多半不变，先填上
        Object.assign(form, {
            accountId: s3?.account_id ?? '',
            bucket: s3?.bucket ?? '',
            accessKeyId: '',
            secretAccessKey: '',
        });
        error.value = null;
        editing.value = true;
    }

    function cancelEditing(): void {
        editing.value = false;
        error.value = null;
    }

    return {
        text,
        status,
        loadError,
        reload: load,
        /** 说明当前的来源 */
        sourceHint: computed(() => {
            const current = status.value;
            if (current?.source === 'binding') return text.source.binding;
            if (current?.source === 's3' && current.s3) return text.source.s3(current.s3.bucket, current.s3.account_id);
            return '';
        }),
        /** 存储桶所在的区域；不知道时是空的，不显示 */
        regionHint: computed(() => (status.value?.region ? text.source.region(regionName(status.value.region)) : '')),
        /** 没有任何来源，或者正在换密钥：显示填密钥的表单 */
        showForm: computed(() => status.value !== null && (status.value.source === 'none' || editing.value)),
        form,
        busy,
        switching,
        error,
        editing,
        submit,
        setEnabled,
        remove,
        startEditing,
        cancelEditing,
    };
}
