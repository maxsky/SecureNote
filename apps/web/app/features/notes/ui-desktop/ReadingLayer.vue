<!--
    桌面的全屏阅读（D49）：盖住整个应用界面的只读阅读层。顶栏是笔记标题、目录开关、铺满屏幕（浏览器支持时）、退出；
    下面是只读渲染器画的正文，限宽居中；目录开着时在右边一栏。本篇有没加载的外部媒体时正文上面一行「全部加载」；
    底部留白和编辑页一样按设置（core/end-space.ts），跳到靠后的标题时它也能往上滚。
    流程（打开、读内容、两种全屏、Esc、什么时候自动关）在 notes/core/useReadingLayer.ts，这里只画。

    放在 body 下面（Teleport），背后的整个应用在它开着时不可操作（inert）。
-->
<script setup lang="ts">
import type { ExternalMediaPolicy } from '@securenote/editor';
import type { ViewerExposed } from '@securenote/editor/vue/viewer';
import { defineAsyncComponent, useTemplateRef, watch } from 'vue';
import { BODY_MAX_WIDTH_PX } from '../core/body-width';
import { useEndSpace } from '../core/end-space';
import { OUTLINE_PANEL_WIDTH_PX } from '../core/outline-panel';
import { LIBRARY_TEXT } from '../core/texts';
import type { ReadingLayerModel } from '../core/useReadingLayer';
import ExternalMediaNotice from './ExternalMediaNotice.vue';
import OutlinePanel from './OutlinePanel.vue';

// 只读渲染器是单独的一个代码块：打开全屏阅读时才下载
const SnViewer = defineAsyncComponent(() => import('@securenote/editor/vue/viewer').then((m) => m.SnViewer));

const props = defineProps<{
    model: ReadingLayerModel;
    /** 笔记标题（编辑框里此刻的） */
    title: string;
    theme: 'light' | 'dark';
    externalMedia: ExternalMediaPolicy;
    /** 编辑页上点过「全部加载」：这里也不用再点 */
    externalMediaLoaded: boolean;
    /** 按设置可以加载外部媒体（不是「不加载」） */
    canLoadExternalMedia: boolean;
    attachments: boolean;
}>();
const outlineOpen = defineModel<boolean>('outlineOpen', { required: true });

/** 点了目录里的一项：阅读层的正文滚到那个标题 */
const viewer = useTemplateRef<ViewerExposed>('viewer');
const jump = (id: string) => viewer.value?.scrollToHeading(id);
// 渲染器就绪（文档已经放进去）
watch(viewer, (ready) => {
    if (props.externalMediaLoaded) ready?.loadExternalMedia();
});

const text = LIBRARY_TEXT.editor;

// 底部留白：滚动的这一层是容器，按它的可见高度算；关掉时还是原来的 96 像素
const { hostStyle: endSpace } = useEndSpace();
const CONTENT_STYLE = {
    padding: '32px 24px',
    paddingBottom: 'max(96px, calc(var(--sn-end-space, 0) * 100cqh))',
};
const ARTICLE_STYLE = { maxWidth: `${BODY_MAX_WIDTH_PX}px`, margin: '0 auto' };
</script>

<template>
    <Teleport to="body">
        <Transition name="sn-page" appear>
            <n-el
                v-if="model.isOpen.value"
                tag="div"
                role="dialog"
                aria-modal="true"
                :aria-label="text.reading.label(title || text.titlePlaceholder)"
                style="position: fixed; inset: 0; z-index: 1500"
                data-testid="reading-layer"
                :data-phase="model.phase.value"
                :data-fill-screen="model.filling.value"
            >
                <n-layout position="absolute">
                    <n-layout-header bordered style="height: 56px">
                        <n-flex
                            justify="space-between"
                            align="center"
                            :wrap="false"
                            style="height: 100%; padding: 0 16px"
                        >
                            <n-ellipsis
                                :tooltip="false"
                                style="font-weight: 600; min-width: 0"
                                data-testid="reading-title"
                            >
                                {{ title || text.titlePlaceholder }}
                            </n-ellipsis>
                            <n-flex align="center" size="small" :wrap="false">
                                <n-tooltip>
                                    <template #trigger>
                                        <n-button
                                            quaternary
                                            size="small"
                                            :type="outlineOpen ? 'primary' : 'default'"
                                            :aria-label="text.outline.title"
                                            :aria-pressed="outlineOpen"
                                            data-testid="reading-toggle-outline"
                                            @click="outlineOpen = !outlineOpen"
                                        >
                                            <template #icon><Icon name="lucide:table-of-contents" /></template>
                                        </n-button>
                                    </template>
                                    {{ outlineOpen ? text.outline.hide : text.outline.show }}
                                </n-tooltip>
                                <n-tooltip v-if="model.canFillScreen.value">
                                    <template #trigger>
                                        <n-button
                                            quaternary
                                            size="small"
                                            :aria-label="text.reading.fillScreen"
                                            :aria-pressed="model.filling.value"
                                            data-testid="reading-fill-screen"
                                            @click="model.toggleFullscreen"
                                        >
                                            <template #icon>
                                                <Icon v-if="model.filling.value" name="lucide:minimize" />
                                                <Icon v-else name="lucide:maximize" />
                                            </template>
                                        </n-button>
                                    </template>
                                    {{ model.filling.value ? text.reading.backToWindow : text.reading.fillScreen }}
                                </n-tooltip>
                                <n-tooltip>
                                    <template #trigger>
                                        <n-button size="small" data-testid="reading-close" @click="model.close">
                                            <template #icon><Icon name="lucide:x" /></template>
                                            {{ text.reading.close }}
                                        </n-button>
                                    </template>
                                    {{ text.reading.closeHint }}
                                </n-tooltip>
                            </n-flex>
                        </n-flex>
                    </n-layout-header>
                    <n-layout has-sider sider-placement="right" position="absolute" style="top: 56px">
                        <!-- 正文在这一层里滚动：只读渲染器的「正在看哪一节」、跳到标题都按它算 -->
                        <n-layout-content :style="endSpace" :content-style="CONTENT_STYLE" data-testid="reading-scroll">
                            <!-- 正文限宽（core/body-width.ts，含只读渲染器自己两边各 16 像素的留白），一行不到 50 个字 -->
                            <n-el tag="article" :style="ARTICLE_STYLE">
                                <n-flex v-if="model.phase.value === 'loading'" vertical size="large">
                                    <n-skeleton text style="width: 60%" />
                                    <n-skeleton text :repeat="6" />
                                </n-flex>
                                <n-result
                                    v-else-if="model.phase.value === 'failed'"
                                    status="error"
                                    :title="text.reading.loadFailed"
                                    data-testid="reading-failed"
                                >
                                    <template #footer>
                                        <n-button type="primary" @click="model.retry">{{
                                            text.reading.retry
                                        }}</n-button>
                                    </template>
                                </n-result>
                                <template v-else-if="model.doc.value">
                                    <!-- 和正文的文字对齐：只读渲染器两边各有 16 像素的留白 -->
                                    <ExternalMediaNotice
                                        :pending="model.externalMedia.value.pending"
                                        :can-load="canLoadExternalMedia"
                                        style="margin: 0 16px 8px"
                                        @load="viewer?.loadExternalMedia()"
                                    />
                                    <SnViewer
                                        ref="viewer"
                                        :doc="model.doc.value"
                                        :host="model.host"
                                        :theme="theme"
                                        :external-media="externalMedia"
                                        :attachments="attachments"
                                        data-testid="reading-content"
                                    />
                                </template>
                            </n-el>
                        </n-layout-content>
                        <n-layout-sider
                            bordered
                            :width="OUTLINE_PANEL_WIDTH_PX"
                            :collapsed-width="0"
                            :collapsed="!outlineOpen"
                            :show-trigger="false"
                            collapse-mode="transform"
                            :native-scrollbar="false"
                            content-style="height: 100%"
                        >
                            <OutlinePanel
                                v-if="outlineOpen"
                                :items="model.outline.value"
                                :active-id="model.activeHeading.value"
                                @select="jump"
                            />
                        </n-layout-sider>
                    </n-layout>
                </n-layout>
            </n-el>
        </Transition>
    </Teleport>
</template>
