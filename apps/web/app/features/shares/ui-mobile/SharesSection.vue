<!--
    移动端 设置 · 分享：所有分享的列表和批量撤销、分享的限额、熔断的状态。
    桌面的表格在这里是一列可以勾选的条目：笔记的名字点了回到那篇笔记，到期、密码、次数写在下面。
-->
<script setup lang="ts">
import HintCell from '../../settings/ui-mobile/HintCell.vue';
import { computed } from 'vue';
import NumberCell from '../../settings/ui-mobile/NumberCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import SettingsPane from '../../settings/ui-mobile/SettingsPane.vue';
import { SETTINGS_TEXT } from '../../settings/core/texts';
import { SHARE_TEXT } from '../core/texts';
import { useSharesSection } from '../core/useSharesSection';

const itemText = SHARE_TEXT.item;
const {
    text,
    loading,
    loaded,
    refresh,
    disabled,
    rows,
    countLabel,
    checked,
    revoking,
    revoke,
    revokeChecked,
    openNote,
    fields,
    values,
    allowMedia,
    saving,
    saveLimits,
    breaker,
    breakerError,
    breakerBusy,
    initBreaker,
    liftBreaker,
} = useSharesSection();

const allChecked = computed({
    get: () => rows.value.length > 0 && checked.value.length === rows.value.length,
    set: (on: boolean) => (checked.value = on ? rows.value.map((row) => row.id) : []),
});
</script>

<template>
    <SettingsPane :loading="loading && !loaded" test-id="settings-shares">
        <template v-if="loaded">
            <PaneAlert v-if="disabled" tone="warning" data-testid="shares-disabled">{{ text.disabled }}</PaneAlert>

            <van-cell-group inset :title="text.all">
                <van-cell center>
                    <template #title>
                        <van-checkbox
                            v-if="rows.length > 0"
                            v-model="allChecked"
                            shape="square"
                            data-testid="shares-check-all"
                        >
                            <span data-testid="shares-count">{{ countLabel }}</span>
                        </van-checkbox>
                        <span v-else data-testid="shares-count">{{ countLabel }}</span>
                    </template>
                    <template #right-icon>
                        <van-button
                            size="mini"
                            :loading="loading"
                            :aria-label="text.refresh"
                            style="border: none"
                            @click="refresh"
                        >
                            <template #icon><Icon name="lucide:refresh-cw" /></template>
                        </van-button>
                    </template>
                </van-cell>
                <van-cell v-if="rows.length === 0" :title="text.empty" title-style="color: var(--van-text-color-3)" />
                <van-checkbox-group v-else v-model="checked" data-testid="shares-table">
                    <van-cell v-for="row in rows" :key="row.id" data-testid="shares-row">
                        <template #icon>
                            <van-checkbox :name="row.id" shape="square" style="margin-right: 12px" />
                        </template>
                        <template #title>
                            <van-button size="mini" type="primary" plain @click="openNote(row.noteId)">
                                {{ row.title }}
                            </van-button>
                        </template>
                        <template #label>
                            {{ text.expires }} {{ row.expires }} · {{ text.password }} {{ row.passwordLabel }}<br />
                            <span :style="row.exhausted ? 'color: var(--van-text-color-3)' : undefined">
                                {{ text.views }} {{ row.views }}
                            </span>
                            · {{ text.requestsToday }} {{ row.requestsToday }}
                        </template>
                        <template #right-icon>
                            <van-button
                                size="small"
                                type="danger"
                                plain
                                style="margin-left: 12px; align-self: center"
                                @click="revoke(row.id)"
                            >
                                {{ itemText.revoke }}
                            </van-button>
                        </template>
                    </van-cell>
                </van-checkbox-group>
            </van-cell-group>
            <template v-if="rows.length > 0">
                <PaneNote>{{ text.approx }}</PaneNote>
                <van-row justify="center">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="danger"
                            plain
                            :disabled="checked.length === 0"
                            :loading="revoking"
                            data-testid="shares-revoke-selected"
                            @click="revokeChecked"
                        >
                            {{ text.revokeSelected(checked.length) }}
                        </van-button>
                    </van-col>
                </van-row>
            </template>

            <van-form :disabled="saving" @submit="saveLimits">
                <van-cell-group inset :title="text.limits">
                    <NumberCell
                        v-for="field in fields"
                        :key="field.key"
                        v-model="values[field.key]"
                        :title="field.label"
                        :label="field.hint"
                        :min="field.min"
                        :max="field.max"
                        :disabled="saving"
                        :test-id="`limit-${field.key}`"
                    />
                    <van-cell :title="text.labels.share_allow_media" :label="text.hints.share_allow_media" center>
                        <template #right-icon>
                            <van-switch
                                v-model="allowMedia"
                                style="margin-left: 12px; flex: none"
                                data-testid="limit-share_allow_media"
                            />
                        </template>
                    </van-cell>
                </van-cell-group>
                <PaneNote>{{ text.limitsIntro }}</PaneNote>
                <van-row justify="center">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="saving"
                            data-testid="shares-limits-save"
                        >
                            {{ SETTINGS_TEXT.save }}
                        </van-button>
                    </van-col>
                </van-row>
            </van-form>

            <template v-if="breaker">
                <van-cell-group inset :title="text.breaker.title" data-testid="share-breaker">
                    <HintCell :text="text.breaker.intro" />
                    <van-cell v-if="breaker.state === 'not_configured'">
                        <template #title
                            ><span data-testid="breaker-state">{{ text.breaker.notConfigured }}</span></template
                        >
                    </van-cell>
                    <van-cell v-else-if="breaker.state === 'not_ready'" center>
                        <template #title
                            ><span data-testid="breaker-state">{{ text.breaker.notReady }}</span></template
                        >
                        <template #right-icon>
                            <van-button
                                size="small"
                                :loading="breakerBusy"
                                style="margin-left: 12px"
                                data-testid="breaker-init"
                                @click="initBreaker"
                            >
                                {{ text.breaker.init }}
                            </van-button>
                        </template>
                    </van-cell>
                    <van-cell v-else-if="breaker.state === 'active'" center>
                        <template #title>
                            <span style="color: var(--van-warning-color)" data-testid="breaker-state">
                                {{ breaker.summary }}
                            </span>
                        </template>
                        <template #right-icon>
                            <van-button
                                size="small"
                                :loading="breakerBusy"
                                style="margin-left: 12px"
                                data-testid="breaker-lift"
                                @click="liftBreaker"
                            >
                                {{ text.breaker.lift }}
                            </van-button>
                        </template>
                    </van-cell>
                    <van-cell
                        v-else
                        :label="[breaker.threshold, breaker.held ? text.breaker.held : ''].filter(Boolean).join(' ')"
                    >
                        <template #title
                            ><span data-testid="breaker-state">{{ breaker.summary }}</span></template
                        >
                    </van-cell>
                </van-cell-group>
                <PaneAlert v-if="breakerError" tone="error" data-testid="breaker-error">{{ breakerError }}</PaneAlert>
                <PaneNote v-if="breaker.state !== 'not_configured'">{{ text.breaker.workersDev }}</PaneNote>
            </template>
        </template>
    </SettingsPane>
</template>
