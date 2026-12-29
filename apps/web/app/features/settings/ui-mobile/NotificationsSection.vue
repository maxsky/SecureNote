<!-- 移动端 设置 · 邮件通知：发信配好了没有、今天发了几封、通知哪些事、每天最多几封。没配好时说明怎么配，开关灰掉。 -->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import { helpArticle } from '../../shell/core/about';
import { SHELL_TEXT } from '../../shell/core/texts';
import { SETTINGS_TEXT } from '../core/texts';
import { useNotificationsSection } from '../core/useNotificationsSection';
import NumberCell from './NumberCell.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const { text, status, loadError, reload, form, events, today, failure, saving, save, testing, sendTest } =
    useNotificationsSection();
/** 帮助里的配置步骤 */
const docsUrl = helpArticle('notifications');
const openDocs = () => window.open(docsUrl, '_blank', 'noopener,noreferrer');
</script>

<template>
    <SettingsPane :loading="!status && !loadError" test-id="settings-notifications">
        <PaneAlert v-if="loadError" tone="error">
            {{ loadError }}
            <van-button size="mini" type="primary" plain style="margin-left: 8px" @click="reload">
                {{ SHELL_TEXT.retry }}
            </van-button>
        </PaneAlert>
        <template v-if="status">
            <PaneNote>{{ text.intro }}</PaneNote>

            <van-cell-group inset data-testid="notify-state">
                <van-cell
                    :title="status.configured ? text.configured : text.notConfigured"
                    :label="
                        status.configured && status.from && status.to
                            ? text.addresses(status.from, status.to)
                            : text.notConfiguredHint
                    "
                    :title-style="{
                        color: status.configured ? 'var(--van-success-color)' : undefined,
                        fontWeight: 600,
                    }"
                />
                <template v-if="status.configured">
                    <van-cell :title="today" data-testid="notify-today" />
                    <van-cell>
                        <template #title>
                            <van-button size="small" :loading="testing" data-testid="notify-test" @click="sendTest">
                                {{ text.test }}
                            </van-button>
                        </template>
                    </van-cell>
                </template>
            </van-cell-group>
            <PaneNote v-if="!status.configured" :lines="text.howTo" numbered />
            <!-- 帮助在新标签页里打开，不离开设置页 -->
            <van-cell-group v-if="!status.configured" inset>
                <van-cell :title="text.docs" is-link @click="openDocs" />
            </van-cell-group>

            <PaneAlert v-if="failure" tone="error" :title="text.failure" data-testid="notify-failure">
                {{ failure }}
            </PaneAlert>

            <van-form :disabled="saving || !status.configured" @submit="save">
                <van-cell-group inset :title="text.events">
                    <van-cell v-for="item in events" :key="item.key" :title="item.label" :label="item.hint" center>
                        <template #right-icon>
                            <van-switch
                                v-model="form.events[item.key]"
                                :disabled="saving || !status.configured"
                                style="margin-left: 12px; flex: none"
                                :data-testid="`notify-event-${item.key}`"
                            />
                        </template>
                    </van-cell>
                    <NumberCell
                        v-model="form.dailyMax"
                        :title="text.dailyMax"
                        :label="text.dailyMaxHint(status.ranges.daily_max.min, status.ranges.daily_max.max)"
                        :min="status.ranges.daily_max.min"
                        :max="status.ranges.daily_max.max"
                        :disabled="saving || !status.configured"
                        test-id="notify-daily-max"
                    />
                </van-cell-group>
                <van-row justify="center" style="margin-top: 16px">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="saving"
                            :disabled="!status.configured"
                            data-testid="notify-save"
                        >
                            {{ SETTINGS_TEXT.save }}
                        </van-button>
                    </van-col>
                </van-row>
            </van-form>
        </template>
    </SettingsPane>
</template>
