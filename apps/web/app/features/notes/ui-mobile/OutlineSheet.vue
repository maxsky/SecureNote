<!--
    手机的目录（D49）：从底部弹出，列出标题，点一项发出 select 并收起。编辑页和全屏阅读共用。
    只管画：目录（items）、正在看的那一节（activeId），滚到哪里由用到它的地方决定。
    各项按级别缩进（从这篇里最高的一级算起）；正在看的那一项是主色、左边一道竖线，并标成 aria-current，打开时滚到它。
    返回（浏览器的后退、系统的返回手势）先收起它，不离开这一页（shell/core/useCloseOnBack.ts）。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import type { OutlineItem } from '@securenote/editor';
import { OUTLINE_INDENT_PX, outlineRows } from '../../../utils/helper/outline';
import { useCloseOnBack } from '../../shell/core/useCloseOnBack';
import { LIBRARY_TEXT } from '../core/texts';

const props = defineProps<{
    items: readonly OutlineItem[];
    activeId: string | null;
}>();
const show = defineModel<boolean>('show', { required: true });
const emit = defineEmits<{ select: [id: string] }>();

useCloseOnBack(show, () => {
    show.value = false;
});

const text = LIBRARY_TEXT.editor.outline;
const rows = computed(() => outlineRows(props.items, text.untitledHeading));

/** 每一行左边的内边距：和别的列表一样 16px 起，每深一级多 12px */
const indent = (depth: number) => `${16 + depth * OUTLINE_INDENT_PX}px`;

function pick(id: string): void {
    // 先收起再跳：面板收起的同时正文开始滚动
    show.value = false;
    emit('select', id);
}

// 打开时把正在看的那一项滚到看得见的地方
const list = useTemplateRef<HTMLElement>('list');
watch(show, async (open) => {
    if (!open || props.activeId === null) return;
    await nextTick();
    const target = list.value?.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(props.activeId)}"]`);
    target?.scrollIntoView({ block: 'center' });
});
</script>

<template>
    <van-popup
        v-model:show="show"
        position="bottom"
        round
        safe-area-inset-bottom
        :style="{ maxHeight: '70%', display: 'flex', flexDirection: 'column' }"
        :aria-label="text.title"
        data-testid="outline-sheet"
    >
        <van-nav-bar :title="text.title" :border="false">
            <template #right>
                <IconButton
                    icon="lucide:x"
                    :size="20"
                    tabindex="0"
                    :label="text.close"
                    style="color: var(--van-text-color-2)"
                    data-testid="outline-close"
                    @click="show = false"
                    @keydown.enter="show = false"
                />
            </template>
        </van-nav-bar>
        <van-cell
            v-if="rows.length === 0"
            :title="text.empty"
            :border="false"
            title-style="color: var(--van-text-color-3)"
            style="padding-bottom: 24px"
            data-testid="outline-empty"
        />
        <nav v-else ref="list" :aria-label="text.title" style="overflow-y: auto; padding-bottom: 8px">
            <van-cell
                v-for="row in rows"
                :key="row.id"
                :title="row.label"
                clickable
                :border="false"
                :aria-current="row.id === activeId ? 'location' : undefined"
                :data-outline-id="row.id"
                :data-active="row.id === activeId"
                data-testid="outline-item"
                :style="{
                    paddingLeft: indent(row.depth),
                    boxShadow: row.id === activeId ? 'inset 3px 0 0 var(--van-primary-color)' : undefined,
                }"
                :title-style="{
                    color: row.id === activeId ? 'var(--van-primary-color)' : undefined,
                    fontWeight: row.id === activeId ? 500 : undefined,
                    opacity: row.empty ? 0.6 : undefined,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                }"
                @click="pick(row.id)"
            />
        </nav>
    </van-popup>
</template>
