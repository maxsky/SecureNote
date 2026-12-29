<!--
    移动端底部的两个标签：笔记、设置。哪个亮着由地址决定（core/useMainTabs.ts）。
    点亮着的那个也要回到它的最上一层（例如在某个文件夹里点「笔记」回到首页），
    而 van-tabbar 的 change 只在换了标签时才触发，所以接的是每一项自己的点击。
-->
<script setup lang="ts">
import { type MainTab, useMainTabs } from '../core/useMainTabs';

const { tabs, active, open } = useMainTabs();

// 图标打包时会扫描整个 .vue 文件，写在脚本里的名字也能找到
const ICONS: Record<MainTab, string> = {
    notes: 'lucide:notebook',
    settings: 'lucide:settings',
};
</script>

<template>
    <van-tabbar :model-value="active" placeholder safe-area-inset-bottom data-testid="tabbar">
        <van-tabbar-item
            v-for="tab in tabs"
            :key="tab.name"
            :name="tab.name"
            :data-testid="`tab-${tab.name}`"
            @click="open(tab.name)"
        >
            <template #icon>
                <Icon :name="ICONS[tab.name]" />
            </template>
            {{ tab.title }}
        </van-tabbar-item>
    </van-tabbar>
</template>
