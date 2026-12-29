<!-- 快捷键帮助：一张表，列出通用的快捷键和编辑器里的格式快捷键。 -->
<script setup lang="ts">
import { useShortcutHelp } from '../core/useShortcutHelp';

const { title, show, groups, close } = useShortcutHelp();
</script>

<template>
    <n-modal
        :show="show"
        preset="card"
        :title="title"
        style="max-width: 640px"
        data-testid="shortcut-help"
        @update:show="close"
    >
        <!-- 表比较长：弹窗不占满整个高度，里面滚动 -->
        <n-scrollbar style="max-height: 60vh">
            <n-flex vertical size="large">
                <n-flex v-for="group in groups" :key="group.title" vertical size="small">
                    <n-text strong>{{ group.title }}</n-text>
                    <n-table size="small" :single-line="false" striped>
                        <tbody>
                            <tr v-for="row in group.rows" :key="row.keys" data-testid="shortcut-row">
                                <td style="width: 180px">
                                    <n-flex size="small" :wrap="false">
                                        <n-tag v-for="cap in row.caps" :key="cap" size="small" :bordered="false">
                                            {{ cap }}
                                        </n-tag>
                                    </n-flex>
                                </td>
                                <td>{{ row.label }}</td>
                                <td style="width: 140px">
                                    <n-text depth="3">{{ row.scope ?? '' }}</n-text>
                                </td>
                            </tr>
                        </tbody>
                    </n-table>
                </n-flex>
            </n-flex>
        </n-scrollbar>
    </n-modal>
</template>
