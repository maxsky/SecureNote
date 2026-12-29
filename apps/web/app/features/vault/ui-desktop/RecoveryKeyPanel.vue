<!--
    显示恢复密钥，以及四种保存方式：下载为文件、打印、复制、用自己的邮件应用发送。
    全部在浏览器里完成，恢复密钥不出现在任何请求里（docs/06-crypto-spec.md 第 4.1 节）。
    打印的「恢复密钥单」由 vault/core/useRecoveryKey.ts 放进一个看不见的 iframe 里打印。
-->
<script setup lang="ts">
import { useThemeVars } from 'naive-ui';
import { toRef } from 'vue';
import { useRecoveryKeyPanel } from '../core/useRecoveryKey';
import RecoveryKeyGrid from '../ui/RecoveryKeyGrid.vue';

const props = defineProps<{ recoveryKey: string }>();

const { text, sheet, cells, groupStyle, download, print, copy } = useRecoveryKeyPanel(toRef(props, 'recoveryKey'));
const themeVars = useThemeVars();
</script>

<template>
    <n-flex vertical>
        <n-card size="small" embedded :title="text.label">
            <!-- 首选 3 列，放不下时 2 列；带序号，不带组间的短横线（vault/core/recovery-key-layout.ts） -->
            <RecoveryKeyGrid :cells="cells" :number-color="themeVars.textColor3">
                <template #group="{ cell }">
                    <n-text code :style="groupStyle" data-testid="recovery-group">{{ cell.group }}</n-text>
                </template>
            </RecoveryKeyGrid>
        </n-card>
        <n-flex size="small">
            <n-button size="small" data-testid="recovery-download" @click="download">
                <template #icon>
                    <Icon name="lucide:download" />
                </template>
                {{ text.download }}
            </n-button>
            <n-button size="small" data-testid="recovery-print" @click="print">
                <template #icon>
                    <Icon name="lucide:printer" />
                </template>
                {{ text.print }}
            </n-button>
            <n-button size="small" data-testid="recovery-copy" @click="copy">
                <template #icon>
                    <Icon name="lucide:copy" />
                </template>
                {{ text.copy }}
            </n-button>
            <!-- 只是一个 mailto: 链接：打开主人自己的邮件应用，由主人自己填收件人、点发送 -->
            <n-button size="small" tag="a" :href="sheet.mailto" data-testid="recovery-mail">
                <template #icon>
                    <Icon name="lucide:mail" />
                </template>
                {{ text.mail }}
            </n-button>
        </n-flex>
        <n-alert type="warning" :bordered="false" :show-icon="false" data-testid="recovery-mail-hint">
            {{ text.mailHint }}
        </n-alert>
        <n-text depth="3">{{ text.localOnly }}</n-text>
    </n-flex>
</template>
