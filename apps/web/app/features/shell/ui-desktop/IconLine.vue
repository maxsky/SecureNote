<!--
    一行带图标的灰色说明文字（登录页、锁屏页上的「设备」「访问地址」）。
    图标和文字用 n-flex 垂直居中排成一行：直接把图标放进文字里会按基线排，中文字体下图标偏上。
-->
<script setup lang="ts">
defineProps<{ icon: string }>();
</script>

<template>
    <n-text depth="3" tag="div">
        <n-flex align="center" :size="6" :wrap="false">
            <Icon :name="icon" style="flex: none" />
            <span><slot /></span>
        </n-flex>
    </n-text>
</template>
