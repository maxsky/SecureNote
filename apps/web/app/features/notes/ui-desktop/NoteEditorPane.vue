<!-- 桌面的编辑栏：标题、工具栏、编辑器。按笔记类型显示富文本编辑器或 Markdown 源码编辑器。 -->
<script setup lang="ts">
import '@securenote/editor/style.css';
import { computed, defineAsyncComponent, toRef, useTemplateRef, watch } from 'vue';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { runMenuAction } from '../../shell/core/menu';
import { toDropdownOptions } from '../../shell/ui-desktop/menu-options';
import { naiveOverlayOpen } from '../../shell/ui-desktop/overlay';
import { centeredBodyStyle, centeredTitleStyle, useFocusBodyWidth } from '../core/body-width';
import { useEndSpace } from '../core/end-space';
import { useFocusMode } from '../core/focus-mode';
import { OUTLINE_PANEL_WIDTH_PX, useOutlinePanelOpen } from '../core/outline-panel';
import { type EditorHandle, useNoteEditorPane } from '../core/useNoteEditorPane';
import { useReadingLayer } from '../core/useReadingLayer';
import ShareDialog from '../../shares/ui-desktop/ShareDialog.vue';
import EditorToolbar from './EditorToolbar.vue';
import ExternalMediaNotice from './ExternalMediaNotice.vue';
import OutlinePanel from './OutlinePanel.vue';
import ReadingLayer from './ReadingLayer.vue';
import ViewActions from './ViewActions.vue';

const props = defineProps<{ noteId: string | null }>();

// 两种编辑器各自是一个代码块，打开对应类型的笔记时才下载
const RichEditor = defineAsyncComponent(() => import('@securenote/editor/vue/rich').then((m) => m.SnRichEditor));
const MarkdownEditor = defineAsyncComponent(() =>
    import('@securenote/editor/vue/markdown').then((m) => m.SnMarkdownEditor),
);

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
    canShare,
    uploadingLabel,
    attachmentActivity,
    externalMedia,
    canLoadExternalMedia,
    loadExternalMedia,
    saveNow,
    errorMessage,
    reload,
    back,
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
    outline,
    activeHeading,
    jumpToHeading,
    readable,
    readForReading,
    viewerHost,
    onEnded,
} = useNoteEditorPane(toRef(props, 'noteId'));

// 编辑器组件是异步加载的。模板引用有值的时刻比它的挂载还早一点（那时编辑器还没有创建），
// 所以等这一轮渲染全部完成之后再接上
const editorRef = useTemplateRef<EditorHandle>('editor');
watch(editorRef, (handle) => attach(handle ?? null), { flush: 'post' });

const shareDialog = useTemplateRef<{ open(): void }>('shareDialog');

// 底部留白（设置里调，只对这台设备）：编辑器外面这一层给出比例，留白按它的可见高度算
const { hostStyle: endSpace } = useEndSpace();

// ---------------------------------------------------------------- 目录、专注编辑、全屏阅读（D49）

const outlineOpen = useOutlinePanelOpen();
const noteId = toRef(props, 'noteId');
const reading = useReadingLayer({
    noteId,
    present: readable,
    read: readForReading,
    onEnded,
    overlayOpen: naiveOverlayOpen,
    host: viewerHost,
});
const screenLock = useScreenLockStore();
const focus = useFocusMode({
    noteId,
    overlayOpen: naiveOverlayOpen,
    covered: () => reading.isOpen.value || screenLock.locked || screenLock.covered,
});
// 专注编辑时正文限宽居中还是铺满（记在这台设备上）。限宽时标题和正文的字左边对齐、在同一栏里，工具栏照旧横跨；
// 不在专注编辑时不限
const focusWidth = useFocusBodyWidth();
const centered = computed(() => focus.active.value && focusWidth.width.value === 'centered');
/** Markdown 分栏时并排两栏 */
const columns = computed(() => (format.value === 'markdown' && view.value === 'split' ? 2 : 1));
const bodyStyle = computed(() => (centered.value ? centeredBodyStyle(columns.value) : undefined));
const titleStyle = computed(() =>
    centered.value
        ? centeredTitleStyle(columns.value, outlineOpen.value && readable.value ? OUTLINE_PANEL_WIDTH_PX : 0)
        : null,
);
const OUTLINE_ASIDE_STYLE = {
    flex: 'none',
    width: `${OUTLINE_PANEL_WIDTH_PX}px`,
    height: '100%',
    borderLeft: '1px solid var(--divider-color)',
};

const moreOptions = computed(() => toDropdownOptions(moreActions.value));
const onMore = (key: string) => runMenuAction(moreActions.value, key);

const TITLE_INPUT_THEME = {
    color: 'transparent',
    colorFocus: 'transparent',
    colorDisabled: 'transparent',
    paddingLarge: '0',
    // 笔记标题比正文里常用的二级标题（21px）大，主次才不颠倒；两端都是 22px
    fontSizeLarge: '22px',
    heightLarge: '40px',
} as const;
</script>

<template>
    <n-flex vertical :size="0" :wrap="false" style="height: 100%" data-testid="pane-editor">
        <n-empty v-if="status === 'idle'" :description="text.empty" style="padding: 48px 16px">
            <template #icon>
                <Icon name="lucide:file-pen-line" />
            </template>
        </n-empty>
        <n-flex v-else-if="status === 'loading'" justify="center" style="padding: 64px 0">
            <n-spin />
        </n-flex>
        <n-result
            v-else-if="status === 'missing'"
            status="404"
            :description="text.missing"
            style="padding: 48px 16px"
            data-testid="note-missing"
        >
            <template #footer>
                <n-button @click="back">{{ text.back }}</n-button>
            </template>
        </n-result>
        <n-result
            v-else-if="status === 'error'"
            status="error"
            :title="text.loadFailed"
            :description="errorMessage ?? undefined"
            style="padding: 48px 16px"
        >
            <template #footer>
                <n-button type="primary" @click="reload">{{ text.retry }}</n-button>
            </template>
        </n-result>
        <template v-else-if="note">
            <!-- 编辑区的左边线是 16px：标题的文字、工具栏的第一个图标、正文都从这里开始 -->
            <n-flex align="center" :wrap="false" style="padding: 8px 16px 0" :style="titleStyle?.row">
                <!-- 标题是一行大字，不是表单里的输入框：底色透明、左边不留内边距。
                     不这样的话，深色下输入框的灰底会把标题框成一块，文字也比正文多缩进一截 -->
                <n-input
                    :value="title"
                    size="large"
                    :bordered="false"
                    :theme-overrides="TITLE_INPUT_THEME"
                    :readonly="!editable"
                    :placeholder="text.titlePlaceholder"
                    :input-props="{ name: 'note-title', autocomplete: 'off', style: 'font-weight: 600' }"
                    style="flex: 1"
                    :style="titleStyle?.title"
                    data-testid="note-title"
                    @update:value="onTitleInput"
                />
                <n-tag v-if="uploadingLabel" size="small" :bordered="false" type="info" data-testid="uploading">
                    {{ uploadingLabel }}
                </n-tag>
                <n-tag
                    v-if="attachmentActivity"
                    size="small"
                    :bordered="false"
                    type="info"
                    data-testid="attachment-activity"
                >
                    {{ attachmentActivity }}
                </n-tag>
                <n-tag
                    v-if="saveVisible"
                    size="small"
                    :bordered="false"
                    :type="saveTone"
                    style="cursor: pointer"
                    data-testid="save-state"
                    :data-state="saveState"
                    @click="saveNow"
                >
                    {{ saveLabel }}
                </n-tag>
                <n-button
                    v-if="canShare"
                    quaternary
                    circle
                    size="small"
                    :title="text.toolbar.share"
                    data-testid="note-share"
                    @click="shareDialog?.open()"
                >
                    <template #icon>
                        <Icon name="lucide:share-2" />
                    </template>
                </n-button>
                <n-dropdown v-if="editable" trigger="click" :options="moreOptions" @select="onMore">
                    <n-button quaternary circle size="small" :title="text.toolbar.more" data-testid="note-more">
                        <template #icon>
                            <Icon name="lucide:ellipsis" />
                        </template>
                    </n-button>
                </n-dropdown>
            </n-flex>
            <!-- 格式按钮在左（能编辑时才有），目录、专注编辑、全屏阅读在右端，只读的笔记也有 -->
            <n-flex
                v-if="format === 'rich' || format === 'markdown'"
                justify="end"
                align="flex-start"
                :wrap="false"
                :size="0"
            >
                <EditorToolbar
                    v-if="editable"
                    v-model:view="view"
                    :format="format"
                    :selection="selection"
                    :attachments="attachmentsEnabled"
                    style="flex: 1; min-width: 0"
                    @exec="exec"
                />
                <ViewActions
                    :outline-open="outlineOpen"
                    :focus-active="focus.active.value"
                    :focus-width="focusWidth.width.value"
                    :readable="readable"
                    @toggle-outline="outlineOpen = !outlineOpen"
                    @toggle-focus="focus.toggle"
                    @toggle-focus-width="focusWidth.toggle"
                    @read="reading.open"
                />
            </n-flex>
            <n-alert
                v-if="readOnlyMessage"
                type="warning"
                :bordered="false"
                :show-icon="false"
                style="margin: 8px 16px"
                data-testid="read-only-notice"
            >
                {{ readOnlyMessage }}
            </n-alert>
            <!-- 新建的这一篇存不到服务器上（断网、暂停写入）：说明它现在在哪里 -->
            <n-alert
                v-if="unsentNotice"
                type="warning"
                :bordered="false"
                :show-icon="false"
                style="margin: 8px 16px"
                data-testid="unsent-notice"
            >
                {{ unsentNotice }}
            </n-alert>
            <!-- 私密笔记本断网时只读：说明为什么改不了、什么时候恢复 -->
            <n-alert
                v-else-if="vaultOfflineNotice"
                type="warning"
                :bordered="false"
                :show-icon="false"
                style="margin: 8px 16px"
                data-testid="vault-offline-notice"
            >
                {{ vaultOfflineNotice }}
            </n-alert>
            <ExternalMediaNotice
                :pending="externalMedia.pending"
                :can-load="canLoadExternalMedia"
                style="margin: 4px 16px"
                @load="loadExternalMedia"
            />
            <n-divider style="margin: 4px 0 0" />
            <!-- 编辑器和右侧的目录栏占满余下的高度 -->
            <n-flex :wrap="false" :size="0" style="flex: 1; min-height: 0">
                <!-- 富文本整体滚动；Markdown 的源码和预览各自滚动，所以它需要一个确定的高度 -->
                <!-- 内容至少占满可见高度：点在正文下方的空白处也能开始输入（编辑器的样式里有对应的一半） -->
                <n-scrollbar
                    v-if="format === 'rich' && readOnly !== 'unknown_format'"
                    :style="{ flex: 1, minWidth: 0, height: '100%', ...endSpace }"
                    content-style="min-height: 100%; display: flex; flex-direction: column"
                >
                    <RichEditor
                        :key="note.id"
                        ref="editor"
                        :style="bodyStyle"
                        :host="host"
                        :theme="theme"
                        :external-media="externalMediaPolicy"
                        :attachments="attachmentsEnabled"
                        data-testid="rich-editor"
                    />
                </n-scrollbar>
                <n-el
                    v-else-if="format === 'markdown'"
                    :style="{ flex: 1, minWidth: 0, height: '100%', overflow: 'hidden', ...endSpace }"
                >
                    <MarkdownEditor
                        :key="note.id"
                        ref="editor"
                        :style="bodyStyle"
                        :host="host"
                        :theme="theme"
                        :view="view"
                        :external-media="externalMediaPolicy"
                        :attachments="attachmentsEnabled"
                        data-testid="markdown-editor"
                    />
                </n-el>
                <!-- 目录栏：分隔线和编辑区上面那条同色 -->
                <n-el v-if="outlineOpen && readable" tag="aside" :style="OUTLINE_ASIDE_STYLE">
                    <OutlinePanel :items="outline" :active-id="activeHeading" @select="jumpToHeading" />
                </n-el>
            </n-flex>
        </template>

        <n-modal
            :show="draftPrompt.show"
            preset="dialog"
            type="info"
            :title="text.draft.title"
            :content="text.draft.message(draftTime)"
            :positive-text="text.draft.restore"
            :negative-text="text.draft.discard"
            :mask-closable="false"
            :closable="false"
            data-testid="draft-prompt"
            @positive-click="restoreDraft"
            @negative-click="discardDraft"
        />
        <n-modal
            :show="conflict.show"
            preset="card"
            :title="text.conflict.title"
            :mask-closable="false"
            :closable="false"
            style="max-width: 480px"
            data-testid="conflict-dialog"
        >
            <n-flex vertical>
                <n-text>{{ text.conflict.message }}</n-text>
                <n-button
                    block
                    type="primary"
                    :disabled="conflict.busy"
                    data-testid="conflict-copy"
                    @click="resolveConflict('copy')"
                >
                    {{ text.conflict.copy }}
                </n-button>
                <n-button
                    block
                    :disabled="conflict.busy"
                    data-testid="conflict-overwrite"
                    @click="resolveConflict('overwrite')"
                >
                    {{ text.conflict.overwrite }}
                </n-button>
                <n-button
                    block
                    :disabled="conflict.busy"
                    data-testid="conflict-discard"
                    @click="resolveConflict('discard')"
                >
                    {{ text.conflict.discard }}
                </n-button>
            </n-flex>
        </n-modal>
        <n-modal
            v-model:show="convertDialog.show"
            preset="card"
            :title="text.convert.title"
            style="max-width: 480px"
            data-testid="convert-dialog"
        >
            <n-flex vertical>
                <n-text>{{
                    convertTarget === 'markdown' ? text.convert.toMarkdownLoss : text.convert.toRichLoss
                }}</n-text>
                <n-flex justify="end">
                    <n-button :disabled="convertDialog.busy" data-testid="convert-copy" @click="convert(true)">
                        {{ text.convert.asCopy }}
                    </n-button>
                    <n-button
                        type="primary"
                        :loading="convertDialog.busy"
                        data-testid="convert-in-place"
                        @click="convert(false)"
                    >
                        {{ text.convert.inPlace }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-modal>
        <ShareDialog ref="shareDialog" :note-id="note?.id ?? null" :note-title="title" />
        <ReadingLayer
            v-model:outline-open="outlineOpen"
            :model="reading"
            :title="title"
            :theme="theme"
            :external-media="readingExternalMedia"
            :external-media-loaded="externalMediaLoaded"
            :can-load-external-media="canLoadExternalMedia"
            :attachments="attachmentsEnabled"
        />
    </n-flex>
</template>
