<!--
    设置里每个分区统一的外壳：左右 24px 的内边距，块与块之间 24px，加载中时转圈。
    以表单为主的分区（narrow）最宽 560px，以列表、表格为主的不限宽。

    分区里的间距规则（所有分区都一样，偏好分区就是样子）：
    - 块与块之间（说明、提示条、卡片、表单）24px，由这个组件给出；卡片里的块与块之间 16px
    - 表单项直接放在 n-form 下面，不要再套 n-flex：表单项之间的间距由设置页的主题覆盖给出（SettingsPage.vue 的 roomyForms）
    - 表单的说明、错误提示放在 n-form 前面；按钮行用 FormActions，是 n-form 的最后一个子元素
-->
<script setup lang="ts">
defineProps<{
    testId: string;
    loading?: boolean;
    narrow?: boolean;
}>();
</script>

<template>
    <n-spin :show="loading ?? false" style="padding: 0 24px" :data-testid="testId">
        <n-flex vertical :size="24" :style="narrow ? { maxWidth: '560px' } : undefined">
            <slot />
        </n-flex>
    </n-spin>
</template>
