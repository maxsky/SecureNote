<!--
    选颜色的面板：文字颜色和高亮共用。上面一排是预设（存名字，明暗主题下各有合适的色值），
    下面是自定义的颜色（存 #rrggbb，浅色主题下原样显示，深色主题下按对比度调整），最后是「去掉」。
    7 个预设要排在一行：面板的宽度按「7 个小号圆按钮 + 间距」定，预设那一排不换行。
-->
<script setup lang="ts">
import { toRef } from 'vue';
import { useCustomColor } from '../core/useEditorToolbar';

const props = defineProps<{
    /** 预设的名字，按显示的顺序 */
    presets: readonly string[];
    /** 画色块用的色值（当前主题下的那一组） */
    swatches: Record<string, string>;
    /** 预设的中文名，悬停时显示 */
    labels: Record<string, string>;
    /** 此刻的颜色：预设的名字或 #rrggbb；没有时为 null */
    current: string | null;
    customLabel: string;
    noneLabel: string;
    /** 测试标识的前缀 */
    testId: string;
}>();
const emit = defineEmits<{ pick: [color: string | null] }>();

/** 自定义颜色的选择器里显示的颜色 */
const custom = useCustomColor(toRef(props, 'current'));
</script>

<template>
    <n-flex vertical size="small" style="width: 252px" :data-testid="`${testId}-panel`">
        <n-flex :wrap="false" justify="space-between" :data-testid="`${testId}-presets`">
            <n-tooltip v-for="preset in presets" :key="preset">
                <template #trigger>
                    <n-button
                        circle
                        size="small"
                        :color="swatches[preset]"
                        :data-testid="`${testId}-${preset}`"
                        @click="emit('pick', preset)"
                    >
                        <template v-if="current === preset" #icon>
                            <Icon name="lucide:check" />
                        </template>
                    </n-button>
                </template>
                {{ labels[preset] }}
            </n-tooltip>
        </n-flex>
        <n-text depth="3">{{ customLabel }}</n-text>
        <!-- 面板不挪到页面最外层：挪出去的话，点它会被当成点在这个弹出层外面而关掉 -->
        <n-color-picker
            v-model:value="custom"
            size="small"
            :modes="['hex']"
            :show-alpha="false"
            :actions="['confirm']"
            :to="false"
            :data-testid="`${testId}-custom`"
            @confirm="(value: string) => emit('pick', value)"
        />
        <n-button size="small" block :data-testid="`${testId}-none`" @click="emit('pick', null)">
            {{ noneLabel }}
        </n-button>
    </n-flex>
</template>
