// 正在进行的上传。只在内存里：页面刷新后上传就中断了（浏览器不会把文件留给我们）。
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export const useUploadsStore = defineStore('uploads', () => {
    /** 正在上传和排队等着上传的文件数 */
    const active = ref(0);
    const busy = computed(() => active.value > 0);

    function begin(): void {
        active.value += 1;
    }
    function end(): void {
        active.value = Math.max(0, active.value - 1);
    }

    return { active, busy, begin, end };
});
