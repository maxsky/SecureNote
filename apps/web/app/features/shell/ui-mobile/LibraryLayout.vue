<!--
    移动端的主界面（docs/14-web-client.md 第 4.2 节）：逐级进入，一屏一层，底部是两个标签。
    首页、文件夹、搜索、笔记几个地址共用这个页面（路由表里同一个 key），
    这样在它们之间进出时，元数据的同步、文件夹树、「移入私密笔记本」的对话框都不用重新来一遍。
    普通区和私密笔记本共用：用的是哪个空间，由用到它的页面指定（notes/core/space.ts）。
    列表导航栏下面的位置（banner 插槽）给页面放自己的东西：私密笔记本的标识和上锁按钮；
    编辑页导航栏上保存状态的前面（editor-badge 插槽）同样可以放：私密笔记本的标识。
    首页导航栏的左边（home-left 插槽）也可以：笔记首页放私密笔记本的入口。
-->
<script setup lang="ts">
import { defineAsyncComponent, nextTick, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useLibrarySpace } from '../../notes/core/space';
import NoteListView from '../../notes/ui-mobile/NoteListView.vue';
import { useLibraryRoot } from '../../notes/core/useLibraryRoot';
import MainTabbar from './MainTabbar.vue';

// 移动的对话框很少用到，而它带着「再次验证」的那一套：第一次用到时才下载
const ZoneMoveDialog = defineAsyncComponent(() => import('../../notes/ui-mobile/ZoneMoveDialog.vue'));
// 编辑页带着编辑器的样式和工具栏，打开笔记时才下载
const NoteEditorPage = defineAsyncComponent(() => import('../../notes/ui-mobile/NoteEditorPage.vue'));

withDefaults(defineProps<{ testId?: string }>(), { testId: 'home-page' });

const { text, setupTokenReminder, dismissSetupTokenReminder, ready, nav, zoneMoveOpened, homeActions } =
    useLibraryRoot();

// ---------------------------------------------------------------- 列表的滚动位置

// 几屏共用一个页面，Nuxt 换页时的滚动处理不会发生（它等的是换页面），所以这里自己管：
// 进到新的一层从顶上开始；后退回到看过的那一层（从笔记回到列表、从子文件夹回到上一级），回到离开时滚到的地方
const route = useRoute();
const router = useRouter();
const scrolled = new Map<string, number>();
const notes = useLibrarySpace().useNotes();
watch(
    () => [route.fullPath, nav.level.value] as const,
    async ([to, level], [from, fromLevel]) => {
        scrolled.set(from, window.scrollY);
        await nextTick();
        // 编辑页不跟着窗口滚动，它自己占满可见区域
        if (level === 'note') return;
        // 后退（包括系统的返回手势）落到的那一条历史记录有「前一个」。
        // 在搜索页里换关键词是替换当前这一条，「前一个」还留着，但结果是新的，从顶上开始
        const back = router.options.history.state.forward !== null && !(level === 'search' && fromLevel === 'search');
        const top = back ? (scrolled.get(to) ?? 0) : 0;
        // 换过范围的列表（从搜索、子文件夹回来）重新从前 50 篇开始：离开时滚得更深的，先多列出来
        const tooShort = () => document.documentElement.scrollHeight - window.innerHeight < top;
        while (level !== 'search' && notes.hasMore && tooShort()) {
            await notes.loadMore();
            await nextTick();
            // 这期间又换了一屏：那边自己会滚
            if (route.fullPath !== to) return;
        }
        window.scrollTo({ top });
    },
    { flush: 'pre' },
);
</script>

<template>
    <template v-if="ready">
        <!-- 打开笔记时列表留着（不重新创建），回来时还是原来的样子；编辑页每次都是新的 -->
        <KeepAlive include="NoteListView">
            <NoteEditorPage v-if="nav.level.value === 'note'">
                <template #badge><slot name="editor-badge" /></template>
            </NoteEditorPage>
            <NoteListView v-else :home-actions="homeActions" :test-id="testId">
                <template #banner><slot name="banner" /></template>
                <template v-if="$slots['home-left']" #home-left><slot name="home-left" /></template>
            </NoteListView>
        </KeepAlive>
        <MainTabbar v-if="nav.level.value !== 'note'" />
    </template>
    <van-loading v-else vertical style="padding: 96px 0" />
    <ZoneMoveDialog v-if="zoneMoveOpened" />
    <van-dialog
        :show="setupTokenReminder"
        :title="text.setupTokenReminder.title"
        :message="text.setupTokenReminder.message"
        :confirm-button-text="text.setupTokenReminder.confirm"
        data-testid="setup-token-reminder"
        @confirm="dismissSetupTokenReminder"
    />
</template>
