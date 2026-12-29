<!--
    桌面的目录栏（D49）：编辑区右侧、全屏阅读里共用。只管画：目录（items）、正在看的那一节（activeId），
    点了一项发出 select，滚到哪里由用到它的地方决定。
    各项按级别缩进（从这篇里最高的一级算起）；正在看的那一项是主色、左边一道竖线，并标成 aria-current，
    换了一节时如果它不在可见范围里，栏里跟着滚过去。
-->
<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import type { OutlineItem } from '@securenote/editor';
import { OUTLINE_INDENT_PX, outlineRows } from '../../../utils/helper/outline';
import { LIBRARY_TEXT } from '../core/texts';

const props = defineProps<{
    items: readonly OutlineItem[];
    activeId: string | null;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const text = LIBRARY_TEXT.editor.outline;
const rows = computed(() => outlineRows(props.items, text.untitledHeading));

/** 按钮左边的内边距：最高一级的文字和栏头的「目录」对齐（列表左边 8px + 按钮 8px = 16px），每深一级多 12px */
const indent = (depth: number) => `${8 + depth * OUTLINE_INDENT_PX}px`;

const nav = useTemplateRef<HTMLElement>('nav');
watch(
    () => props.activeId,
    async (id) => {
        if (id === null) return;
        await nextTick();
        const target = nav.value?.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(id)}"]`);
        target?.scrollIntoView({ block: 'nearest' });
    },
);
</script>

<template>
    <nav ref="nav" :aria-label="text.title" style="height: 100%" data-testid="outline-panel">
        <n-flex vertical :size="0" :wrap="false" style="height: 100%">
            <n-text strong style="padding: 12px 16px 8px">{{ text.title }}</n-text>
            <n-text v-if="rows.length === 0" depth="3" style="padding: 4px 16px" data-testid="outline-empty">
                {{ text.empty }}
            </n-text>
            <n-scrollbar v-else style="flex: 1; min-height: 0">
                <n-flex vertical :size="2" style="padding: 0 8px 16px">
                    <n-button
                        v-for="row in rows"
                        :key="row.id"
                        quaternary
                        size="small"
                        block
                        :type="row.id === activeId ? 'primary' : 'default'"
                        :title="row.label"
                        :aria-current="row.id === activeId ? 'location' : undefined"
                        :data-outline-id="row.id"
                        :data-active="row.id === activeId"
                        data-testid="outline-item"
                        :style="{
                            justifyContent: 'flex-start',
                            paddingLeft: indent(row.depth),
                            boxShadow: row.id === activeId ? 'inset 2px 0 0 currentColor' : undefined,
                            fontWeight: row.id === activeId ? 500 : undefined,
                        }"
                        @click="emit('select', row.id)"
                    >
                        <!-- 长标题一行放不下时省略，完整的在悬浮提示（title）里；空标题的占位淡一些 -->
                        <span
                            :style="{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                opacity: row.empty ? 0.6 : undefined,
                            }"
                            >{{ row.label }}</span
                        >
                    </n-button>
                </n-flex>
            </n-scrollbar>
        </n-flex>
    </nav>
</template>
