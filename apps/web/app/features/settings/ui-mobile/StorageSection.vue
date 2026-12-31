<!--
    移动端 设置 · 附件存储：存储从哪里来、总开关、在这里填 R2 的访问密钥；启用后显示用量、附件的限额、最大的附件。
    逻辑和桌面是同一份（core/useSettingsSections.ts 的 useStorageSection、core/useStorageSource.ts）。
-->
<script setup lang="ts">
import HintCell from './HintCell.vue';
import { SHELL_TEXT } from '../../shell/core/texts';
import { toneColor } from '../../shell/ui-mobile/tone';
import { SETTINGS_TEXT } from '../core/texts';
import { useStorageSection } from '../core/useSettingsSections';
import { useStorageSource } from '../core/useStorageSource';
import NumberCell from './NumberCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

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
        <PaneAlert v-if="loadError" tone="error">
            {{ loadError }}
            <van-button size="mini" type="primary" plain style="margin-left: 8px" @click="reload">
                {{ SHELL_TEXT.retry }}
            </van-button>
        </PaneAlert>

        <template v-if="status">
            <!-- 有来源：状态、总开关；在这里填的密钥可以换、可以删 -->
            <van-cell-group v-if="status.source !== 'none'" inset style="margin-top: 12px" data-testid="storage-source">
                <van-cell
                    :title="status.active ? text.source.activeTitle : text.source.pausedTitle"
                    :title-style="{
                        color: status.active ? 'var(--van-success-color)' : 'var(--van-warning-color)',
                        fontWeight: 600,
                    }"
                >
                    <template #label>
                        <span style="word-break: break-all">{{ sourceHint }}</span>
                        <template v-if="regionHint"
                            ><br /><span data-testid="storage-region">{{ regionHint }}</span></template
                        >
                        <template v-if="!status.active"><br />{{ text.source.pausedMessage }}</template>
                    </template>
                </van-cell>
                <van-cell :title="text.source.switchLabel" center>
                    <template #right-icon>
                        <van-switch
                            :model-value="status.enabled"
                            :loading="switching"
                            data-testid="storage-switch"
                            @update:model-value="setEnabled"
                        />
                    </template>
                </van-cell>
                <van-cell v-if="status.source === 's3' && !editing">
                    <template #title>
                        <van-space>
                            <van-button size="small" data-testid="storage-change" @click="startEditing">
                                {{ text.source.change }}
                            </van-button>
                            <van-button size="small" type="danger" plain data-testid="storage-remove" @click="remove">
                                {{ text.source.remove }}
                            </van-button>
                        </van-space>
                    </template>
                </van-cell>
            </van-cell-group>
            <template v-else>
                <PaneAlert tone="info" :title="text.disabledTitle" data-testid="storage-disabled">
                    {{ text.disabledMessage }}
                </PaneAlert>
                <PaneAlert v-if="status.s3_unreadable" tone="warning" data-testid="storage-unreadable">
                    {{ text.source.unreadable }}
                </PaneAlert>
                <PaneNote>{{ text.ways }}</PaneNote>
            </template>

            <!-- 填 R2 的访问密钥：服务端当场试一次读写，成功才保存 -->
            <van-form v-if="showForm" :disabled="busy" data-testid="storage-form" @submit="submit">
                <van-cell-group inset :title="editing ? text.source.change : text.wayKeys">
                    <van-cell>
                        <template #title>
                            <PaneNote :lines="text.keySteps" numbered style="padding: 0" />
                        </template>
                    </van-cell>
                    <van-field
                        v-model="keys.accountId"
                        :label="text.accountId"
                        name="storage-account-id"
                        autocomplete="off"
                        :spellcheck="false"
                        data-testid="storage-account-id"
                    />
                    <van-field
                        v-model="keys.bucket"
                        :label="text.bucket"
                        name="storage-bucket"
                        autocomplete="off"
                        :spellcheck="false"
                        data-testid="storage-bucket"
                    />
                    <van-field
                        v-model="keys.accessKeyId"
                        :label="text.accessKeyId"
                        name="storage-access-key-id"
                        autocomplete="off"
                        :spellcheck="false"
                        data-testid="storage-access-key-id"
                    />
                    <van-field
                        v-model="keys.secretAccessKey"
                        type="password"
                        :label="text.secretAccessKey"
                        name="storage-secret-access-key"
                        autocomplete="off"
                        data-testid="storage-secret-access-key"
                    />
                </van-cell-group>
                <PaneNote :lines="[text.accountIdHint, text.secretHint]" />
                <PaneAlert v-if="error" tone="error" data-testid="storage-error">{{ error }}</PaneAlert>
                <PaneNote v-if="busy">{{ text.testing }}</PaneNote>
                <van-row justify="center" :gutter="12" style="margin-top: 12px">
                    <van-col :span="editing ? 11 : 22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="busy"
                            data-testid="storage-test"
                        >
                            {{ text.test }}
                        </van-button>
                    </van-col>
                    <van-col v-if="editing" span="11">
                        <van-button round block :disabled="busy" @click="cancelEditing">{{ text.cancel }}</van-button>
                    </van-col>
                </van-row>
            </van-form>

            <!-- 标题放在卡片里的第一行：分组的标题在卡片外面，不在测试标识的范围里 -->
            <van-cell-group v-if="status.source === 'none'" inset style="margin-top: 12px" data-testid="storage-deploy">
                <van-cell :title="text.wayDeploy" title-style="font-weight: 600" />
                <HintCell :text="text.deployNote" />
                <HintCell :text="text.enableNote" />
            </van-cell-group>
        </template>

        <template v-if="loaded && enabled && meter">
            <van-cell-group inset style="margin-top: 12px" data-testid="storage-used">
                <!-- 标题很短，右边的用量（「17.8 MB / 上限 10.20 GB」）占剩下的宽度，窄屏上不折行 -->
                <van-cell
                    :title="text.used"
                    :value="meter.detail"
                    title-style="flex: none; margin-right: 12px"
                    center
                    :border="false"
                >
                    <template #right-icon>
                        <van-button
                            size="mini"
                            :loading="loading"
                            :aria-label="text.refresh"
                            style="margin-left: 8px; border: none"
                            @click="refresh"
                        >
                            <template #icon><Icon name="lucide:refresh-cw" /></template>
                        </van-button>
                    </template>
                </van-cell>
                <!-- 进度条占满一整行：放在第二行的标题位置（van-cell 的 label 只有标题那一栏宽） -->
                <HintCell>
                    <van-progress
                        track-color="var(--van-border-color)"
                        :percentage="meter.percentage"
                        :color="toneColor(meter.status)"
                        :show-pivot="false"
                        stroke-width="8"
                        style="margin-bottom: 8px"
                    />
                    {{ [meter.reserved, text.usedHint].filter(Boolean).join('。') }}
                </HintCell>
            </van-cell-group>

            <van-form :disabled="saving" @submit="save">
                <van-cell-group inset :title="text.limits">
                    <NumberCell
                        v-model="form.quotaMb"
                        :title="text.quota"
                        :label="text.quotaHint"
                        :min="quotaRange.min"
                        :max="quotaRange.max"
                        :disabled="saving"
                        test-id="storage-quota"
                    />
                    <NumberCell
                        v-model="form.maxMb"
                        :title="text.maxSize"
                        :min="maxRange.min"
                        :max="maxRange.max"
                        :disabled="saving"
                        test-id="storage-max-size"
                    />
                    <van-cell :title="text.allowVideo" :label="text.allowVideoHint" center>
                        <template #right-icon>
                            <van-switch
                                v-model="form.allowVideo"
                                style="margin-left: 12px; flex: none"
                                data-testid="storage-allow-video"
                            />
                        </template>
                    </van-cell>
                </van-cell-group>
                <van-row justify="center" style="margin-top: 16px">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="saving"
                            data-testid="storage-save"
                        >
                            {{ SETTINGS_TEXT.save }}
                        </van-button>
                    </van-col>
                </van-row>
            </van-form>

            <van-cell-group inset :title="text.largest">
                <HintCell :text="text.largestHint" />
                <HintCell
                    ><span data-testid="storage-release">{{ releaseHint }}</span></HintCell
                >
                <van-cell v-if="items.length === 0" :title="text.empty" title-style="color: var(--van-text-color-3)" />
                <van-cell
                    v-for="item in items"
                    :key="item.id"
                    :title="item.name"
                    :value="item.size"
                    data-testid="storage-item"
                >
                    <template #label>
                        {{ item.kind }} ·
                        <template v-if="item.notes.length === 0">{{ text.unused }}</template>
                        <van-space v-else :size="8" wrap>
                            <van-button
                                v-for="note in item.notes"
                                :key="note.id"
                                size="mini"
                                type="primary"
                                plain
                                @click="openNote(note.id)"
                            >
                                {{ note.title }}
                            </van-button>
                        </van-space>
                    </template>
                </van-cell>
            </van-cell-group>
        </template>
    </SettingsPane>
</template>
