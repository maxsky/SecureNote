<!-- 笔记的分享面板：创建分享（有效期、访问密码、访问次数上限），查看和撤销这篇笔记已有的分享。 -->
<script setup lang="ts">
import { computed, toRef } from 'vue';
import { useShareDialog } from '../core/useShareDialog';

const props = defineProps<{ noteId: string | null; noteTitle: string }>();

const { text, dialog, title, form, formError, presets, ttlHint, created, items, open, close, create, copy, revoke } =
    useShareDialog(toRef(props, 'noteId'), toRef(props, 'noteTitle'));

const unitOptions = computed(() => [
    { value: 'hours', label: text.dialog.units.hours },
    { value: 'days', label: text.dialog.units.days },
]);

function onShow(show: boolean): void {
    if (!show) close();
}

defineExpose({ open });
</script>

<template>
    <n-modal
        :show="dialog.show"
        preset="card"
        :title="title"
        style="width: 580px"
        :mask-closable="false"
        data-testid="share-dialog"
        @update:show="onShow"
    >
        <n-spin :show="dialog.loading">
            <n-flex vertical size="large">
                <n-text depth="3">{{ text.dialog.intro }}</n-text>

                <n-alert v-if="created" type="success" :title="text.dialog.createdTitle" data-testid="share-created">
                    <n-flex vertical>
                        <n-input-group>
                            <n-input :value="created.url" readonly data-testid="share-url" />
                            <n-button type="primary" data-testid="share-copy" @click="copy">
                                <template #icon>
                                    <Icon name="lucide:copy" />
                                </template>
                                {{ text.dialog.copy }}
                            </n-button>
                        </n-input-group>
                        <n-text depth="3">{{ text.dialog.createdHint }}</n-text>
                        <n-text v-if="created.hasPassword" depth="3">{{ text.dialog.createdPasswordHint }}</n-text>
                    </n-flex>
                </n-alert>

                <n-form label-placement="top" :disabled="dialog.creating" @submit.prevent="create">
                    <n-form-item :label="text.dialog.ttl" :feedback="ttlHint">
                        <n-flex vertical>
                            <n-radio-group v-model:value="form.preset" data-testid="share-ttl">
                                <n-radio-button
                                    v-for="preset in presets"
                                    :key="preset.value"
                                    :value="preset.value"
                                    :label="preset.label"
                                />
                            </n-radio-group>
                            <n-input-group v-if="form.preset === 'custom'">
                                <n-input-number
                                    v-model:value="form.customValue"
                                    :min="1"
                                    :precision="0"
                                    :show-button="false"
                                    style="width: 120px"
                                    data-testid="share-ttl-value"
                                />
                                <n-select
                                    v-model:value="form.customUnit"
                                    :options="unitOptions"
                                    style="width: 100px"
                                    data-testid="share-ttl-unit"
                                />
                            </n-input-group>
                        </n-flex>
                    </n-form-item>
                    <n-form-item :label="text.dialog.password" :feedback="text.dialog.passwordHint">
                        <n-input
                            v-model:value="form.password"
                            type="password"
                            show-password-on="click"
                            :placeholder="text.dialog.passwordPlaceholder"
                            :input-props="{ autocomplete: 'new-password', name: 'share-password' }"
                            data-testid="share-password-input"
                        />
                    </n-form-item>
                    <n-form-item :label="text.dialog.maxViews" :feedback="text.dialog.maxViewsHint">
                        <n-input-number
                            v-model:value="form.maxViews"
                            :min="1"
                            :max="1000000"
                            :precision="0"
                            :show-button="false"
                            clearable
                            :placeholder="text.dialog.maxViewsPlaceholder"
                            style="width: 100%"
                            data-testid="share-max-views"
                        />
                    </n-form-item>
                    <n-flex vertical>
                        <n-alert
                            v-if="formError"
                            type="error"
                            :bordered="false"
                            :show-icon="false"
                            data-testid="share-form-error"
                        >
                            {{ formError }}
                        </n-alert>
                        <n-flex>
                            <n-button
                                type="primary"
                                attr-type="submit"
                                :loading="dialog.creating"
                                data-testid="share-create"
                            >
                                {{ text.dialog.create }}
                            </n-button>
                        </n-flex>
                    </n-flex>
                </n-form>

                <n-card size="small" :title="text.dialog.existing" embedded>
                    <n-empty v-if="items.length === 0" size="small" :description="text.dialog.empty" />
                    <n-list v-else :show-divider="false" data-testid="share-list">
                        <n-list-item v-for="item in items" :key="item.id" data-testid="share-item">
                            <n-text :depth="item.exhausted ? 3 : 1">{{ item.summary }}</n-text>
                            <template #suffix>
                                <n-button
                                    size="small"
                                    type="error"
                                    quaternary
                                    data-testid="share-revoke"
                                    @click="revoke(item.id)"
                                >
                                    {{ text.item.revoke }}
                                </n-button>
                            </template>
                        </n-list-item>
                    </n-list>
                </n-card>
            </n-flex>
        </n-spin>
    </n-modal>
</template>
