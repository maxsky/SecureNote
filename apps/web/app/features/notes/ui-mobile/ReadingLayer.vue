<!--
    手机的全屏阅读（D49）：占满整页的只读阅读层。导航栏左边退出，中间是笔记标题，右边是目录和铺满屏幕（浏览器支持时；
    iPhone 的 Safari 没有）。正文由只读渲染器画，在下面这一块里滚动；目录从底部弹出，点一项跳过去并收起。
    本篇有没加载的外部媒体时正文上面一行「全部加载」；底部留白和编辑页一样按设置（core/end-space.ts）。
    返回（浏览器的后退、系统的返回手势）先关掉它（shell/core/useCloseOnBack.ts），目录开着时先关目录。
    流程（打开、读内容、两种全屏、什么时候自动关）在 notes/core/useReadingLayer.ts，这里只画。

    放在 body 下面（Teleport），背后的整个应用在它开着时不可操作（inert）。整页的竖排 Vant 没有对应的布局组件，
    外面一层用了最少的样式，和编辑页一样。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import type { ExternalMediaPolicy } from '@securenote/editor';
import type { ViewerExposed } from '@securenote/editor/vue/viewer';
import { defineAsyncComponent, ref, useTemplateRef, watch } from 'vue';
import { useCloseOnBack } from '../../shell/core/useCloseOnBack';
import { useEndSpace } from '../core/end-space';
import { LIBRARY_TEXT } from '../core/texts';
import type { ReadingLayerModel } from '../core/useReadingLayer';
import ExternalMediaNotice from './ExternalMediaNotice.vue';
import OutlineSheet from './OutlineSheet.vue';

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

/** 点了目录里的一项：阅读层的正文滚到那个标题 */
const viewer = useTemplateRef<ViewerExposed>('viewer');
const jump = (id: string) => viewer.value?.scrollToHeading(id);
// 渲染器就绪（文档已经放进去）
watch(viewer, (ready) => {
    if (props.externalMediaLoaded) ready?.loadExternalMedia();
});

const text = LIBRARY_TEXT.editor;
const outlineSheet = ref(false);

// 返回先关掉阅读层（里面的目录弹层自己也是这样，开着时先关它）
useCloseOnBack(props.model.isOpen, props.model.close);

// 底部留白：滚动的那一块是容器，按它的可见高度算
const { hostStyle: endSpace } = useEndSpace();
</script>

<template>
    <Teleport to="body">
        <Transition name="sn-page" appear>
            <div
                v-if="model.isOpen.value"
                role="dialog"
                aria-modal="true"
                :aria-label="text.reading.label(title || text.titlePlaceholder)"
                style="
                    position: fixed;
                    inset: 0;
                    z-index: 1500;
                    display: flex;
                    flex-direction: column;
                    background: var(--van-background-2);
                "
                data-testid="reading-layer"
                :data-phase="model.phase.value"
                :data-fill-screen="model.filling.value"
            >
                <van-nav-bar safe-area-inset-top @click-left="model.close">
                    <template #title>
                        <span data-testid="reading-title">{{ title || text.titlePlaceholder }}</span>
                    </template>
                    <template #left>
                        <van-space :size="2" style="color: var(--van-nav-bar-text-color)" data-testid="reading-close">
                            <Icon name="lucide:x" size="20" />
                            {{ text.reading.close }}
                        </van-space>
                    </template>
                    <template #right>
                        <van-space :size="20" style="color: var(--van-nav-bar-icon-color)">
                            <IconButton
                                icon="lucide:table-of-contents"
                                :size="20"
                                tabindex="0"
                                :label="text.outline.title"
                                data-testid="reading-toggle-outline"
                                @click="outlineSheet = true"
                                @keydown.enter="outlineSheet = true"
                            />
                            <template v-if="model.canFillScreen.value">
                                <IconButton
                                    v-if="model.filling.value"
                                    icon="lucide:minimize"
                                    :size="20"
                                    tabindex="0"
                                    :label="text.reading.backToWindow"
                                    data-testid="reading-fill-screen"
                                    @click="model.toggleFullscreen"
                                    @keydown.enter="model.toggleFullscreen"
                                />
                                <IconButton
                                    v-else
                                    icon="lucide:maximize"
                                    :size="20"
                                    tabindex="0"
                                    :label="text.reading.fillScreen"
                                    data-testid="reading-fill-screen"
                                    @click="model.toggleFullscreen"
                                    @keydown.enter="model.toggleFullscreen"
                                />
                            </template>
                        </van-space>
                    </template>
                </van-nav-bar>
                <!-- 正文在这一块里滚动：只读渲染器的「正在看哪一节」、跳到标题都按它算。左右的留白是渲染器自己的 16 像素，和编辑页一样 -->
                <div :style="{ flex: 1, minHeight: 0, overflowY: 'auto', ...endSpace }" data-testid="reading-scroll">
                    <!-- 留白放在里面这一层：容器的高度单位只对里面的元素起作用（容器自己不留内边距，按它的整个高度算） -->
                    <div
                        style="
                            padding: 8px 0
                                max(calc(32px + env(safe-area-inset-bottom)), calc(var(--sn-end-space, 0) * 100cqh));
                        "
                    >
                        <van-skeleton v-if="model.phase.value === 'loading'" title :row="6" />
                        <van-empty
                            v-else-if="model.phase.value === 'failed'"
                            :description="text.reading.loadFailed"
                            data-testid="reading-failed"
                        >
                            <template #image>
                                <Icon name="lucide:circle-alert" size="64" style="color: var(--van-danger-color)" />
                            </template>
                            <van-button round type="primary" @click="model.retry">{{ text.reading.retry }}</van-button>
                        </van-empty>
                        <template v-else-if="model.doc.value">
                            <ExternalMediaNotice
                                :pending="model.externalMedia.value.pending"
                                :can-load="canLoadExternalMedia"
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
                    </div>
                </div>
                <OutlineSheet
                    v-model:show="outlineSheet"
                    :items="model.outline.value"
                    :active-id="model.activeHeading.value"
                    @select="jump"
                />
            </div>
        </Transition>
    </Teleport>
</template>
