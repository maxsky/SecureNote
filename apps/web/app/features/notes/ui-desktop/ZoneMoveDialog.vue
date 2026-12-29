<!--
    「移入私密笔记本」「移出到普通区」的对话框：确认 → 进度 → 结果。
    上次没做完的移动：先问「接着做吗」（继续 / 放弃），之后同样是进度 → 结果。
    状态来自 core/useZoneMove.ts，由主界面提供；这里只负责画出来。
    主界面在第一次用到时才加载这个组件，「再次验证」的那一套跟着它一起来。
-->
<script setup lang="ts">
import ReauthDialog from '../../settings/ui-desktop/ReauthDialog.vue';
import { useZoneMoveDialog } from '../core/useZoneMoveDialog';

const {
    text,
    side,
    state,
    direction,
    title,
    messages,
    confirmText,
    cancelText,
    run,
    close,
    cancel,
    reauthDialog,
    submitReauth,
    cancelReauth,
} = useZoneMoveDialog();
</script>

<template>
    <n-modal
        :show="state.show"
        preset="card"
        :title="state.phase === 'done' ? text.resultTitle : title"
        :closable="state.phase !== 'running'"
        :mask-closable="false"
        :close-on-esc="state.phase !== 'running'"
        style="max-width: 520px"
        data-testid="zone-move-dialog"
        :data-phase="state.phase"
        @update:show="close"
    >
        <n-flex v-if="state.phase === 'confirm' || state.phase === 'resume'" vertical>
            <n-text v-for="line in messages" :key="line" data-testid="zone-move-message">{{ line }}</n-text>
            <n-flex v-if="state.canPurgeBackups" vertical size="small">
                <n-checkbox v-model:checked="state.purgeBackups" data-testid="zone-move-purge-backups">
                    {{ side.purgeBackups }}
                </n-checkbox>
                <n-text depth="3">{{ side.purgeBackupsHint }}</n-text>
            </n-flex>
        </n-flex>
        <n-flex v-else-if="state.phase === 'running'" vertical data-testid="zone-move-progress">
            <n-text>{{ state.progress }}</n-text>
            <n-progress
                v-if="state.percentage !== null"
                type="line"
                :percentage="state.percentage"
                :show-indicator="false"
            />
            <n-spin v-else size="small" />
        </n-flex>
        <n-flex v-else vertical data-testid="zone-move-result">
            <n-alert
                v-for="line in state.lines"
                :key="line.text"
                :type="line.type"
                :bordered="false"
                :data-testid="`zone-move-line-${line.type}`"
            >
                {{ line.text }}
            </n-alert>
        </n-flex>
        <template v-if="state.phase !== 'running'" #footer>
            <n-flex justify="end">
                <template v-if="state.phase === 'confirm' || state.phase === 'resume'">
                    <n-button data-testid="zone-move-cancel" @click="cancel">{{ cancelText }}</n-button>
                    <n-button
                        :type="state.phase === 'confirm' && direction === 'out' ? 'error' : 'primary'"
                        data-testid="zone-move-confirm"
                        @click="run"
                    >
                        {{ confirmText }}
                    </n-button>
                </template>
                <n-button v-else type="primary" data-testid="zone-move-close" @click="close">
                    {{ text.close }}
                </n-button>
            </n-flex>
        </template>
    </n-modal>
    <ReauthDialog
        :dialog="reauthDialog"
        @update:password="reauthDialog.password = $event"
        @submit="submitReauth"
        @cancel="cancelReauth"
    />
</template>
