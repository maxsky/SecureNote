// 设置 · 分享：所有分享的列表和批量撤销、分享的限额、熔断的状态（docs/12-sharing.md 第 8 节）。
import type { InstanceSettings, InstanceSettingsPatch, Share, ShareBreaker, ShareList } from '@securenote/api-contract';
import { computed, onMounted, reactive, ref } from 'vue';
import { formatDateTime } from '../../../utils/helper/time';
import { useLibraryNav } from '../../notes/core/useLibraryNav';
import { ReauthCancelledError, useReauthGuard } from '../../settings/core/reauth';
import { settingsGateway } from '../../settings/core/settings.gateway';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import { isApiError } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { sharesGateway } from './shares.gateway';
import { SHARE_TEXT } from './texts';
import { currentLocale } from '../../../utils/helper/locale';

/** 这个分区里可以改的数值限额，按界面上的顺序 */
export const SHARE_LIMIT_KEYS = [
    'daily_share_requests',
    'daily_requests_per_share',
    'max_active_shares',
    'share_max_ttl_hours',
    'share_breaker_threshold',
] as const;
export type ShareLimitKey = (typeof SHARE_LIMIT_KEYS)[number];

/** 界面上的一个单位等于接口里的多少：有效期的上限接口存小时，这里按天填 */
const UNITS: Partial<Record<ShareLimitKey, number>> = { share_max_ttl_hours: 24 };
const unitOf = (key: ShareLimitKey) => UNITS[key] ?? 1;

/** 接口的值换成界面上填的。不是整天的（经接口设的）进到整天，免得显示成 0 天 */
export const toShareLimitInput = (key: ShareLimitKey, value: number) => Math.ceil(value / unitOf(key));

/** 改过的限额，换回接口的单位。没动过的不提交，不是整天的原值就不会被悄悄改掉 */
export function changedShareLimits(
    values: Readonly<Record<ShareLimitKey, number | null>>,
    current: Readonly<Record<ShareLimitKey, number>>,
): Partial<Record<ShareLimitKey, number>> {
    const changed: Partial<Record<ShareLimitKey, number>> = {};
    for (const key of SHARE_LIMIT_KEYS) {
        const value = values[key];
        if (value !== null && value !== toShareLimitInput(key, current[key])) {
            changed[key] = Math.round(value) * unitOf(key);
        }
    }
    return changed;
}

export interface ShareRow {
    id: string;
    noteId: string;
    title: string;
    created: string;
    expires: string;
    hasPassword: boolean;
    /** 「有」「无」 */
    passwordLabel: string;
    views: string;
    exhausted: boolean;
    requestsToday: number;
}

const format = new Intl.NumberFormat(currentLocale);

export function toShareRow(share: Share): ShareRow {
    const text = SHARE_TEXT.section;
    return {
        id: share.id,
        noteId: share.note_id,
        title: share.note_title || text.untitled,
        created: formatDateTime(share.created_at),
        expires: formatDateTime(share.expires_at),
        hasPassword: share.has_password,
        passwordLabel: share.has_password ? text.hasPassword : text.noPassword,
        views: text.viewsOf(share.view_count, share.max_views),
        exhausted: share.exhausted,
        requestsToday: share.requests_today,
    };
}

export type BreakerView =
    | { state: 'not_configured' }
    | { state: 'not_ready' }
    | { state: 'ready'; summary: string; threshold: string; held: boolean }
    | { state: 'active'; summary: string };

/** 熔断此刻的状态，写成界面上要显示的样子。 */
export function describeBreaker(breaker: ShareBreaker): BreakerView {
    const text = SHARE_TEXT.section.breaker;
    if (!breaker.configured) return { state: 'not_configured' };
    if (!breaker.ready) return { state: 'not_ready' };
    if (breaker.active) {
        return { state: 'active', summary: text.active(breaker.tripped_at ? formatDateTime(breaker.tripped_at) : '') };
    }
    return {
        state: 'ready',
        summary: text.ready(breaker.host ?? ''),
        threshold: text.threshold(format.format(breaker.share_requests_today), format.format(breaker.threshold)),
        held: breaker.held_today,
    };
}

const cancelled = (error: unknown): boolean => error instanceof ReauthCancelledError;

export function useSharesSection() {
    const text = SHARE_TEXT.section;
    const notify = useNotify();
    const confirm = useConfirm();
    const guard = useReauthGuard();
    const nav = useLibraryNav();
    const instance = useInstanceStore();

    const list = ref<ShareList | null>(null);
    const settings = ref<InstanceSettings | null>(null);
    const breaker = ref<ShareBreaker | null>(null);
    const loading = ref(false);
    const checked = ref<string[]>([]);
    const revoking = ref(false);
    const saving = ref(false);
    const breakerBusy = ref(false);

    const values = reactive<Record<ShareLimitKey, number | null>>({
        daily_share_requests: null,
        daily_requests_per_share: null,
        max_active_shares: null,
        share_max_ttl_hours: null,
        share_breaker_threshold: null,
    });
    const allowMedia = ref(true);

    function fill(next: InstanceSettings): void {
        settings.value = next;
        for (const key of SHARE_LIMIT_KEYS) values[key] = toShareLimitInput(key, next.limits[key]);
        allowMedia.value = next.limits.share_allow_media;
    }

    async function loadShares(): Promise<void> {
        list.value = await sharesGateway.list();
        // 列表变了之后，已经不在列表里的不能还勾着
        const present = new Set(list.value.items.map((share) => share.id));
        checked.value = checked.value.filter((id) => present.has(id));
    }

    async function load(): Promise<void> {
        loading.value = true;
        try {
            const [, nextSettings, nextBreaker] = await Promise.all([
                loadShares(),
                settingsGateway.getSettings(),
                sharesGateway.getBreaker(),
            ]);
            fill(nextSettings);
            breaker.value = nextBreaker;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }
    onMounted(load);

    async function revokeMany(ids: string[], title: string, message: string): Promise<void> {
        if (ids.length === 0 || revoking.value) return;
        if (!(await confirm({ title, message, confirmText: SHARE_TEXT.item.revoke, danger: true }))) return;
        revoking.value = true;
        let done = 0;
        try {
            // 一个一个撤销：撤销是单条的接口，中途失败时前面的已经生效
            for (const id of ids) {
                await sharesGateway.revoke(id);
                done += 1;
            }
            notify.success(ids.length === 1 ? SHARE_TEXT.item.revoked : text.revokedCount(done));
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            revoking.value = false;
            await loadShares().catch(() => undefined);
        }
    }

    async function saveLimits(): Promise<void> {
        const current = settings.value;
        if (saving.value || !current) return;
        const limits: NonNullable<InstanceSettingsPatch['limits']> = changedShareLimits(values, current.limits);
        if (allowMedia.value !== current.limits.share_allow_media) limits.share_allow_media = allowMedia.value;
        if (Object.keys(limits).length === 0) {
            notify.info(SETTINGS_TEXT.limits.unchanged);
            return;
        }
        saving.value = true;
        try {
            fill(await guard(() => settingsGateway.patchSettings({ limits })));
            notify.success(SETTINGS_TEXT.saved);
            // 预算从 0 调上来（或者调成 0）会改变「有没有分享这项能力」，别处的入口跟着变
            await Promise.all([instance.load(), sharesGateway.getBreaker().then((next) => (breaker.value = next))]);
        } catch (error) {
            if (cancelled(error)) return;
            const outOfRange = isApiError(error) && 'violations' in error.details;
            notify.error(outOfRange ? SETTINGS_TEXT.limits.invalid : describeCommonError(error));
        } finally {
            saving.value = false;
        }
    }

    async function changeBreaker(action: () => Promise<ShareBreaker>, done: string): Promise<void> {
        if (breakerBusy.value) return;
        breakerBusy.value = true;
        try {
            breaker.value = await guard(action);
            notify.success(done);
        } catch (error) {
            if (cancelled(error)) return;
            notify.error(
                isApiError(error) && (error.code === 'edge_api_failed' || error.code === 'invalid_request')
                    ? text.breaker.apiFailed(error.message)
                    : describeCommonError(error),
            );
        } finally {
            breakerBusy.value = false;
        }
    }

    return {
        text,
        loading,
        loaded: computed(() => list.value !== null && settings.value !== null),
        refresh: load,
        /** 「分享页每日请求预算」是 0：分享处于停用状态 */
        disabled: computed(() => settings.value?.limits.daily_share_requests === 0),
        rows: computed(() => (list.value?.items ?? []).map(toShareRow)),
        countLabel: computed(() => (list.value ? text.count(list.value.active, list.value.max_active) : '')),
        checked,
        revoking,
        revoke: (id: string) => revokeMany([id], SHARE_TEXT.item.revokeTitle, SHARE_TEXT.item.revokeMessage),
        revokeChecked: () =>
            revokeMany([...checked.value], text.revokeSelectedTitle, text.revokeSelectedMessage(checked.value.length)),
        openNote: (id: string) => nav.openNote(id),
        fields: computed(() =>
            SHARE_LIMIT_KEYS.map((key) => {
                const range = settings.value?.ranges[key];
                const min = toShareLimitInput(key, range?.min ?? 0);
                const max = Math.floor((range?.max ?? 0) / unitOf(key));
                return {
                    key,
                    label: text.labels[key],
                    hint: [text.hints[key], text.range(format.format(min), format.format(max))]
                        .filter(Boolean)
                        .join(' '),
                    min,
                    max,
                };
            }),
        ),
        values,
        allowMedia,
        saving,
        saveLimits,
        breaker: computed(() => (breaker.value ? describeBreaker(breaker.value) : null)),
        breakerError: computed(() => {
            const current = breaker.value;
            if (!current?.last_error) return '';
            return text.breaker.lastError(
                current.last_error_at ? formatDateTime(current.last_error_at) : '',
                current.last_error,
            );
        }),
        breakerBusy,
        initBreaker: () => changeBreaker(() => sharesGateway.initBreaker(), text.breaker.initialized),
        liftBreaker: async () => {
            const ok = await confirm({
                title: text.breaker.liftTitle,
                message: text.breaker.liftMessage,
                confirmText: text.breaker.lift,
            });
            if (ok) await changeBreaker(() => sharesGateway.liftBreaker(), text.breaker.lifted);
        },
    };
}
