<!-- 暂停保存（写保护、D1 的额度用完）时的提示条，放在导航栏下面（docs/03-quota-budget.md 第 6、7.3 节）。 -->
<script setup lang="ts">
import { useWriteProtectionNotice } from '../core/useWriteProtectionNotice';

const { active, reason, label, detail } = useWriteProtectionNotice();
</script>

<template>
    <!-- Vant 通知栏的浅黄底色在深色模式下不变：底色用卡片的背景色，文字用警示色 -->
    <van-notice-bar
        v-if="active"
        wrapable
        :scrollable="false"
        color="var(--van-warning-color)"
        background="var(--van-background-2)"
        data-testid="write-protection"
        :data-reason="reason"
    >
        <template #left-icon>
            <Icon name="lucide:shield-alert" style="margin-right: 8px; flex: none" />
        </template>
        {{ label }}。{{ detail }}
    </van-notice-bar>
</template>
