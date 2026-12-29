<!-- 帮助页面的外框：左边是目录，滚动正文时留在原处；右边是正文。窄屏上目录收在正文上面，点开才展开 -->
<script setup lang="ts">
import { useSiteText } from '~/composables/useSiteText';

defineProps<{ /** 当前的文章，帮助首页不给 */ current?: string }>();

const t = useSiteText();
</script>

<template>
    <SiteShell>
        <div class="site-container site-help">
            <n-grid responsive="screen" cols="1 m:4" :x-gap="48" :y-gap="24">
                <n-gi>
                    <HelpNav :current="current" class="help-nav--wide" />
                    <n-collapse class="help-nav--narrow">
                        <n-collapse-item :title="t.help.contents" name="contents">
                            <HelpNav :current="current" />
                        </n-collapse-item>
                    </n-collapse>
                </n-gi>
                <n-gi span="1 m:3">
                    <slot />
                </n-gi>
            </n-grid>
        </div>
    </SiteShell>
</template>
