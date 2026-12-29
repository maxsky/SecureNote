<!--
    移动端选颜色的面板（从底部弹出）：文字颜色和高亮共用。和桌面的 ColorMenu 用同一份数据（core/useEditorToolbar.ts 的 colorMenus）：
    上面一排是预设，下面是自定义的颜色，最后是「去掉」。
    Vant 没有颜色选择器，自定义的颜色用系统自带的（<input type="color">），选好就生效。
-->
<script setup lang="ts">
import { toRef } from 'vue';
import { LIBRARY_TEXT } from '../core/texts';
import { useCustomColor } from '../core/useEditorToolbar';

const props = defineProps<{
    title: string;
    /** 预设的名字，按显示的顺序 */
    presets: readonly string[];
    /** 画色块用的色值（当前主题下的那一组） */
    swatches: Record<string, string>;
    /** 预设的中文名 */
    labels: Record<string, string>;
    /** 此刻的颜色：预设的名字或 #rrggbb；没有时为 null */
    current: string | null;
    noneLabel: string;
    /** 测试标识的前缀 */
    testId: string;
}>();
const show = defineModel<boolean>('show', { required: true });
const emit = defineEmits<{ pick: [color: string | null] }>();

const custom = useCustomColor(toRef(props, 'current'));

function onCustom(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    custom.value = value;
    emit('pick', value);
}
</script>

<template>
    <van-popup v-model:show="show" position="bottom" round safe-area-inset-bottom>
        <van-nav-bar :title="title" />
        <van-cell-group :border="false" :data-testid="`${testId}-panel`">
            <van-cell>
                <van-row justify="space-between" :data-testid="`${testId}-presets`">
                    <van-button
                        v-for="preset in presets"
                        :key="preset"
                        round
                        size="small"
                        :color="swatches[preset]"
                        :aria-label="labels[preset]"
                        style="width: 36px; height: 36px; padding: 0"
                        :data-testid="`${testId}-${preset}`"
                        @click="emit('pick', preset)"
                    >
                        <template v-if="current === preset" #icon>
                            <Icon name="lucide:check" />
                        </template>
                    </van-button>
                </van-row>
            </van-cell>
            <van-cell :title="LIBRARY_TEXT.editor.toolbar.customColorMobile" center>
                <template #right-icon>
                    <!-- 系统的颜色选择：iOS 和 Android 都有，选好之后触发 change -->
                    <input
                        type="color"
                        :value="custom"
                        :aria-label="LIBRARY_TEXT.editor.toolbar.customColorMobile"
                        style="width: 48px; height: 32px; padding: 0; border: none; background: none"
                        :data-testid="`${testId}-custom`"
                        @change="onCustom"
                    />
                </template>
            </van-cell>
        </van-cell-group>
        <van-row justify="center" style="padding: 8px 0 16px">
            <van-col span="22">
                <van-button round block :data-testid="`${testId}-none`" @click="emit('pick', null)">
                    {{ noneLabel }}
                </van-button>
            </van-col>
        </van-row>
    </van-popup>
</template>
