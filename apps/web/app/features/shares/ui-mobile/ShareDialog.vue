<!--
    移动端笔记的分享面板，从底部弹出：创建分享（有效期、访问密码、访问次数上限），查看和撤销这篇笔记已有的分享。
    刚创建的完整链接只在这里出现一次。逻辑和桌面是同一份（core/useShareDialog.ts）。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import { computed, toRef } from 'vue';
import HintCell from '../../settings/ui-mobile/HintCell.vue';
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import { useShareDialog } from '../core/useShareDialog';

const props = defineProps<{ noteId: string | null; noteTitle: string }>();

const { text, dialog, title, form, formError, presets, ttlHint, created, items, open, close, create, copy, revoke } =
    useShareDialog(toRef(props, 'noteId'), toRef(props, 'noteTitle'));

/** 数字输入框里是字符串：清空了就是没填（null） */
const numberModel = (key: 'customValue' | 'maxViews') =>
    computed({
        get: () => (form[key] === null ? '' : String(form[key])),
        set: (value: string) => (form[key] = value === '' ? null : Number(value)),
    });
const customValue = numberModel('customValue');
const maxViews = numberModel('maxViews');

function onShow(show: boolean): void {
    if (!show) close();
}

defineExpose({ open });
</script>

<template>
    <!-- 点遮罩不关：刚创建的链接只显示这一次，误触关掉就再也看不到了。
         底色用页面的灰色（和设置页一样），里面 inset 的白色卡片才分得开。
         标题和关闭按钮固定在顶上，只有下面的内容滚动（Vant 的弹出层整个一起滚，这里给内容限高，用最少的样式） -->
    <van-popup
        :show="dialog.show"
        position="bottom"
        round
        :close-on-click-overlay="false"
        safe-area-inset-bottom
        style="background: var(--van-background)"
        data-testid="share-dialog"
        @update:show="onShow"
    >
        <van-nav-bar :title="title" :border="false">
            <template #right>
                <IconButton
                    icon="lucide:x"
                    :size="20"
                    :label="text.dialog.close"
                    style="color: var(--van-text-color-2)"
                    data-testid="share-close"
                    @click="close"
                />
            </template>
        </van-nav-bar>
        <van-loading v-if="dialog.loading" vertical style="padding: 48px 0" />
        <van-space
            v-else
            direction="vertical"
            fill
            :size="0"
            style="max-height: 80vh; overflow-y: auto; padding-bottom: 16px"
        >
            <PaneNote>{{ text.dialog.intro }}</PaneNote>

            <van-space v-if="created" direction="vertical" fill :size="0" data-testid="share-created">
                <PaneAlert tone="success" :title="text.dialog.createdTitle">
                    {{ text.dialog.createdHint }}{{ created.hasPassword ? text.dialog.createdPasswordHint : '' }}
                </PaneAlert>
                <van-cell-group inset style="margin-top: 12px">
                    <van-field :model-value="created.url" readonly center data-testid="share-url">
                        <template #button>
                            <van-button size="small" type="primary" data-testid="share-copy" @click="copy">
                                <template #icon><Icon name="lucide:copy" /></template>
                                {{ text.dialog.copy }}
                            </van-button>
                        </template>
                    </van-field>
                </van-cell-group>
            </van-space>

            <van-form :disabled="dialog.creating" @submit="create">
                <van-cell-group inset style="margin-top: 12px">
                    <van-cell :title="text.dialog.ttl" :label="ttlHint || undefined" />
                    <van-cell>
                        <template #title>
                            <van-radio-group v-model="form.preset" direction="horizontal" data-testid="share-ttl">
                                <van-radio v-for="preset in presets" :key="preset.value" :name="preset.value">
                                    {{ preset.label }}
                                </van-radio>
                            </van-radio-group>
                        </template>
                    </van-cell>
                    <van-field
                        v-if="form.preset === 'custom'"
                        v-model="customValue"
                        center
                        type="digit"
                        name="share-ttl-value"
                        autocomplete="off"
                        data-testid="share-ttl-value"
                    >
                        <template #button>
                            <van-radio-group
                                v-model="form.customUnit"
                                direction="horizontal"
                                data-testid="share-ttl-unit"
                            >
                                <van-radio name="hours">{{ text.dialog.units.hours }}</van-radio>
                                <van-radio name="days">{{ text.dialog.units.days }}</van-radio>
                            </van-radio-group>
                        </template>
                    </van-field>
                </van-cell-group>

                <van-cell-group inset style="margin-top: 12px">
                    <van-field
                        v-model="form.password"
                        type="password"
                        :label="text.dialog.password"
                        label-align="top"
                        :placeholder="text.dialog.passwordPlaceholder"
                        name="share-password"
                        autocomplete="new-password"
                        data-testid="share-password-input"
                    />
                    <HintCell :text="text.dialog.passwordHint" />
                    <van-field
                        v-model="maxViews"
                        type="digit"
                        :label="text.dialog.maxViews"
                        label-align="top"
                        :placeholder="text.dialog.maxViewsPlaceholder"
                        :maxlength="7"
                        clearable
                        name="share-max-views"
                        autocomplete="off"
                        data-testid="share-max-views"
                    />
                    <HintCell :text="text.dialog.maxViewsHint" />
                </van-cell-group>

                <PaneAlert v-if="formError" tone="error" data-testid="share-form-error">{{ formError }}</PaneAlert>
                <van-row justify="center" style="margin-top: 16px">
                    <van-col span="22">
                        <van-button
                            round
                            block
                            type="primary"
                            native-type="submit"
                            :loading="dialog.creating"
                            data-testid="share-create"
                        >
                            {{ text.dialog.create }}
                        </van-button>
                    </van-col>
                </van-row>
            </van-form>

            <van-cell-group inset :title="text.dialog.existing" data-testid="share-list">
                <van-cell
                    v-if="items.length === 0"
                    :title="text.dialog.empty"
                    title-style="color: var(--van-text-color-3)"
                />
                <van-cell
                    v-for="item in items"
                    :key="item.id"
                    :title="item.summary"
                    :title-style="item.exhausted ? 'color: var(--van-text-color-3)' : undefined"
                    center
                    data-testid="share-item"
                >
                    <template #right-icon>
                        <van-button
                            size="small"
                            type="danger"
                            plain
                            style="margin-left: 12px"
                            data-testid="share-revoke"
                            @click="revoke(item.id)"
                        >
                            {{ text.item.revoke }}
                        </van-button>
                    </template>
                </van-cell>
            </van-cell-group>
        </van-space>
    </van-popup>
</template>
