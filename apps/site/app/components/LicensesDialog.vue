<!--
    开源许可：本站打包进去的第三方库一行一个（名字、版本、许可证），点开看许可全文，和 Web 的设置 · 关于 · 开源许可一样。
    页脚第一次点「开源许可」时才载入这个组件（SiteFooter 用的是 Lazy 前缀），列表在打开时才下载（licenses/useThirdPartyLicenses.ts）。
    弹窗不超出可视高度，标题和关闭按钮一直看得见，列表在里面滚动（assets/css/site.css 的 .site-modal）。
    弹窗挂在 body 下面、不在页面的 .site-root 里：内容外面再套一层 n-el，拿到主题的颜色变量和 site.css 的字号、代码框样式。
    关闭按钮自己放：Naive 卡片自带的那个，读屏名字固定是英文的 close。
    打开后焦点放在弹窗（卡片）上：读屏软件读出它的名字，Tab 进到关闭按钮和列表。不让 Naive 自动聚焦第一个按钮：
    页脚的按钮是 Naive 用脚本聚焦的，浏览器当作键盘操作，关闭按钮会一打开就带着聚焦的灰底。Esc 关闭，关闭后焦点回到页脚的按钮。
-->
<script setup lang="ts">
import { useMediaQuery, useMounted } from '@vueuse/core';
import { useTemplateRef, type ComponentPublicInstance } from 'vue';
import { useSiteText } from '~/composables/useSiteText';
import { useThirdPartyLicenses } from '~/licenses/useThirdPartyLicenses';

const show = defineModel<boolean>('show', { required: true });
const t = useSiteText();
const { rows, failed, retry } = useThirdPartyLicenses(show);
/** 窄屏上卡片的内边距小一号，许可全文一行多放几个字（和 site.css 的版心一样以 640 为界） */
const narrow = useMediaQuery('(max-width: 640px)');

/**
 * 第一次打开时这个组件刚载入，show 一开始就是 true：等挂载之后再交给弹窗，它才会照常播放进场动画、调用进场后的回调
 */
const mounted = useMounted();

/** 卡片里的内容（n-el），用来找到卡片本身 */
const body = useTemplateRef<ComponentPublicInstance>('body');

/** 进场动画放完后把焦点放到卡片上（卡片带 tabindex="-1"，site.css 里不画焦点框） */
function focusCard() {
    const card = (body.value?.$el as HTMLElement | undefined)?.closest<HTMLElement>('[role="dialog"]');
    card?.focus({ preventScroll: true });
}
</script>

<template>
    <n-modal
        :show="mounted && show"
        preset="card"
        class="site-modal"
        :title="t.licenses.title"
        :closable="false"
        :size="narrow ? 'small' : 'medium'"
        :auto-focus="false"
        :aria-label="t.licenses.title"
        tabindex="-1"
        data-testid="licenses"
        @update:show="show = $event"
        @after-enter="focusCard"
    >
        <template #header-extra>
            <n-button quaternary circle :aria-label="t.licenses.close" @click="show = false">
                <template #icon>
                    <Icon name="lucide:x" />
                </template>
            </n-button>
        </template>
        <n-el ref="body" tag="div" class="site-root">
            <n-flex vertical :size="16">
                <n-text depth="3">{{ t.licenses.intro }}</n-text>
                <n-alert v-if="failed" type="error" :show-icon="false">
                    <n-flex justify="space-between" align="center">
                        <span>{{ t.licenses.failed }}</span>
                        <n-button size="small" @click="retry">{{ t.licenses.retry }}</n-button>
                    </n-flex>
                </n-alert>
                <n-flex v-else-if="!rows" justify="center" style="padding: 48px 0">
                    <n-spin />
                </n-flex>
                <n-collapse v-else>
                    <n-collapse-item
                        v-for="row in rows"
                        :key="row.name"
                        :name="row.name"
                        :title="row.name"
                        data-testid="license-row"
                    >
                        <template #header-extra>
                            <n-text depth="3" class="t-small" style="font-variant-numeric: tabular-nums">
                                {{ row.version }} · {{ row.license }}
                            </n-text>
                        </template>
                        <n-flex vertical>
                            <!-- 纯文本：NCode 不带语言时按文本放进去，不解析 HTML -->
                            <n-code
                                v-for="(text, index) in row.texts"
                                :key="index"
                                class="code-box site-modal-text"
                                :code="text"
                                word-wrap
                            />
                        </n-flex>
                    </n-collapse-item>
                </n-collapse>
            </n-flex>
        </n-el>
    </n-modal>
</template>
