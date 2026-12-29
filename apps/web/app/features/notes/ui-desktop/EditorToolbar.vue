<!--
    编辑器的工具栏。富文本和 Markdown 两种编辑器共用：按钮和命令名相同，Markdown 笔记多一组视图切换。
    按钮、选区状态、颜色、上传和图片对话框都在 notes/core/useEditorToolbar.ts，这里只画出来。
-->
<script setup lang="ts">
import type { CommandArgs, CommandName, SelectionState, ViewMode } from '@securenote/editor';
import { toRef } from 'vue';
import { LIBRARY_TEXT } from '../core/texts';
import { type ToolbarButton, useEditorToolbar } from '../core/useEditorToolbar';
import ColorMenu from './ColorMenu.vue';

const props = defineProps<{
    /** 笔记类型 */
    format: 'rich' | 'markdown';
    /** 编辑器报告的选区状态。还没有时为 null */
    selection: SelectionState | null;
    view: ViewMode;
    /** 实例是否启用了附件。未启用时不显示上传按钮 */
    attachments: boolean;
}>();
const emit = defineEmits<{
    exec: [command: CommandName, args?: CommandArgs];
    'update:view': [mode: ViewMode];
}>();

const {
    text,
    groups,
    headingOptions,
    run,
    active,
    can,
    isActive,
    isDisabled,
    press,
    rich,
    formatting,
    headingLabel,
    setHeading,
    colorMenus,
    textColorOpen,
    highlightOpen,
    currentColor,
    textColorIcon,
    highlightIcon,
    pickColor,
    pickHighlight,
    clearFormatTitle,
    canUpload,
    openUpload,
    imageDialog,
    imageUrl,
    openImageDialog,
    uploadImage,
    insertImage,
} = useEditorToolbar(
    {
        format: toRef(props, 'format'),
        selection: toRef(props, 'selection'),
        view: toRef(props, 'view'),
        attachments: toRef(props, 'attachments'),
    },
    (command, args) => emit('exec', command, args),
);
const t = text.toolbar;
const headingMenu = [...headingOptions];
const buttonType = (item: ToolbarButton) => (isActive(item) ? 'primary' : 'default');
</script>

<template>
    <!-- 左边只留 4px：按钮自己有内边距，这样第一个图标正好落在编辑区 16px 的左边线上，和标题、正文对齐 -->
    <n-flex align="center" size="small" style="padding: 6px 12px 6px 4px" data-testid="editor-toolbar">
        <n-radio-group
            v-if="format === 'markdown'"
            size="small"
            :value="view"
            data-testid="view-switch"
            @update:value="(mode: ViewMode) => emit('update:view', mode)"
        >
            <n-radio-button value="source" data-testid="view-source">{{ text.view.source }}</n-radio-button>
            <n-radio-button value="split" data-testid="view-split">{{ text.view.split }}</n-radio-button>
            <n-radio-button value="preview" data-testid="view-preview">{{ text.view.preview }}</n-radio-button>
        </n-radio-group>
        <template v-if="formatting">
            <n-button-group size="small">
                <n-button
                    v-for="item in groups.history"
                    :key="item.command"
                    quaternary
                    :title="item.title"
                    :disabled="isDisabled(item)"
                    :data-testid="item.testId"
                    @click="press(item)"
                >
                    <template #icon><Icon :name="item.icon" /></template>
                </n-button>
            </n-button-group>
            <n-dropdown trigger="click" :options="headingMenu" @select="setHeading">
                <n-button quaternary size="small" icon-placement="right" data-testid="tool-heading">
                    <template #icon><Icon name="lucide:chevron-down" /></template>
                    {{ headingLabel }}
                </n-button>
            </n-dropdown>
            <n-button-group size="small">
                <n-button
                    v-for="item in groups.marks"
                    :key="item.command"
                    quaternary
                    :title="item.title"
                    :type="buttonType(item)"
                    :data-testid="item.testId"
                    @click="press(item)"
                >
                    <template #icon><Icon :name="item.icon" /></template>
                </n-button>
                <!-- 富文本的高亮可以选颜色；Markdown 里只有 <mark>，点一下加上或去掉 -->
                <n-popover v-if="rich" v-model:show="highlightOpen" trigger="click" placement="bottom-start">
                    <template #trigger>
                        <n-button
                            quaternary
                            :title="t.highlight"
                            :type="active('highlight') ? 'primary' : 'default'"
                            data-testid="tool-highlight"
                        >
                            <template #icon>
                                <Icon name="lucide:highlighter" :style="highlightIcon" />
                            </template>
                        </n-button>
                    </template>
                    <ColorMenu v-bind="colorMenus.highlight" @pick="pickHighlight" />
                </n-popover>
                <n-button
                    v-else
                    quaternary
                    :title="t.highlight"
                    :type="active('highlight') ? 'primary' : 'default'"
                    data-testid="tool-highlight"
                    @click="run('highlight')"
                >
                    <template #icon><Icon name="lucide:highlighter" /></template>
                </n-button>
            </n-button-group>
            <!-- 文字颜色和清除格式只有富文本有：Markdown 里没有颜色，源码里的格式就是文字 -->
            <n-button-group v-if="rich" size="small">
                <n-popover v-model:show="textColorOpen" trigger="click" placement="bottom-start">
                    <template #trigger>
                        <n-button
                            quaternary
                            :title="t.textColor"
                            :disabled="!can('textColor')"
                            :type="currentColor ? 'primary' : 'default'"
                            data-testid="tool-text-color"
                        >
                            <template #icon>
                                <Icon name="lucide:baseline" :style="textColorIcon" />
                            </template>
                        </n-button>
                    </template>
                    <ColorMenu v-bind="colorMenus.text" @pick="pickColor" />
                </n-popover>
                <n-button
                    quaternary
                    :title="clearFormatTitle"
                    :disabled="!can('clearFormat')"
                    data-testid="tool-clear-format"
                    @click="run('clearFormat')"
                >
                    <template #icon><Icon name="lucide:remove-formatting" /></template>
                </n-button>
            </n-button-group>
            <n-button-group size="small">
                <n-button
                    v-for="item in groups.lists"
                    :key="item.command"
                    quaternary
                    :title="item.title"
                    :type="buttonType(item)"
                    :data-testid="item.testId"
                    @click="press(item)"
                >
                    <template #icon><Icon :name="item.icon" /></template>
                </n-button>
            </n-button-group>
            <n-button-group size="small">
                <n-button
                    v-for="item in groups.inserts"
                    :key="item.command"
                    quaternary
                    :title="item.title"
                    :type="buttonType(item)"
                    :data-testid="item.testId"
                    @click="press(item)"
                >
                    <template #icon><Icon :name="item.icon" /></template>
                </n-button>
                <n-button quaternary :title="t.image" data-testid="tool-image" @click="openImageDialog">
                    <template #icon><Icon name="lucide:image" /></template>
                </n-button>
                <n-button
                    v-if="attachments"
                    quaternary
                    :title="t.upload"
                    :disabled="!can('upload')"
                    data-testid="tool-upload"
                    @click="openUpload"
                >
                    <template #icon><Icon name="lucide:paperclip" /></template>
                </n-button>
            </n-button-group>
            <n-button-group size="small">
                <n-button
                    v-for="item in groups.math"
                    :key="item.command"
                    quaternary
                    :title="item.title"
                    :data-testid="item.testId"
                    @click="press(item)"
                >
                    <template #icon><Icon :name="item.icon" /></template>
                </n-button>
            </n-button-group>
        </template>
        <n-modal
            v-model:show="imageDialog"
            preset="dialog"
            :title="t.imageTitle"
            :positive-text="LIBRARY_TEXT.confirm"
            :negative-text="LIBRARY_TEXT.cancel"
            :on-positive-click="insertImage"
        >
            <n-flex vertical>
                <template v-if="canUpload">
                    <n-button block data-testid="image-upload" @click="uploadImage">
                        <template #icon><Icon name="lucide:upload" /></template>
                        {{ t.imageUpload }}
                    </n-button>
                    <n-divider title-placement="center">
                        <n-text depth="3">{{ t.imageOr }}</n-text>
                    </n-divider>
                </template>
                <n-input
                    v-model:value="imageUrl"
                    autofocus
                    :placeholder="t.imagePlaceholder"
                    :input-props="{ name: 'image-url', autocomplete: 'off' }"
                    data-testid="image-url"
                    @keydown.enter.prevent="insertImage"
                />
            </n-flex>
        </n-modal>
    </n-flex>
</template>
