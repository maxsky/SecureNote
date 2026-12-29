<!-- 在消息提示和确认框的容器之内：注入桌面的实现，并处理启动失败、版本过旧、锁屏和快捷键帮助。 -->
<script setup lang="ts">
import { useDialog, useLoadingBar, useMessage, useThemeVars } from 'naive-ui';
import { storeToRefs } from 'pinia';
import LockCover from '../../lock/ui-desktop/LockCover.vue';
import LockScreen from '../../lock/ui-desktop/LockScreen.vue';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import DevtoolsBlocker from './DevtoolsBlocker.vue';
import ShortcutHelp from './ShortcutHelp.vue';
import { watch, watchEffect } from 'vue';
import { bindProgressBar, busy } from '../core/activity';
import { provideConfirmer } from '../core/confirm';
import { provideNotifier } from '../core/notify';
import { useAppFrame } from '../core/useAppFrame';
import { createNaiveConfirmer } from './confirmer';
import { createNaiveNotifier } from './notifier';

// body 跟主题的页面背景同色：页面切换、加载时露出来的是它，深色时不会闪一下白（手机端在 ui-mobile/AppRoot.vue 里用 Vant 的变量）
const themeVars = useThemeVars();
watchEffect(() => {
    document.body.style.backgroundColor = themeVars.value.bodyColor;
});

provideNotifier(createNaiveNotifier(useMessage()));
provideConfirmer(createNaiveConfirmer(useDialog()));
// 顶部的加载进度条：换页面、等接口的时候（features/shell/core/activity.ts）
bindProgressBar(useLoadingBar(), (callback) => watch(busy, callback));
const {
    text,
    bootError,
    retry,
    updateAvailable,
    reloadForUpdate,
    dismissUpdate,
    accessRequired,
    reloadForAccess,
    dismissAccess,
} = useAppFrame();
const { locked, stale, covered } = storeToRefs(useScreenLockStore());
</script>

<template>
    <n-layout v-if="bootError" position="absolute" content-style="padding: 64px 24px">
        <n-result status="error" :title="text.bootFailedTitle" :description="bootError" data-testid="boot-error">
            <template #footer>
                <n-button type="primary" @click="retry">
                    <template #icon>
                        <Icon name="lucide:refresh-cw" />
                    </template>
                    {{ text.retry }}
                </n-button>
            </template>
        </n-result>
    </n-layout>
    <template v-else>
        <!--
            自己锁的屏：页面上原来的内容藏起来但不卸载，没保存的输入、滚动位置都还在，解锁后原样回来。
            别处锁的：解锁后要重新载入，页面直接卸掉，锁屏期间不再发请求。
            正在锁屏、锁屏界面还没换上来时（以及开着自动锁屏时标签页在后台）先盖一层，同样只是藏起来
        -->
        <n-el v-if="!stale" v-show="!locked && !covered" tag="div">
            <NuxtPage />
        </n-el>
        <LockScreen v-if="locked" />
        <LockCover v-else-if="covered" />
    </template>
    <ShortcutHelp />
    <DevtoolsBlocker />
    <n-modal
        :show="updateAvailable"
        preset="dialog"
        type="info"
        :title="text.update.title"
        :content="text.update.message"
        :positive-text="text.update.reload"
        :negative-text="text.update.later"
        :mask-closable="false"
        data-testid="update-available"
        @positive-click="reloadForUpdate"
        @negative-click="dismissUpdate"
        @close="dismissUpdate"
    />
    <n-modal
        :show="accessRequired"
        preset="dialog"
        type="warning"
        :title="text.access.title"
        :content="text.access.message"
        :positive-text="text.access.reload"
        :negative-text="text.access.later"
        :mask-closable="false"
        data-testid="access-required"
        @positive-click="reloadForAccess"
        @negative-click="dismissAccess"
        @close="dismissAccess"
    />
</template>
