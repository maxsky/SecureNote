<!-- 设置 · 附件存储：存储从哪里来、总开关、在这里填 R2 的访问密钥；启用后显示用量、附件的限额、最大的附件。 -->
<script setup lang="ts">
import FormActions from './FormActions.vue';
import SettingsPane from './SettingsPane.vue';
import { SETTINGS_TEXT } from '../core/texts';
import { SHELL_TEXT } from '../../shell/core/texts';
import { useStorageSection } from '../core/useSettingsSections';
import { useStorageSource } from '../core/useStorageSource';

const saveText = SETTINGS_TEXT.save;
const {
    text,
    loading,
    loaded,
    enabled,
    refresh,
    meter,
    items,
    releaseHint,
    form,
    quotaRange,
    maxRange,
    saving,
    save,
    openNote,
} = useStorageSection();
const {
    status,
    loadError,
    reload,
    sourceHint,
    regionHint,
    showForm,
    form: keys,
    busy,
    switching,
    error,
    editing,
    submit,
    setEnabled,
    remove,
    startEditing,
    cancelEditing,
} = useStorageSource(refresh);
</script>

<template>
    <SettingsPane :loading="loading && !loaded" test-id="settings-storage">
        <n-alert v-if="loadError" type="error" :bordered="false">
            <n-flex justify="space-between" align="center">
                {{ loadError }}
                <n-button text type="primary" @click="reload">{{ SHELL_TEXT.retry }}</n-button>
            </n-flex>
        </n-alert>

        <template v-if="status">
            <n-alert
                v-if="status.source !== 'none'"
                :type="status.active ? 'success' : 'warning'"
                :title="status.active ? text.source.activeTitle : text.source.pausedTitle"
                :bordered="false"
                data-testid="storage-source"
            >
                <n-flex vertical size="small">
                    <span>{{ sourceHint }}</span>
                    <span v-if="regionHint" data-testid="storage-region">{{ regionHint }}</span>
                    <span v-if="!status.active">{{ text.source.pausedMessage }}</span>
                    <n-flex align="center">
                        <n-switch
                            :value="status.enabled"
                            :loading="switching"
                            data-testid="storage-switch"
                            @update:value="setEnabled"
                        />
                        <n-text>{{ text.source.switchLabel }}</n-text>
                        <template v-if="status.source === 's3' && !editing">
                            <n-button size="small" data-testid="storage-change" @click="startEditing">
                                {{ text.source.change }}
                            </n-button>
                            <n-button size="small" type="error" ghost data-testid="storage-remove" @click="remove">
                                {{ text.source.remove }}
                            </n-button>
                        </template>
                    </n-flex>
                </n-flex>
            </n-alert>
            <template v-else>
                <n-alert type="info" :bordered="false" :title="text.disabledTitle" data-testid="storage-disabled">
                    {{ text.disabledMessage }}
                </n-alert>
                <n-alert v-if="status.s3_unreadable" type="warning" :bordered="false" data-testid="storage-unreadable">
                    {{ text.source.unreadable }}
                </n-alert>
                <n-text strong>{{ text.ways }}</n-text>
            </template>

            <n-card
                v-if="showForm"
                size="small"
                :title="editing ? text.source.change : text.wayKeys"
                data-testid="storage-form"
            >
                <n-flex vertical :size="16">
                    <n-ol>
                        <n-li v-for="step in text.keySteps" :key="step">{{ step }}</n-li>
                    </n-ol>
                    <n-form label-placement="top" :disabled="busy" style="max-width: 560px" @submit.prevent="submit">
                        <n-form-item :label="text.accountId" :feedback="text.accountIdHint">
                            <n-input
                                v-model:value="keys.accountId"
                                :input-props="{ autocomplete: 'off', spellcheck: false }"
                                data-testid="storage-account-id"
                            />
                        </n-form-item>
                        <n-form-item :label="text.bucket">
                            <n-input
                                v-model:value="keys.bucket"
                                :input-props="{ autocomplete: 'off', spellcheck: false }"
                                data-testid="storage-bucket"
                            />
                        </n-form-item>
                        <n-form-item :label="text.accessKeyId">
                            <n-input
                                v-model:value="keys.accessKeyId"
                                :input-props="{ autocomplete: 'off', spellcheck: false }"
                                data-testid="storage-access-key-id"
                            />
                        </n-form-item>
                        <n-form-item :label="text.secretAccessKey" :feedback="text.secretHint">
                            <n-input
                                v-model:value="keys.secretAccessKey"
                                type="password"
                                show-password-on="click"
                                :input-props="{ autocomplete: 'off' }"
                                data-testid="storage-secret-access-key"
                            />
                        </n-form-item>
                        <FormActions>
                            <n-button type="primary" attr-type="submit" :loading="busy" data-testid="storage-test">
                                {{ text.test }}
                            </n-button>
                            <n-button v-if="editing" :disabled="busy" @click="cancelEditing">
                                {{ text.cancel }}
                            </n-button>
                        </FormActions>
                    </n-form>
                    <n-text v-if="busy" depth="3">{{ text.testing }}</n-text>
                    <n-alert v-if="error" type="error" :bordered="false" data-testid="storage-error">
                        {{ error }}
                    </n-alert>
                </n-flex>
            </n-card>

            <n-card v-if="status.source === 'none'" size="small" :title="text.wayDeploy" data-testid="storage-deploy">
                <n-flex vertical :size="16">
                    <n-text depth="3">{{ text.deployNote }}</n-text>
                    <n-text depth="3">{{ text.enableNote }}</n-text>
                </n-flex>
            </n-card>
        </template>

        <n-flex v-if="loaded && enabled && meter" vertical :size="24">
            <n-flex vertical size="small" data-testid="storage-used">
                <n-flex justify="space-between" align="center">
                    <n-text>{{ text.used }}</n-text>
                    <n-flex align="center" size="small">
                        <n-text depth="3">{{ meter.detail }}</n-text>
                        <n-button size="tiny" quaternary :loading="loading" :title="text.refresh" @click="refresh">
                            <template #icon><Icon name="lucide:refresh-cw" /></template>
                        </n-button>
                    </n-flex>
                </n-flex>
                <n-progress type="line" :percentage="meter.percentage" :status="meter.status" :height="10" />
                <n-text depth="3">{{ [meter.reserved, text.usedHint].filter(Boolean).join('。') }}</n-text>
            </n-flex>
            <n-card size="small" :title="text.limits">
                <n-form label-placement="top" :disabled="saving" style="max-width: 560px" @submit.prevent="save">
                    <n-form-item :label="text.quota" :feedback="text.quotaHint">
                        <n-input-number
                            v-model:value="form.quotaMb"
                            :min="quotaRange.min"
                            :max="quotaRange.max"
                            :precision="0"
                            :show-button="false"
                            style="width: 100%"
                            data-testid="storage-quota"
                        />
                    </n-form-item>
                    <n-form-item :label="text.maxSize">
                        <n-input-number
                            v-model:value="form.maxMb"
                            :min="maxRange.min"
                            :max="maxRange.max"
                            :precision="0"
                            :show-button="false"
                            style="width: 100%"
                            data-testid="storage-max-size"
                        />
                    </n-form-item>
                    <n-form-item :label="text.allowVideo" :feedback="text.allowVideoHint">
                        <n-switch v-model:value="form.allowVideo" data-testid="storage-allow-video" />
                    </n-form-item>
                    <FormActions>
                        <n-button type="primary" attr-type="submit" :loading="saving" data-testid="storage-save">
                            {{ saveText }}
                        </n-button>
                    </FormActions>
                </n-form>
            </n-card>
            <n-card size="small" :title="text.largest">
                <n-flex vertical :size="16">
                    <n-text depth="3">{{ text.largestHint }}</n-text>
                    <n-text depth="3" data-testid="storage-release">{{ releaseHint }}</n-text>
                    <n-empty v-if="items.length === 0" :description="text.empty" />
                    <n-table v-else size="small" :bordered="false" data-testid="storage-largest">
                        <thead>
                            <tr>
                                <th>{{ text.name }}</th>
                                <th>{{ text.kind }}</th>
                                <th>{{ text.size }}</th>
                                <th>{{ text.usedBy }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="item in items" :key="item.id" data-testid="storage-item">
                                <td>{{ item.name }}</td>
                                <td>{{ item.kind }}</td>
                                <td>{{ item.size }}</td>
                                <td>
                                    <n-text v-if="item.notes.length === 0" depth="3">{{ text.unused }}</n-text>
                                    <n-flex v-else size="small">
                                        <n-button
                                            v-for="note in item.notes"
                                            :key="note.id"
                                            text
                                            type="primary"
                                            @click="openNote(note.id)"
                                        >
                                            {{ note.title }}
                                        </n-button>
                                    </n-flex>
                                </td>
                            </tr>
                        </tbody>
                    </n-table>
                </n-flex>
            </n-card>
        </n-flex>
    </SettingsPane>
</template>
