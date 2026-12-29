<!--
    03 截图，分 Web 版和 Android App 两组，界面语言和示例数据都跟页面的语言一致（英文页英文、中文页中文，utils/screenshots.ts）。
    Web 版是 scripts/web-shots.mjs 对本地实例拍的，手机浏览器的那张是登录、主页、笔记三张的拼图；
    App 的是 Android 17 模拟器上的集成测试拍的（apps/mobile/tool/site_shots.py）。
    都是 2 倍的无损 WebP，页面上和预览里看的是同一张、按一半的尺寸显示，放在 assets 里经过构建。
    两组在同一个 ShotGallery 里，点开后从 Web 版连着切换到 App。
-->
<script setup lang="ts">
import { computed } from 'vue';
import { useLocale, useSiteText } from '~/composables/useSiteText';
import { SCREENSHOTS } from '~/utils/screenshots';

const locale = useLocale();
const t = useSiteText();
const shots = computed(() => SCREENSHOTS[locale.value]);

/** 九张排成三行三列（手机上一列），深色的两张错开。手机浏览器的那张放进和桌面截图一样比例的框里 */
const WEB_SHOTS = [
    { key: 'diagrams', phone: false },
    { key: 'outline', phone: false },
    { key: 'reader', phone: false },
    { key: 'share', phone: false },
    { key: 'dark', phone: false },
    { key: 'vault', phone: false },
    { key: 'settings', phone: false },
    { key: 'images', phone: false },
    { key: 'mobile', phone: true },
] as const;

/** App 的截图按原来的竖屏比例，八张排成两行四列（手机上两列），浅色、深色交替；验证码器的两张开第二行 */
const APP_SHOTS = ['home', 'note', 'edit', 'offline', 'otp', 'otpAdd', 'swipe', 'video'] as const;
</script>

<template>
    <SiteSection
        id="screenshots"
        folio="03"
        :label="t.sections.screenshots"
        :title="t.screenshots.title"
        :intro="t.screenshots.intro"
    >
        <ShotGallery>
            <n-flex vertical :size="64">
                <n-flex vertical :size="24">
                    <n-text tag="h3" class="t-heading">{{ t.screenshots.web }}</n-text>
                    <n-grid responsive="screen" cols="1 s:3" :x-gap="24" :y-gap="36">
                        <n-gi v-for="shot in WEB_SHOTS" :key="shot.key">
                            <ShotImage
                                :image="shots.web[shot.key]"
                                :caption="t.screenshots.items[shot.key]"
                                :boxed="shot.phone"
                            />
                        </n-gi>
                    </n-grid>
                </n-flex>
                <n-flex vertical :size="24">
                    <n-flex vertical :size="6">
                        <n-text tag="h3" class="t-heading">{{ t.screenshots.app }}</n-text>
                        <n-text depth="3" class="t-small">{{ t.screenshots.appNote }}</n-text>
                    </n-flex>
                    <n-grid responsive="screen" cols="2 s:4" :x-gap="20" :y-gap="32">
                        <n-gi v-for="key in APP_SHOTS" :key="key">
                            <ShotImage :image="shots.app[key]" :caption="t.screenshots.appItems[key]" />
                        </n-gi>
                    </n-grid>
                </n-flex>
            </n-flex>
        </ShotGallery>
    </SiteSection>
</template>
