<!-- 一段文案：反引号包起来的部分显示成行内代码，其余是普通文字 -->
<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ text: string }>();

const parts = computed(() => props.text.split('`').map((value, index) => ({ value, code: index % 2 === 1 })));
</script>

<template>
    <template v-for="(part, index) in parts" :key="index">
        <n-text v-if="part.code" code>{{ part.value }}</n-text>
        <template v-else>{{ part.value }}</template>
    </template>
</template>
