<!--
    盖住页面的一层（桌面）：正在锁屏、锁屏界面还没换上来时，开着自动锁屏时标签页在后台的时候，
    以及要锁屏但连不上服务器的时候（联网后重新判断）。只有图标和一句话，不显示页面上的任何内容
    （screen-lock.store.ts 的 covered、offline）。
-->
<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { useScreenLockStore } from '../core/screen-lock.store';
import { LOCK_TEXT } from '../core/texts';

const { offline } = storeToRefs(useScreenLockStore());
</script>

<template>
    <n-layout position="absolute" content-style="padding: 64px 24px" data-testid="lock-cover">
        <n-flex vertical align="center" :size="12" style="padding-top: 96px">
            <Icon :name="offline ? 'lucide:cloud-off' : 'lucide:lock'" size="32" />
            <n-text depth="3" :data-testid="offline ? 'lock-cover-offline' : undefined">
                {{ offline ? LOCK_TEXT.offline : LOCK_TEXT.covering }}
            </n-text>
        </n-flex>
    </n-layout>
</template>
