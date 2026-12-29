<!--
    移动端设置里每个分区的外壳：带测试标识，加载中时在最上面转圈。
    分区的内容是一组一组的 van-cell-group（inset），说明文字用 PaneNote，提示用 PaneAlert。
-->
<script setup lang="ts">
defineProps<{ testId: string; loading?: boolean }>();
</script>

<template>
    <!-- 只是一个带测试标识的容器，底部留出和组与组之间一样的空白 -->
    <div :data-testid="testId" style="padding-bottom: 16px">
        <van-loading v-if="loading" vertical style="padding: 48px 0" />
        <slot />
    </div>
</template>
