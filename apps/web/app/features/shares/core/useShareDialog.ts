// 笔记的分享面板：创建分享、看这篇笔记已有的分享、复制链接、撤销（docs/12-sharing.md 第 8 节）。
import type { Share } from '@securenote/api-contract';
import { useClipboard } from '@vueuse/core';
import { computed, reactive, type Ref, ref } from 'vue';
import { formatDateTime } from '../../../utils/helper/time';
import { settingsGateway } from '../../settings/core/settings.gateway';
import { isApiError } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { defaultShareForm, describeHours, type ShareForm, toShareRequest, TTL_PRESETS } from './share-form';
import { sharesGateway } from './shares.gateway';
import { SHARE_TEXT } from './texts';

export interface ShareItem {
    id: string;
    /** 一行说明：什么时候到期、有没有密码、访问了多少次 */
    summary: string;
    exhausted: boolean;
}

/** 列表里一条分享的说明。 */
export function describeShare(share: Share): string {
    const text = SHARE_TEXT.item;
    return [
        text.expires(formatDateTime(share.expires_at)),
        share.has_password ? text.password : text.noPassword,
        share.exhausted ? text.exhausted : text.views(share.view_count, share.max_views),
    ].join(' · ');
}

/** 把创建分享时的失败说成人话。 */
export function describeShareError(error: unknown): string {
    const text = SHARE_TEXT.errors;
    if (isApiError(error)) {
        if (error.code === 'too_many_shares') return text.tooMany(Number(error.details.max ?? 0));
        if (error.code === 'shares_disabled') return text.disabled;
        if (error.code === 'invalid_request' && typeof error.details.max_hours === 'number') {
            return text.ttlTooLong(describeHours(error.details.max_hours));
        }
        if (error.code === 'invalid_request' && error.status === 400 && !('issues' in error.details)) {
            return text.inTrash;
        }
    }
    return describeCommonError(error);
}

export function useShareDialog(noteId: Ref<string | null>, noteTitle: Ref<string>) {
    const text = SHARE_TEXT;
    const notify = useNotify();
    const confirm = useConfirm();
    const clipboard = useClipboard({ legacy: true });

    const dialog = reactive({ show: false, loading: false, creating: false });
    const form = reactive<ShareForm>(defaultShareForm());
    const formError = ref<string | null>(null);
    /** 刚创建的分享。完整的链接只在这里出现一次，关掉对话框就没有了 */
    const created = ref<{ id: string; url: string; hasPassword: boolean } | null>(null);
    const shares = ref<Share[]>([]);
    /** 设置里的「分享最长有效期」。读不到时为 null，由服务端把关 */
    const maxTtlHours = ref<number | null>(null);

    async function refresh(): Promise<void> {
        const id = noteId.value;
        if (!id) return;
        shares.value = (await sharesGateway.list(id)).items;
    }

    async function open(): Promise<void> {
        if (!noteId.value) return;
        Object.assign(form, defaultShareForm());
        formError.value = null;
        created.value = null;
        shares.value = [];
        Object.assign(dialog, { show: true, loading: true });
        try {
            const [, settings] = await Promise.all([refresh(), settingsGateway.getSettings().catch(() => null)]);
            maxTtlHours.value = settings?.limits.share_max_ttl_hours ?? null;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            dialog.loading = false;
        }
    }

    function close(): void {
        dialog.show = false;
        // 链接和密码都不留在内存里
        created.value = null;
        form.password = '';
    }

    async function create(): Promise<void> {
        const id = noteId.value;
        if (!id || dialog.creating) return;
        const request = toShareRequest(form, maxTtlHours.value);
        if (!request.ok) {
            formError.value = request.message;
            return;
        }
        formError.value = null;
        dialog.creating = true;
        try {
            const result = await sharesGateway.create(id, request.body);
            created.value = { id: result.share.id, url: result.url, hasPassword: result.share.has_password };
            form.password = '';
            await refresh();
        } catch (error) {
            formError.value = describeShareError(error);
        } finally {
            dialog.creating = false;
        }
    }

    async function copy(): Promise<void> {
        if (!created.value) return;
        try {
            await clipboard.copy(created.value.url);
            notify.success(text.dialog.copied);
        } catch {
            notify.error(text.dialog.copyFailed);
        }
    }

    async function revoke(id: string): Promise<void> {
        const ok = await confirm({
            title: text.item.revokeTitle,
            message: text.item.revokeMessage,
            confirmText: text.item.revoke,
            danger: true,
        });
        if (!ok) return;
        try {
            await sharesGateway.revoke(id);
            if (created.value?.id === id) created.value = null;
            notify.success(text.item.revoked);
            await refresh();
        } catch (error) {
            notify.error(describeCommonError(error));
        }
    }

    return {
        text,
        dialog,
        title: computed(() => text.dialog.title(noteTitle.value || text.dialog.untitled)),
        form,
        formError,
        /** 快捷选项。超过「分享最长有效期」的不列出 */
        presets: computed(() => [
            ...TTL_PRESETS.filter((preset) => maxTtlHours.value === null || preset.hours <= maxTtlHours.value).map(
                (preset) => ({ value: preset.key, label: text.dialog.presets[preset.key] }),
            ),
            { value: 'custom' as const, label: text.dialog.presets.custom },
        ]),
        ttlHint: computed(() =>
            maxTtlHours.value === null ? '' : text.dialog.ttlMax(describeHours(maxTtlHours.value)),
        ),
        created,
        items: computed<ShareItem[]>(() =>
            shares.value.map((share) => ({ id: share.id, summary: describeShare(share), exhausted: share.exhausted })),
        ),
        open,
        close,
        create,
        copy,
        revoke,
    };
}
