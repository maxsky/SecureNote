<!-- 一组截图：里面的 ShotImage 点开后用图片预览打开，同一组的连着切换（lightbox/useLightbox.ts） -->
<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { useSiteText } from '~/composables/useSiteText';
import { useLightbox } from '~/lightbox/useLightbox';

const t = useSiteText();
const gallery = useTemplateRef<HTMLElement>('gallery');
useLightbox(
    gallery,
    computed(() => t.value.lightbox),
);
</script>

<template>
    <div ref="gallery">
        <slot />
    </div>
</template>
