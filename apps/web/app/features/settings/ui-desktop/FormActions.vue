<!--
    设置里表单末尾的按钮行。上面留 18px，和表单项标题上方的空白一样（见 SettingsPage.vue 的 roomyForms），
    所以按钮和最后一项之间的距离跟项与项之间一样。所有表单的按钮行都用它，以后要调只改这里
-->
<script setup lang="ts">
defineProps<{ justify?: 'start' | 'end' | 'space-between' }>();
</script>

<template>
    <n-flex :justify="justify ?? 'start'" style="padding-top: 18px">
        <slot />
    </n-flex>
</template>
