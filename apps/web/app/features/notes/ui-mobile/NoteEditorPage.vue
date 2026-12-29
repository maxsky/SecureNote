<!--
    移动端的编辑页（docs/14-web-client.md 第 4.2 节）：导航栏（返回、保存状态、分享、更多）、标题、编辑器，最下面是工具栏。
    逻辑全部在 core/useNoteEditorPane.ts，和桌面的编辑栏是同一份；Markdown 笔记没有分栏，只在源码和预览之间切换。
    工具栏右端是目录（从底部弹出）和全屏阅读（占满整页的阅读层，D49）；手机上没有专注编辑，编辑页本来就占满整屏。

    整页摆在可见区域里（utils/helper/visual-viewport.ts）：键盘弹出时页面跟着变矮，工具栏就落在键盘正上方，
    编辑器在中间自己滚动。这是一个占满屏幕的竖排，Vant 没有这种布局组件，所以外面一层用了最少的样式。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import '@securenote/editor/style.css';
import { computed, defineAsyncComponent, ref, useTemplateRef, watch } from 'vue';
import { useVisualViewport } from '../../../utils/helper/visual-viewport';
import { SHELL_TEXT } from '../../shell/core/texts';
import MenuSheet from '../../shell/ui-mobile/MenuSheet.vue';
import { vantOverlayOpen } from '../../shell/ui-mobile/overlay';
import { tagType } from '../../shell/ui-mobile/tone';
import WriteProtectionNotice from '../../shell/ui-mobile/WriteProtectionNotice.vue';
import { LIBRARY_TEXT } from '../core/texts';
import { useEndSpace } from '../core/end-space';
import { useLibraryNav } from '../core/useLibraryNav';
import { type EditorHandle, useNoteEditorPane } from '../core/useNoteEditorPane';
import { useReadingLayer } from '../core/useReadingLayer';
import ShareDialog from '../../shares/ui-mobile/ShareDialog.vue';
import EditorToolbar from './EditorToolbar.vue';
import ExternalMediaNotice from './ExternalMediaNotice.vue';
import OutlineSheet from './OutlineSheet.vue';
import ReadingLayer from './ReadingLayer.vue';

// 两种编辑器各自是一个代码块，打开对应类型的笔记时才下载
const RichEditor = defineAsyncComponent(() => import('@securenote/editor/vue/rich').then((m) => m.SnRichEditor));
const MarkdownEditor = defineAsyncComponent(() =>
    import('@securenote/editor/vue/markdown').then((m) => m.SnMarkdownEditor),
);

const nav = useLibraryNav();
const {
    text,
    status,
    note,
    format,
    title,
    onTitleInput,
    editable,
    readOnly,
    readOnlyMessage,
    unsentNotice,
    vaultOfflineNotice,
    saveState,
    saveLabel,
    saveVisible,
    saveTone,
    selection,
    view,
    host,
    attach,
    exec,
    theme,
    externalMediaPolicy,
    readingExternalMedia,
    externalMediaLoaded,
    attachmentsEnabled,
    uploadingLabel,
    attachmentActivity,
    externalMedia,
    canLoadExternalMedia,
    loadExternalMedia,
    saveNow,
    errorMessage,
    reload,
    conflict,
    resolveConflict,
    draftPrompt,
    draftTime,
    restoreDraft,
    discardDraft,
    convertDialog,
    convertTarget,
    convert,
    moreActions,
    canShare,
    outline,
    activeHeading,
    jumpToHeading,
    readable,
    readForReading,
    viewerHost,
    onEnded,
} = useNoteEditorPane(nav.noteId, { views: ['source', 'preview'] });

const editorRef = useTemplateRef<EditorHandle>('editor');
watch(editorRef, (handle) => attach(handle ?? null), { flush: 'post' });

const { height, offsetTop } = useVisualViewport();
const frame = computed(() => ({
    position: 'fixed' as const,
    left: 0,
    right: 0,
    top: `${offsetTop.value}px`,
    height: `${height.value}px`,
    display: 'flex',
    flexDirection: 'column' as const,
    background: 'var(--van-background-2)',
    zIndex: 1,
}));

const moreSheet = ref(false);
const outlineSheet = ref(false);
const reading = useReadingLayer({
    noteId: nav.noteId,
    present: readable,
    read: readForReading,
    onEnded,
    overlayOpen: vantOverlayOpen,
    host: viewerHost,
});
const shareDialog = useTemplateRef<{ open(): void }>('shareDialog');

// 底部留白（设置里调，只对这台设备）：编辑器外面这一层给出比例，留白按它的可见高度算
const { hostStyle: endSpace } = useEndSpace();

/** 草稿：确定是恢复，取消是丢弃；都要关掉 */
function beforeDraftClose(action: string): boolean {
    if (action === 'confirm') void restoreDraft();
    else void discardDraft();
    return true;
}
</script>

<template>
    <div :style="frame" data-testid="pane-editor">
        <van-nav-bar safe-area-inset-top @click-left="nav.up">
            <template #left>
                <van-space :size="2" style="color: var(--van-nav-bar-text-color)">
                    <Icon name="lucide:chevron-left" size="20" data-testid="nav-back" />
                    {{ SHELL_TEXT.mobile.back }}
                </van-space>
            </template>
            <!-- 保存状态的前面可以放页面自己的标识（badge 插槽：私密笔记本） -->
            <template #title>
                <van-space :size="6">
                    <slot name="badge" />
                    <van-tag
                        v-if="saveVisible"
                        :type="tagType(saveTone)"
                        size="medium"
                        data-testid="save-state"
                        :data-state="saveState"
                        @click="saveNow"
                    >
                        {{ saveLabel }}
                    </van-tag>
                </van-space>
            </template>
            <template v-if="canShare || editable" #right>
                <van-space :size="20" style="color: var(--van-nav-bar-icon-color)">
                    <IconButton
                        v-if="canShare"
                        icon="lucide:share-2"
                        :size="20"
                        :label="text.toolbar.share"
                        data-testid="note-share"
                        @click="shareDialog?.open()"
                    />
                    <IconButton
                        v-if="editable"
                        icon="lucide:ellipsis"
                        :size="20"
                        :label="text.toolbar.more"
                        data-testid="note-more"
                        @click="moreSheet = true"
                    />
                </van-space>
            </template>
        </van-nav-bar>
        <WriteProtectionNotice />

        <van-loading v-if="status === 'loading' || status === 'idle'" vertical style="padding: 64px 0" />
        <van-empty v-else-if="status === 'missing'" :description="text.missing" data-testid="note-missing">
            <template #image>
                <Icon name="lucide:file-question" size="64" style="color: var(--van-text-color-3)" />
            </template>
            <van-button round @click="nav.up">{{ text.back }}</van-button>
        </van-empty>
        <van-empty v-else-if="status === 'error'" :description="errorMessage ?? text.loadFailed">
            <template #image>
                <Icon name="lucide:circle-alert" size="64" style="color: var(--van-danger-color)" />
            </template>
            <van-button round type="primary" @click="reload">{{ text.retry }}</van-button>
        </van-empty>
        <template v-else-if="note">
            <van-field
                :model-value="title"
                :readonly="!editable"
                :placeholder="text.titlePlaceholder"
                name="note-title"
                autocomplete="off"
                enterkeyhint="next"
                :border="false"
                input-align="left"
                style="font-size: 22px; font-weight: 600"
                data-testid="note-title"
                @update:model-value="onTitleInput"
            />
            <van-space v-if="uploadingLabel || attachmentActivity" :size="8" style="padding: 0 16px 4px">
                <van-tag v-if="uploadingLabel" type="primary" plain data-testid="uploading">
                    {{ uploadingLabel }}
                </van-tag>
                <van-tag v-if="attachmentActivity" type="primary" plain data-testid="attachment-activity">
                    {{ attachmentActivity }}
                </van-tag>
            </van-space>
            <van-notice-bar
                v-if="readOnlyMessage"
                :text="readOnlyMessage"
                wrapable
                :scrollable="false"
                data-testid="read-only-notice"
            />
            <!-- 新建的这一篇存不到服务器上（断网、暂停写入）：说明它现在在哪里 -->
            <van-notice-bar
                v-if="unsentNotice"
                :text="unsentNotice"
                wrapable
                :scrollable="false"
                data-testid="unsent-notice"
            />
            <!-- 私密笔记本断网时只读：说明为什么改不了、什么时候恢复 -->
            <van-notice-bar
                v-else-if="vaultOfflineNotice"
                :text="vaultOfflineNotice"
                wrapable
                :scrollable="false"
                data-testid="vault-offline-notice"
            />
            <ExternalMediaNotice
                :pending="externalMedia.pending"
                :can-load="canLoadExternalMedia"
                @load="loadExternalMedia"
            />
            <!-- Markdown：源码和预览两个标签，没有分栏 -->
            <van-tabs v-if="format === 'markdown'" v-model:active="view" shrink data-testid="view-switch">
                <van-tab name="source">
                    <template #title
                        ><span data-testid="view-source">{{ text.view.source }}</span></template
                    >
                </van-tab>
                <van-tab name="preview">
                    <template #title
                        ><span data-testid="view-preview">{{ text.view.preview }}</span></template
                    >
                </van-tab>
            </van-tabs>
            <!-- 编辑器占满余下的高度：富文本在这里整体滚动；Markdown 的源码和预览各自滚动，要一个确定的高度 -->
            <div
                v-if="format === 'rich' && readOnly !== 'unknown_format'"
                :style="{
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    ...endSpace,
                }"
            >
                <RichEditor
                    :key="note.id"
                    ref="editor"
                    :host="host"
                    :theme="theme"
                    :external-media="externalMediaPolicy"
                    :attachments="attachmentsEnabled"
                    data-testid="rich-editor"
                />
            </div>
            <div v-else-if="format === 'markdown'" :style="{ flex: 1, minHeight: 0, overflow: 'hidden', ...endSpace }">
                <MarkdownEditor
                    :key="note.id"
                    ref="editor"
                    :host="host"
                    :theme="theme"
                    :view="view"
                    :external-media="externalMediaPolicy"
                    :attachments="attachmentsEnabled"
                    data-testid="markdown-editor"
                />
            </div>
            <EditorToolbar
                v-if="format === 'rich' || format === 'markdown'"
                :format="format"
                :selection="selection"
                :view="view"
                :attachments="attachmentsEnabled"
                :editable="editable"
                :readable="readable"
                style="padding-bottom: env(safe-area-inset-bottom)"
                @exec="exec"
                @outline="outlineSheet = true"
                @read="reading.open"
            />
        </template>
    </div>

    <MenuSheet v-model:show="moreSheet" :actions="moreActions" />
    <OutlineSheet v-model:show="outlineSheet" :items="outline" :active-id="activeHeading" @select="jumpToHeading" />
    <ReadingLayer
        :model="reading"
        :title="title"
        :theme="theme"
        :external-media="readingExternalMedia"
        :external-media-loaded="externalMediaLoaded"
        :can-load-external-media="canLoadExternalMedia"
        :attachments="attachmentsEnabled"
    />
    <ShareDialog ref="shareDialog" :note-id="note?.id ?? null" :note-title="title" />
    <van-dialog
        :show="draftPrompt.show"
        :title="text.draft.title"
        :message="text.draft.message(draftTime)"
        show-cancel-button
        :confirm-button-text="text.draft.restore"
        :cancel-button-text="text.draft.discard"
        :before-close="beforeDraftClose"
        data-testid="draft-prompt"
    />
    <van-dialog
        :show="conflict.show"
        :title="text.conflict.title"
        :show-confirm-button="false"
        data-testid="conflict-dialog"
    >
        <!-- 对话框里放了自己的内容时，Vant 不再显示 message，说明的文字要自己放（用它自己的样式） -->
        <div class="van-dialog__message van-dialog__message--has-title">{{ text.conflict.message }}</div>
        <van-space direction="vertical" fill style="padding: 0 16px 16px">
            <van-button
                block
                round
                type="primary"
                :disabled="conflict.busy"
                data-testid="conflict-copy"
                @click="resolveConflict('copy')"
            >
                {{ text.conflict.copy }}
            </van-button>
            <van-button
                block
                round
                :disabled="conflict.busy"
                data-testid="conflict-overwrite"
                @click="resolveConflict('overwrite')"
            >
                {{ text.conflict.overwrite }}
            </van-button>
            <van-button
                block
                round
                :disabled="conflict.busy"
                data-testid="conflict-discard"
                @click="resolveConflict('discard')"
            >
                {{ text.conflict.discard }}
            </van-button>
        </van-space>
    </van-dialog>
    <van-dialog
        v-model:show="convertDialog.show"
        :title="text.convert.title"
        :show-confirm-button="false"
        close-on-click-overlay
        data-testid="convert-dialog"
    >
        <div class="van-dialog__message van-dialog__message--has-title">
            {{ convertTarget === 'markdown' ? text.convert.toMarkdownLoss : text.convert.toRichLoss }}
        </div>
        <van-space direction="vertical" fill style="padding: 0 16px 16px">
            <van-button
                block
                round
                type="primary"
                :loading="convertDialog.busy"
                data-testid="convert-in-place"
                @click="convert(false)"
            >
                {{ text.convert.inPlace }}
            </van-button>
            <van-button block round :disabled="convertDialog.busy" data-testid="convert-copy" @click="convert(true)">
                {{ text.convert.asCopy }}
            </van-button>
            <van-button block round :disabled="convertDialog.busy" @click="convertDialog.show = false">
                {{ LIBRARY_TEXT.cancel }}
            </van-button>
        </van-space>
    </van-dialog>
</template>
