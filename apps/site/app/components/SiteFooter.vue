<!--
    页脚：许可证、本站不追踪访客的说明、仓库里的链接、开源许可、版权。
    「开源许可」打开一个弹窗（LicensesDialog），第一次点时才载入它，之后留着（再打开不用重新下载）。
-->
<script setup lang="ts">
import { ref } from 'vue';
import { useSiteText } from '~/composables/useSiteText';
import { LINKS, SOURCE_URL } from '~/utils/site';
import { BRAND_COLOR } from '~/utils/theme';

const t = useSiteText();
const licensesLoaded = ref(false);
const licensesShown = ref(false);

function openLicenses() {
    licensesLoaded.value = true;
    licensesShown.value = true;
}
</script>

<template>
    <n-layout-footer bordered>
        <div class="site-container" style="padding-top: 40px; padding-bottom: 48px">
            <n-grid responsive="screen" cols="1 s:3" :x-gap="32" :y-gap="28">
                <n-gi span="1 s:2">
                    <n-flex vertical :size="12">
                        <n-flex align="center" :size="8">
                            <Icon name="sn:nib" size="20" :style="{ color: BRAND_COLOR }" />
                            <n-text strong>SecureNote</n-text>
                        </n-flex>
                        <n-text tag="p" depth="3" class="t-small t-body" style="max-width: 36em">
                            {{ t.footer.license }}
                        </n-text>
                        <n-text tag="p" depth="3" class="t-small t-body" style="max-width: 36em">
                            {{ t.footer.privacy }}
                        </n-text>
                    </n-flex>
                </n-gi>
                <n-gi>
                    <n-flex vertical align="start" :size="10">
                        <n-button text tag="a" :href="SOURCE_URL">{{ t.footer.source }}</n-button>
                        <n-button text tag="a" :href="LINKS.license">{{ t.footer.licenseLink }}</n-button>
                        <n-button text aria-haspopup="dialog" data-testid="licenses-open" @click="openLicenses">
                            {{ t.footer.thirdParty }}
                        </n-button>
                        <n-button text tag="a" :href="LINKS.changelog">{{ t.footer.changelog }}</n-button>
                        <n-text depth="3" class="t-small" style="margin-top: 8px">{{ t.footer.copyright }}</n-text>
                    </n-flex>
                </n-gi>
            </n-grid>
        </div>
        <LazyLicensesDialog v-if="licensesLoaded" v-model:show="licensesShown" />
    </n-layout-footer>
</template>
