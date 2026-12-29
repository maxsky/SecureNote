<!-- 移动端 设置 · 安全 · 人机验证：主人自己选择开不开。开启前用填的密钥当场验证一次，对了才保存。 -->
<script setup lang="ts">
import { SHELL_TEXT } from '../../shell/core/texts';
import { useTurnstileSection } from '../core/useTurnstileSection';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';

const {
    text,
    status,
    loadError,
    reload,
    form,
    testing,
    widgetBox,
    widgetFailed,
    busy,
    error,
    editing,
    startEditing,
    startTest,
    cancelTest,
    disable,
    hostname,
} = useTurnstileSection();
</script>

<template>
    <SettingsPane :loading="!status && !loadError" test-id="settings-turnstile">
        <PaneAlert v-if="loadError" tone="error">
            {{ loadError }}
            <van-button size="mini" type="primary" plain style="margin-left: 8px" @click="reload">
                {{ SHELL_TEXT.retry }}
            </van-button>
        </PaneAlert>
        <PaneNote>{{ text.intro }}</PaneNote>

        <template v-if="status">
            <van-cell-group inset data-testid="turnstile-state">
                <van-cell
                    :title="status.enabled ? text.enabledState : text.disabledState"
                    :label="status.enabled && status.site_key ? text.enabledHint(status.site_key) : undefined"
                    :title-style="{ color: status.enabled ? 'var(--van-success-color)' : undefined, fontWeight: 600 }"
                />
                <van-cell v-if="status.enabled && !editing">
                    <template #title>
                        <van-space>
                            <van-button size="small" data-testid="turnstile-change" @click="startEditing">
                                {{ text.change }}
                            </van-button>
                            <van-button
                                size="small"
                                type="danger"
                                plain
                                data-testid="turnstile-disable"
                                @click="disable"
                            >
                                {{ text.disable }}
                            </van-button>
                        </van-space>
                    </template>
                </van-cell>
            </van-cell-group>

            <template v-if="!status.enabled || editing">
                <PaneNote :lines="[text.howTo[0], text.howTo[1] + hostname, text.howTo[2], text.howTo[3]]" numbered />
                <van-form :disabled="testing" data-testid="turnstile-form" @submit="startTest">
                    <van-cell-group inset>
                        <van-field
                            v-model="form.siteKey"
                            :label="text.siteKey"
                            name="turnstile-site-key"
                            autocomplete="off"
                            :spellcheck="false"
                            data-testid="turnstile-site-key"
                        />
                        <van-field
                            v-model="form.secretKey"
                            type="password"
                            :label="text.secretKey"
                            name="turnstile-secret-key"
                            autocomplete="off"
                            data-testid="turnstile-secret-key"
                        />
                    </van-cell-group>
                    <PaneNote>{{ text.secretHint }}</PaneNote>
                    <van-row justify="center" :gutter="12">
                        <van-col :span="testing || editing ? 11 : 22">
                            <van-button
                                round
                                block
                                type="primary"
                                native-type="submit"
                                :loading="busy"
                                data-testid="turnstile-test"
                            >
                                {{ text.test }}
                            </van-button>
                        </van-col>
                        <van-col v-if="testing || editing" span="11">
                            <van-button round block :disabled="busy" @click="cancelTest">{{ text.cancel }}</van-button>
                        </van-col>
                    </van-row>
                </van-form>
                <van-cell-group v-show="testing" inset style="margin-top: 12px" data-testid="turnstile-widget">
                    <van-cell :title="text.testing">
                        <template #label>
                            <!-- Cloudflare 的小部件要一个空的元素来挂 -->
                            <div ref="widgetBox" style="margin-top: 8px" />
                            <span v-if="widgetFailed" style="color: var(--van-danger-color)">{{
                                text.loadFailed
                            }}</span>
                        </template>
                    </van-cell>
                </van-cell-group>
                <PaneAlert v-if="error" tone="error" data-testid="turnstile-error">{{ error }}</PaneAlert>
            </template>
        </template>
    </SettingsPane>
</template>
