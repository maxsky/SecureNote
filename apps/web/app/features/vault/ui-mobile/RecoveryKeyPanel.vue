<!--
    移动端显示恢复密钥，以及四种保存方式：下载为文件、打印、复制、用自己的邮件应用发送。
    全部在浏览器里完成，恢复密钥不出现在任何请求里（docs/06-crypto-spec.md 第 4.1 节）。逻辑在 vault/core/useRecoveryKey.ts。
-->
<script setup lang="ts">
import { toRef } from 'vue';
import { useRecoveryKeyPanel } from '../core/useRecoveryKey';
import RecoveryKeyGrid from '../ui/RecoveryKeyGrid.vue';

const props = defineProps<{ recoveryKey: string }>();

const { text, sheet, cells, groupStyle, download, print, copy } = useRecoveryKeyPanel(toRef(props, 'recoveryKey'));
</script>

<template>
    <van-cell-group inset :title="text.label">
        <van-cell>
            <template #title>
                <!-- 首选 3 列，放不下时 2 列；带序号，不带组间的短横线（vault/core/recovery-key-layout.ts） -->
                <RecoveryKeyGrid :cells="cells" number-color="var(--van-text-color-2)">
                    <template #group="{ cell }">
                        <van-tag
                            plain
                            size="large"
                            color="var(--van-tag-default-color)"
                            text-color="var(--van-text-color)"
                            :style="groupStyle"
                            data-testid="recovery-group"
                            >{{ cell.group }}</van-tag
                        >
                    </template>
                </RecoveryKeyGrid>
            </template>
        </van-cell>
        <van-cell>
            <template #title>
                <van-space :size="8" wrap>
                    <van-button size="small" data-testid="recovery-download" @click="download">
                        <template #icon><Icon name="lucide:download" /></template>
                        {{ text.download }}
                    </van-button>
                    <van-button size="small" data-testid="recovery-print" @click="print">
                        <template #icon><Icon name="lucide:printer" /></template>
                        {{ text.print }}
                    </van-button>
                    <van-button size="small" data-testid="recovery-copy" @click="copy">
                        <template #icon><Icon name="lucide:copy" /></template>
                        {{ text.copy }}
                    </van-button>
                    <!-- 只是一个 mailto: 链接：打开主人自己的邮件应用，由主人自己填收件人、点发送 -->
                    <van-button size="small" tag="a" :href="sheet.mailto" data-testid="recovery-mail">
                        <template #icon><Icon name="lucide:mail" /></template>
                        {{ text.mail }}
                    </van-button>
                </van-space>
            </template>
            <template #label>
                <span style="color: var(--van-warning-color)" data-testid="recovery-mail-hint">{{
                    text.mailHint
                }}</span>
                <br />
                {{ text.localOnly }}
            </template>
        </van-cell>
    </van-cell-group>
</template>
