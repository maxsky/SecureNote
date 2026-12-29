<!-- 设置 · 关于 · 开源许可：网页用到的第三方包，先分组（默认都收起），组里同一前缀的包收成一行，
     点开一个包看许可全文（和 App 的许可页一样）。
     收起的不渲染里面的内容（n-collapse 默认如此）。
     宽度算上每层的缩进还放得下一行 80 个字符的等宽字（许可文本大多按 80 列折行），不在词中间断开。 -->
<script setup lang="ts">
import { useThirdPartyLicenses } from '../core/useThirdPartyLicenses';
import CollapseTitle from './CollapseTitle.vue';
import LicenseItem from './LicenseItem.vue';

const show = defineModel<boolean>('show', { required: true });
const { text, groups, failed } = useThirdPartyLicenses(show);
</script>

<template>
    <n-modal
        v-model:show="show"
        preset="card"
        :title="text.entry"
        style="max-width: 800px"
        data-testid="third-party-licenses"
    >
        <n-flex vertical :size="16">
            <n-text depth="3">{{ text.intro }}</n-text>
            <n-alert v-if="failed" type="error" :show-icon="false">{{ text.failed }}</n-alert>
            <n-spin v-else-if="!groups" style="padding: 48px 0" />
            <!-- 展开后比较长：弹窗不占满整个高度，里面滚动；窗口很矮时再让出标题和说明的高度。
                 滚动条放在卡片右边的留白里，不压住右边的个数 -->
            <n-scrollbar
                v-else
                style="max-height: min(60vh, calc(100vh - 200px)); width: calc(100% + 16px)"
                content-style="padding-right: 16px"
            >
                <n-collapse>
                    <n-collapse-item
                        v-for="group in groups"
                        :key="group.key"
                        :name="group.key"
                        data-testid="third-party-license-group"
                    >
                        <template #header="{ collapsed }">
                            <CollapseTitle :title="text.groups[group.key]" :collapsed="collapsed" />
                        </template>
                        <template #header-extra>
                            <n-text depth="3">{{ group.count }}</n-text>
                        </template>
                        <n-collapse>
                            <template v-for="item in group.items" :key="item.key">
                                <LicenseItem v-if="item.kind === 'package'" :row="item.row" />
                                <n-collapse-item v-else :name="item.key" data-testid="third-party-license-prefix">
                                    <template #header="{ collapsed }">
                                        <CollapseTitle :title="item.prefix" :collapsed="collapsed" />
                                    </template>
                                    <template #header-extra>
                                        <n-text depth="3">{{ item.rows.length }}</n-text>
                                    </template>
                                    <n-collapse>
                                        <LicenseItem v-for="row in item.rows" :key="row.name" :row="row" />
                                    </n-collapse>
                                </n-collapse-item>
                            </template>
                        </n-collapse>
                    </n-collapse-item>
                </n-collapse>
            </n-scrollbar>
        </n-flex>
    </n-modal>
</template>
