<!--
    编辑栏工具栏右端的三个按钮（D49）：目录（开关右侧的目录栏）、专注编辑（开关）、全屏阅读（打开阅读层）。
    专注编辑时专注编辑的前面多一个：正文限宽居中还是铺满（core/body-width.ts）。
    笔记只读时也在（回收站里的照样能看目录、全屏阅读）；内容显示不了时目录和全屏阅读置灰，悬浮提示写明原因。
-->
<script setup lang="ts">
import type { FocusBodyWidth } from '../core/body-width';
import { LIBRARY_TEXT } from '../core/texts';

defineProps<{
    /** 目录栏开着 */
    outlineOpen: boolean;
    /** 专注编辑开着 */
    focusActive: boolean;
    /** 专注编辑时正文的宽度 */
    focusWidth: FocusBodyWidth;
    /** 内容能显示：目录、全屏阅读可以用 */
    readable: boolean;
}>();
const emit = defineEmits<{
    'toggle-outline': [];
    'toggle-focus': [];
    'toggle-focus-width': [];
    read: [];
}>();

const text = LIBRARY_TEXT.editor;
</script>

<template>
    <n-flex align="center" size="small" :wrap="false" style="padding: 6px 12px 6px 0" data-testid="view-actions">
        <!-- 置灰的按钮收不到鼠标事件，悬浮提示挂在外面包的一层上，置灰时也能看到原因 -->
        <n-tooltip>
            <template #trigger>
                <span style="display: inline-flex">
                    <n-button
                        quaternary
                        size="small"
                        :type="outlineOpen ? 'primary' : 'default'"
                        :disabled="!readable"
                        :aria-label="text.outline.title"
                        :aria-pressed="outlineOpen"
                        data-testid="toggle-outline"
                        @click="emit('toggle-outline')"
                    >
                        <template #icon><Icon name="lucide:table-of-contents" /></template>
                    </n-button>
                </span>
            </template>
            {{ !readable ? text.outline.unavailable : outlineOpen ? text.outline.hide : text.outline.show }}
        </n-tooltip>
        <n-tooltip v-if="focusActive">
            <template #trigger>
                <n-button
                    quaternary
                    size="small"
                    :aria-label="text.focus.fullWidth"
                    :aria-pressed="focusWidth === 'full'"
                    data-testid="toggle-focus-width"
                    :data-width="focusWidth"
                    @click="emit('toggle-focus-width')"
                >
                    <template #icon>
                        <Icon v-if="focusWidth === 'full'" name="lucide:fold-horizontal" />
                        <Icon v-else name="lucide:unfold-horizontal" />
                    </template>
                </n-button>
            </template>
            {{ focusWidth === 'full' ? text.focus.toCentered : text.focus.toFullWidth }}
        </n-tooltip>
        <n-tooltip>
            <template #trigger>
                <span style="display: inline-flex">
                    <n-button
                        quaternary
                        size="small"
                        :type="focusActive ? 'primary' : 'default'"
                        :aria-label="text.focus.enter"
                        :aria-pressed="focusActive"
                        data-testid="toggle-focus"
                        @click="emit('toggle-focus')"
                    >
                        <template #icon>
                            <Icon v-if="focusActive" name="lucide:minimize-2" />
                            <Icon v-else name="lucide:maximize-2" />
                        </template>
                    </n-button>
                </span>
            </template>
            {{ focusActive ? text.focus.exit : text.focus.enter }}
        </n-tooltip>
        <n-tooltip>
            <template #trigger>
                <span style="display: inline-flex">
                    <n-button
                        quaternary
                        size="small"
                        :disabled="!readable"
                        :aria-label="text.reading.open"
                        aria-haspopup="dialog"
                        data-testid="open-reading"
                        @click="emit('read')"
                    >
                        <template #icon><Icon name="lucide:book-open" /></template>
                    </n-button>
                </span>
            </template>
            {{ readable ? text.reading.open : text.reading.unavailable }}
        </n-tooltip>
    </n-flex>
</template>
