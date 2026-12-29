<!-- 移动端 设置 · 关于 · 开源许可：网页用到的第三方包，先分组（默认都收起），组里同一前缀的包收成一行，
     点开一个包看许可全文（和 App 的许可页一样）。没展开过的不渲染里面的内容（van-collapse-item 默认如此）。 -->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import { ref } from 'vue';
import { useThirdPartyLicenses } from '../core/useThirdPartyLicenses';
import LicenseItem from './LicenseItem.vue';
import PaneNote from './PaneNote.vue';

const show = defineModel<boolean>('show', { required: true });
const { text, groups, failed } = useThirdPartyLicenses(show);
/** 展开的几组；组里展开的前缀和包（一个包只在一组里，前缀的键带着组名） */
const expandedGroups = ref<string[]>([]);
const expandedItems = ref<string[]>([]);

/** 关掉后都收起，下次打开从分组看起 */
function reset() {
    expandedGroups.value = [];
    expandedItems.value = [];
}

/** Vant 的折叠项能用 Tab 选中，但不认按键：在标题上按 Enter 或空格当作点一下 */
function pressTitle(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (!target.classList.contains('van-collapse-item__title')) return;
    event.preventDefault();
    target.click();
}
</script>

<template>
    <van-popup
        v-model:show="show"
        position="bottom"
        round
        safe-area-inset-bottom
        style="height: 92%; display: flex; flex-direction: column"
        data-testid="third-party-licenses"
        @closed="reset"
    >
        <van-nav-bar :title="text.entry" :border="false">
            <template #right>
                <IconButton
                    icon="lucide:x"
                    :size="20"
                    :label="text.close"
                    style="color: var(--van-nav-bar-icon-color)"
                    data-testid="third-party-licenses-close"
                    @click="show = false"
                />
            </template>
        </van-nav-bar>
        <PaneNote>{{ failed ? text.failed : text.intro }}</PaneNote>
        <van-loading v-if="!failed && !groups" vertical style="padding: 48px 0" />
        <!-- 列表在中间自己滚动，标题栏一直看得见。不要外框的上下边线：它画在滚动区里，会跟着内容滚走 -->
        <van-collapse
            v-else-if="groups"
            v-model="expandedGroups"
            :border="false"
            style="flex: 1; min-height: 0; overflow-y: auto"
            @keydown.enter="pressTitle"
            @keydown.space="pressTitle"
        >
            <!-- 组和前缀里直接是下一层的列表，不要内容区的内边距；全文的内边距在 LicenseItem 里 -->
            <van-collapse-item
                v-for="group in groups"
                :key="group.key"
                :title="text.groups[group.key]"
                :value="group.count"
                :name="group.key"
                style="--van-collapse-item-content-padding: 0"
                data-testid="third-party-license-group"
            >
                <van-collapse v-model="expandedItems" :border="false" style="padding-left: 16px">
                    <template v-for="item in group.items" :key="item.key">
                        <LicenseItem v-if="item.kind === 'package'" :row="item.row" />
                        <van-collapse-item
                            v-else
                            :title="item.prefix"
                            :value="item.rows.length"
                            :name="item.key"
                            data-testid="third-party-license-prefix"
                        >
                            <van-collapse v-model="expandedItems" :border="false" style="padding-left: 16px">
                                <LicenseItem v-for="row in item.rows" :key="row.name" :row="row" />
                            </van-collapse>
                        </van-collapse-item>
                    </template>
                </van-collapse>
            </van-collapse-item>
        </van-collapse>
    </van-popup>
</template>
