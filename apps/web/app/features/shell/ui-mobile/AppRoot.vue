<!-- 移动界面的根：主题（明暗）、消息提示和确认框的实现，以及启动失败和版本过旧时的界面。 -->
<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { Locale } from 'vant';
import vantEnUS from 'vant/es/locale/lang/en-US';
import { currentLocale } from '../../../utils/helper/locale';
import LockCover from '../../lock/ui-mobile/LockCover.vue';
import LockScreen from '../../lock/ui-mobile/LockScreen.vue';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { provideConfirmer } from '../core/confirm';
import DevtoolsBlocker from './DevtoolsBlocker.vue';
import { provideNotifier } from '../core/notify';
import { useAppFrame } from '../core/useAppFrame';
import { createVantConfirmer } from './confirmer';
import { createVantNotifier } from './notifier';
import { vantThemeVars } from './theme';

// Vant 自己的文字（对话框的确定和取消、列表的加载中……）跟着界面语言。默认就是中文
if (currentLocale === 'en') Locale.use('en-US', vantEnUS);

provideNotifier(createVantNotifier());
provideConfirmer(createVantConfirmer());
const {
    text,
    bootError,
    retry,
    isDark,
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
    <!-- 主题变量要设在全局，否则由它们派生的变量（例如按钮的背景色）不会跟着变 -->
    <van-config-provider :theme="isDark ? 'dark' : 'light'" :theme-vars="vantThemeVars" theme-vars-scope="global">
        <!-- 换页面时顶部的加载进度条。Vant 没有这个组件，用 Nuxt 自带的 -->
        <NuxtLoadingIndicator color="var(--van-primary-color)" :height="2" />
        <van-empty v-if="bootError" :description="bootError" :image-size="64" data-testid="boot-error">
            <template #image>
                <Icon name="lucide:cloud-off" size="64" style="color: var(--van-text-color-3)" />
            </template>
            <van-button round type="primary" @click="retry">{{ text.retry }}</van-button>
        </van-empty>
        <template v-else>
            <!--
                锁屏时页面上原来的内容藏起来但不卸载，解锁后原样回来。Vant 没有不带样式的容器组件，这里只能用一层 div。
                正在锁屏、锁屏界面还没换上来时（以及开着自动锁屏时标签页在后台）先盖一层，同样只是藏起来。
                不用 v-show（display: none）：Vant 的顶栏在窗口大小变化时重新量占位的高度，藏着时量到 0，
                解锁后内容会钻到顶栏下面（锁屏时输入密码弹出键盘就会变）。改成看不见、点不到、读屏读不到，但保留布局
            -->
            <div v-if="!stale" :class="{ 'behind-lock': locked || covered }" :inert="locked || covered">
                <NuxtPage />
            </div>
            <LockScreen v-if="locked" />
            <LockCover v-else-if="covered" />
        </template>
        <DevtoolsBlocker />
        <van-dialog
            :show="updateAvailable"
            :title="text.update.title"
            :message="text.update.message"
            :confirm-button-text="text.update.reload"
            :cancel-button-text="text.update.later"
            show-cancel-button
            data-testid="update-available"
            @confirm="reloadForUpdate"
            @cancel="dismissUpdate"
        />
        <van-dialog
            :show="accessRequired"
            :title="text.access.title"
            :message="text.access.message"
            :confirm-button-text="text.access.reload"
            :cancel-button-text="text.access.later"
            show-cancel-button
            data-testid="access-required"
            @confirm="reloadForAccess"
            @cancel="dismissAccess"
        />
    </van-config-provider>
</template>

<style>
/* Vant 不带页面级的样式重置：去掉浏览器默认的页边距，并用 Vant 的页面背景色 */
body {
    margin: 0;
    background: var(--van-background);
}

/*
 * 单元格左边 #icon 插槽里的图标（@nuxt/icon 画成 span.iconify）：Vant 自带的左图标和标题一样高、和第一行对齐，
 * 插槽里的图标没有这个高度，会贴着单元格的顶边，比文字高出一截。把它往下挪半个行高差，中心对齐到标题的第一行。
 * 设了 center（整行垂直居中）的单元格不用挪
 */
.van-cell:not(.van-cell--center) > .iconify:first-child {
    margin-top: calc((var(--van-cell-line-height) - 1em) / 2);
}
</style>

<style scoped>
/* 锁屏、盖层时页面上原来的内容：不显示、不占位置，但保留布局（见模板里的说明） */
.behind-lock {
    position: fixed;
    inset: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
}
</style>
