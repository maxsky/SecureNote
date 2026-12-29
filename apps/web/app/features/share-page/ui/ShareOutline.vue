<!--
    分享页的目录（D49）。分享页不用界面库，这里的样式是手写的，颜色用分享页的变量（明暗跟着访客的系统）。

    宽屏：正文右边的一栏，随页面滚动时固定在可见区域里；栏头可以收起，收起后右下角是一个圆按钮，点了再展开。
    窄屏：右下角的圆按钮，点了从底部弹出（原生的 <dialog>：Esc、点外面都能关），点一项跳过去并收起。
    返回（浏览器的后退、手机的返回手势）先收起弹层，不离开分享页（shell/core/useCloseOnBack.ts，和编辑页的目录弹层一样）。
    展开还是收起只存在这个浏览器里（open 由页面用 useLocalStorage 记着）。
    只管画：目录（items）、正在看的那一节（activeId），点了一项发出 select，滚到哪里由页面决定。
-->
<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { OutlineItem } from '@securenote/editor';
import { OUTLINE_INDENT_PX, outlineRows } from '../../../utils/helper/outline';
import { useCloseOnBack } from '../../shell/core/useCloseOnBack';
import { SHARE_PAGE_TEXT } from '../core/texts';

const props = defineProps<{
    items: readonly OutlineItem[];
    activeId: string | null;
    /** 宽屏：目录放在正文右边的一栏 */
    wide: boolean;
}>();
/** 宽屏时那一栏展开着 */
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ select: [id: string] }>();

const text = SHARE_PAGE_TEXT.outline;
const rows = computed(() => outlineRows(props.items, text.untitledHeading));
const side = computed(() => props.wide && open.value);
/** 每一项左边的内边距：最高一级的文字和栏头的「目录」对齐（左边线 2px + 10px = 12px），每深一级多 12px */
const indent = (depth: number) => `${10 + depth * OUTLINE_INDENT_PX}px`;

const sideList = useTemplateRef<HTMLElement>('sideList');
const sheet = useTemplateRef<HTMLDialogElement>('sheet');
const sheetList = useTemplateRef<HTMLElement>('sheetList');
/** 窄屏的弹层开着。<dialog> 怎么关的都会发出 close（Esc、点外面、Android 的返回键也是），这里跟着它 */
const sheetOpen = ref(false);
useCloseOnBack(sheetOpen, () => sheet.value?.close());

/** 把正在看的那一项滚到看得见的地方 */
function revealActive(list: HTMLElement | null, block: 'center' | 'nearest'): void {
    if (props.activeId === null) return;
    list?.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(props.activeId)}"]`)?.scrollIntoView({ block });
}

async function show(): Promise<void> {
    if (props.wide) {
        open.value = true;
        return;
    }
    sheet.value?.showModal();
    sheetOpen.value = sheet.value?.open ?? false;
    await nextTick();
    revealActive(sheetList.value, 'center');
}

function pick(id: string): void {
    if (sheet.value?.open) sheet.value.close();
    emit('select', id);
}

/** 点在弹层外面（遮罩上）时收起：遮罩的点击落在 <dialog> 自己身上 */
function onSheetClick(event: MouseEvent): void {
    if (event.target === sheet.value) sheet.value?.close();
}

// 从窄屏变成宽屏（转屏、拉宽窗口）时收起弹层。弹层接着就从页面上拿掉了，等不到它的 close 事件
watch(
    () => props.wide,
    (wide) => {
        if (!wide) return;
        if (sheet.value?.open) sheet.value.close();
        sheetOpen.value = false;
    },
);
watch(
    () => props.activeId,
    async () => {
        await nextTick();
        if (side.value) revealActive(sideList.value, 'nearest');
    },
);
</script>

<template>
    <aside v-if="side" class="outline-side" data-testid="share-outline">
        <div class="outline-head">
            <h2 class="outline-title">{{ text.title }}</h2>
            <button
                type="button"
                class="outline-icon-button"
                :aria-label="text.hide"
                :title="text.hide"
                data-testid="share-outline-hide"
                @click="open = false"
            >
                <Icon name="lucide:panel-right-close" size="18" />
            </button>
        </div>
        <nav ref="sideList" class="outline-nav" :aria-label="text.title">
            <ol class="outline-list">
                <li v-for="row in rows" :key="row.id">
                    <button
                        type="button"
                        class="outline-item"
                        :class="{ 'outline-item-empty': row.empty }"
                        :style="{ paddingLeft: indent(row.depth) }"
                        :title="row.label"
                        :aria-current="row.id === activeId ? 'location' : undefined"
                        :data-outline-id="row.id"
                        :data-active="row.id === activeId"
                        data-testid="share-outline-item"
                        @click="pick(row.id)"
                    >
                        {{ row.label }}
                    </button>
                </li>
            </ol>
        </nav>
    </aside>
    <template v-else>
        <button
            type="button"
            class="outline-fab"
            :aria-label="text.show"
            :title="text.show"
            aria-haspopup="dialog"
            data-testid="share-outline-open"
            @click="show"
        >
            <Icon name="lucide:table-of-contents" size="20" />
        </button>
        <dialog
            ref="sheet"
            class="outline-sheet"
            :aria-label="text.title"
            data-testid="share-outline-sheet"
            @click="onSheetClick"
            @close="sheetOpen = false"
        >
            <div class="outline-head">
                <h2 class="outline-title">{{ text.title }}</h2>
                <button
                    type="button"
                    class="outline-icon-button"
                    :aria-label="text.close"
                    :title="text.close"
                    data-testid="share-outline-close"
                    @click="sheet?.close()"
                >
                    <Icon name="lucide:x" size="20" />
                </button>
            </div>
            <nav ref="sheetList" class="outline-nav" :aria-label="text.title">
                <ol class="outline-list">
                    <li v-for="row in rows" :key="row.id">
                        <button
                            type="button"
                            class="outline-item"
                            :class="{ 'outline-item-empty': row.empty }"
                            :style="{ paddingLeft: indent(row.depth) }"
                            :aria-current="row.id === activeId ? 'location' : undefined"
                            :data-outline-id="row.id"
                            :data-active="row.id === activeId"
                            data-testid="share-outline-item"
                            @click="pick(row.id)"
                        >
                            {{ row.label }}
                        </button>
                    </li>
                </ol>
            </nav>
        </dialog>
    </template>
</template>

<style scoped>
/* 宽屏的一栏：随页面滚动时贴在可见区域的顶部，太长时自己滚 */
.outline-side {
    position: sticky;
    top: 24px;
    align-self: start;
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 48px);
    max-height: calc(100dvh - 48px);
}

.outline-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 0 8px 12px;
}

.outline-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--share-muted);
}

.outline-nav {
    min-height: 0;
    overflow-y: auto;
}

.outline-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 一项：左边一道竖线的位置先空着，正在看的那一项才有颜色 */
.outline-item {
    display: block;
    box-sizing: border-box;
    width: 100%;
    padding: 4px 8px;
    border: 0;
    border-left: 2px solid transparent;
    border-radius: 0 4px 4px 0;
    color: var(--share-muted);
    background: none;
    font: inherit;
    font-size: 13px;
    line-height: 1.6;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
}

/* 悬停的样式只给有鼠标的设备：手机上点过之后它会一直留着 */
@media (hover: hover) {
    .outline-item:hover,
    .outline-icon-button:hover {
        color: var(--share-text);
        background: var(--share-surface);
    }
}

.outline-item[aria-current='location'] {
    border-left-color: var(--share-accent);
    color: var(--share-accent);
    font-weight: 500;
}

.outline-item-empty {
    font-style: italic;
}

.outline-item:focus-visible,
.outline-icon-button:focus-visible,
.outline-fab:focus-visible {
    outline: 2px solid var(--share-accent);
    outline-offset: -2px;
}

.outline-icon-button {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    color: var(--share-muted);
    background: none;
    cursor: pointer;
}

/* 右下角的圆按钮：避开手机底部的手势条 */
.outline-fab {
    position: fixed;
    right: max(16px, env(safe-area-inset-right));
    bottom: max(16px, env(safe-area-inset-bottom));
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 1px solid var(--share-border);
    border-radius: 50%;
    color: var(--share-text);
    background: var(--share-bg);
    box-shadow: 0 2px 8px rgb(0 0 0 / 12%);
    cursor: pointer;
}

/* 窄屏的弹层：贴着底边，最高七成屏幕，里面的列表自己滚 */
.outline-sheet {
    box-sizing: border-box;
    width: 100%;
    max-width: 100%;
    max-height: 70vh;
    max-height: 70dvh;
    margin: auto 0 0;
    padding: 12px 8px max(16px, env(safe-area-inset-bottom));
    border: 0;
    border-radius: 12px 12px 0 0;
    color: var(--share-text);
    background: var(--share-bg);
}

.outline-sheet[open] {
    display: flex;
    flex-direction: column;
}

.outline-sheet::backdrop {
    background: rgb(0 0 0 / 40%);
}

/* 手指点的：每一项至少 44px 高；弹层里只有目录，用正文的颜色 */
.outline-sheet .outline-item {
    padding-top: 10px;
    padding-bottom: 10px;
    font-size: 15px;
}

.outline-sheet .outline-item:not([aria-current='location']) {
    color: var(--share-text);
}

.outline-sheet .outline-title {
    font-size: 15px;
    color: var(--share-text);
}
</style>
