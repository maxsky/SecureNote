<!-- 设置 · 邮件通知：发信配好了没有、今天发了几封、通知哪些事、每天最多几封。没配好时说明怎么配，开关灰掉。 -->
<script setup lang="ts">
import FormActions from './FormActions.vue';
import SettingsPane from './SettingsPane.vue';
import { helpArticle } from '../../shell/core/about';
import { SHELL_TEXT } from '../../shell/core/texts';
import { SETTINGS_TEXT } from '../core/texts';
import { useNotificationsSection } from '../core/useNotificationsSection';

const { text, status, loadError, reload, form, events, today, failure, saving, save, testing, sendTest } =
    useNotificationsSection();
/** 帮助里的配置步骤 */
const docsUrl = helpArticle('notifications');
</script>

<template>
    <SettingsPane narrow :loading="!status && !loadError" test-id="settings-notifications">
        <n-alert v-if="loadError" type="error" :bordered="false">
            <n-flex justify="space-between" align="center">
                {{ loadError }}
                <n-button text type="primary" @click="reload">{{ SHELL_TEXT.retry }}</n-button>
            </n-flex>
        </n-alert>
        <template v-if="status">
            <n-text depth="3">{{ text.intro }}</n-text>

            <n-alert
                :type="status.configured ? 'success' : 'default'"
                :title="status.configured ? text.configured : text.notConfigured"
                :bordered="false"
                data-testid="notify-state"
            >
                <n-flex v-if="status.configured && status.from && status.to" vertical size="small">
                    <span>{{ text.addresses(status.from, status.to) }}</span>
                    <span data-testid="notify-today">{{ today }}</span>
                    <n-flex>
                        <n-button size="small" :loading="testing" data-testid="notify-test" @click="sendTest">
                            {{ text.test }}
                        </n-button>
                    </n-flex>
                </n-flex>
                <n-flex v-else vertical size="small">
                    <span>{{ text.notConfiguredHint }}</span>
                    <n-ol style="margin: 0">
                        <n-li v-for="step in text.howTo" :key="step">{{ step }}</n-li>
                    </n-ol>
                    <n-a :href="docsUrl" target="_blank" rel="noopener noreferrer">{{ text.docs }}</n-a>
                </n-flex>
            </n-alert>

            <n-alert v-if="failure" type="error" :title="text.failure" :bordered="false" data-testid="notify-failure">
                {{ failure }}
            </n-alert>

            <n-card size="small" :title="text.events">
                <n-form label-placement="top" :disabled="saving || !status.configured" @submit.prevent="save">
                    <n-form-item v-for="item in events" :key="item.key" :label="item.label" :feedback="item.hint">
                        <n-switch v-model:value="form.events[item.key]" :data-testid="`notify-event-${item.key}`" />
                    </n-form-item>
                    <n-form-item
                        :label="text.dailyMax"
                        :feedback="text.dailyMaxHint(status.ranges.daily_max.min, status.ranges.daily_max.max)"
                    >
                        <n-input-number
                            v-model:value="form.dailyMax"
                            :min="status.ranges.daily_max.min"
                            :max="status.ranges.daily_max.max"
                            :precision="0"
                            style="width: 100%"
                            data-testid="notify-daily-max"
                        />
                    </n-form-item>
                    <FormActions>
                        <n-button
                            type="primary"
                            attr-type="submit"
                            :loading="saving"
                            :disabled="!status.configured"
                            data-testid="notify-save"
                        >
                            {{ SETTINGS_TEXT.save }}
                        </n-button>
                    </FormActions>
                </n-form>
            </n-card>
        </template>
    </SettingsPane>
</template>
