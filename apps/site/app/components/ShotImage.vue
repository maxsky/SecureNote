<!--
    一张截图的缩略图和下面一行说明。缩略图是指向这张图的链接（键盘能聚焦），点开后由外面的 ShotGallery 用图片预览打开；
    截图是 2 倍图（utils/screenshots.ts），页面上和预览里看的是同一张，都按一半的尺寸：img 和链接上带的宽高都是显示的尺寸
    （PhotoSwipe 打开前要知道它），说明同时是图片的 alt，预览里显示的就是它。
    boxed：放进 16:10 的框里整张显示（手机浏览器的那张拼图，和桌面的截图排在一起）。priority：首屏的图，不懒加载
-->
<script setup lang="ts">
import type { SizedImage } from '~/utils/screenshots';

defineProps<{
    image: SizedImage;
    caption: string;
    boxed?: boolean;
    priority?: boolean;
}>();
</script>

<template>
    <n-flex vertical :size="12">
        <a
            class="shot"
            :class="{ 'shot--boxed': boxed }"
            :href="image.src"
            :data-pswp-width="image.width"
            :data-pswp-height="image.height"
        >
            <img
                :src="image.src"
                :alt="caption"
                :width="image.width"
                :height="image.height"
                :loading="priority ? undefined : 'lazy'"
                :fetchpriority="priority ? 'high' : undefined"
            />
        </a>
        <n-text depth="3" class="t-small">{{ caption }}</n-text>
    </n-flex>
</template>
